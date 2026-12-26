"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Pencil, Info, Loader2, Check, AlertCircle, RotateCw, Download, Copy, Trash2, CloudOff, Ellipsis, X,
} from "lucide-react";
import {
  saveSpreadsheetSnapshot,
  renameOperationSpreadsheet,
  duplicateOperationSpreadsheet,
  deleteOperationSpreadsheet,
} from "@/lib/actions/sheets";
import { emptyWorkbook, fromLegacy, type WorkbookSnapshot } from "@/lib/sheets/model";
import { useConfirm } from "@/components/ui/useConfirm";
import { PresenceBar } from "@/components/ui/PresenceBar";
import { OfficeBarButton, OfficeFrame, OfficeName, OfficeTitleBar } from "@/components/office/Office";
import { MItem, MSep, Pop } from "./RibbonMenu";
import { SpreadsheetEditor, type SheetEditorApi } from "./SpreadsheetEditor";
import { SheetFormModal } from "./SheetFormModal";
import type { OperationSpreadsheet, WorkspaceDepartment } from "@/types";

interface Props {
  sheet: OperationSpreadsheet;
  departments: Pick<WorkspaceDepartment, "id" | "name">[];
  tasks: { id: string; title: string }[];
  contacts: { id: string; name: string }[];
  currentUserId: string;
  isAdmin: boolean;
  /**
   * Tablonun GERÇEK konumu — kök klasörden buraya kadarki zincir.
   *
   * Tablo tam ekran açılır, kırıntı yolu yoktur; başlık çubuğundaki geri oku
   * tablonun KENDİ klasörüne döner (Sıraç, 2026-09-06: hep en başa dönüyordu).
   */
  folderTrail?: { id: string; name: string }[];
  /** Bakan kişinin kimliği — "kimle birlikte çalışıyorum" şeridi için. */
  me: { userId: string; name: string; color: string | null; photo: string | null };
}

/** Kaydetme durumu — kullanıcıya TEK bir cümleyle söylenir. */
type SaveState = "clean" | "dirty" | "saving" | "saved" | "error" | "conflict";

/** Yazma durduktan sonra kaydetmeye kadar beklenen süre. */
const SAVE_DEBOUNCE_MS = 900;

const UNREACHABLE = "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.";

/**
 * KAYDETME ARALIĞI TABLONUN BOYUNA GÖRE.
 *
 * Kısmet Yalçın (2026-09-16): "Yapılan değişiklikleri kaydetmesi uzun sürüyor
 * şu an için."
 *
 * Kaydetme tüm çalışma kitabını tek parça JSON olarak gönderiyor. Küçük bir
 * tabloda bu hiç hissedilmez; AFCOM gibi 13 sayfalık, hücrelerinde 500
 * karakterlik metinler olan bir dosyada birkaç megabayt eder. Asıl bedel AĞ
 * DEĞİL: `JSON.stringify` ANA İŞ PARÇACIĞINDA çalışıyor ve her 900 ms'de bir
 * megabaytlarca nesneyi dizeye çevirmek yazarken ekranı dondurur. Yani "yavaş
 * kaydediyor" ile "kasıyor" aynı sorunun iki yüzü.
 *
 * Aralık ÖLÇÜLEN boya göre uzar. Küçük tablo eskisi gibi 900 ms'de kaydeder —
 * hiçbir şey kaybetmez. Büyük tabloda daha seyrek ama yine otomatik kaydeder;
 * üstelik odak kaybında ve sekme gizlenince ZATEN anında yazılıyor
 * (flushNow), yani bekleme süresi veri riski değil.
 */
function debounceForSize(bytes: number): number {
  if (bytes < 300_000) return SAVE_DEBOUNCE_MS;
  if (bytes < 1_500_000) return 2_000;
  return 4_000;
}

/**
 * İnen dosyanın adı — önce sunucunun söylediği ad (Content-Disposition),
 * o okunamazsa tablonun kendi adı. "download.xlsx" diye bir dosya kimseye
 * hangi tablo olduğunu söylemez.
 */
function downloadNameOf(disposition: string | null, fallbackTitle: string): string {
  const utf8 = disposition ? /filename\*=UTF-8''([^;]+)/i.exec(disposition) : null;
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      // Bozuk kodlama — aşağıdaki yedek adla devam.
    }
  }
  const plain = disposition ? /filename="([^"]+)"/i.exec(disposition) : null;
  if (plain) return plain[1];
  const base = (fallbackTitle || "tablo").replace(/[\\/:*?"<>|]+/g, "-").trim() || "tablo";
  return `${base}.xlsx`;
}

export function SheetDetailView({
  sheet, departments, tasks, contacts, currentUserId, isAdmin, folderTrail = [], me,
}: Props) {
  const router = useRouter();
  const { ask, dialog } = useConfirm();
  const apiRef = useRef<SheetEditorApi | null>(null);
  const [metaOpen, setMetaOpen] = useState(false);
  const [metaTitle, setMetaTitle] = useState(sheet.title);
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const [isBusy, startWork] = useTransition();

  /* İçerik düzenleme hakkı SUNUCUDAKİ kuralın aynısı (loadEditable, 20240346):
     AF Teamwork ortak çalışma alanıdır, içeriği çalışma alanındaki herkes
     düzenler. Tek kapı KİLİT/ARŞİV — onları yöneticinin bilinçli açması
     gerekir. İki taraf ayrışırsa ekran "düzenleyebilirsin" der, kaydetme
     reddedilir; ya da tersi, düğme kapalı görünür ama hak vardır. */
  const contentLocked = sheet.status === "locked" || sheet.status === "archived";
  const authorEditable = sheet.created_by === currentUserId;
  const readOnly = contentLocked;
  const canEditMeta = isAdmin || authorEditable;
  const canDelete = isAdmin || sheet.created_by === currentUserId;

  /* Kayıtlı her biçim okunur: yeni "grid", eski "light" (başlıklar 1. satıra
     iner) ve hiç yazılmamış "univer" biçimi. Böylece kayıtlı hiçbir tablo
     okunamaz hâle gelmez. */
  const initialGrid = useMemo<WorkbookSnapshot>(
    () => fromLegacy(sheet.snapshot) ?? emptyWorkbook(),
    [sheet.snapshot],
  );

  /* ── OTOMATİK KAYDETME ────────────────────────────────────────────────────
     Aslı Hanım (2026-08-24): kaydetme "kendiliğinden olsun".

     Üç şey aynı anda doğru olmalı:
      1. Yazarken sunucuya boğulmamalı → yazma durunca ~1 sn sonra kaydeder.
      2. VERİ KAYBOLMAMALI → sekme gizlenince, pencere odağı gidince ve
         bileşen sökülürken (uygulama içi gezinme) bekleyen kayıt hemen
         gönderilir; hâlâ bekleyen bir şey varsa tarayıcı "çıkmak istiyor
         musunuz?" diye sorar.
      3. Kaydedilemezse SESSİZ KALMAMALI → durum satırı hatayı yazar ve
         "Tekrar dene" düğmesi çıkar.

     Kayıtlar üst üste binmez: bir kayıt uçarken gelen değişiklik kuyruğa
     alınır ve kayıt biter bitmez bir kez daha gönderilir. */
  const [saveState, setSaveState] = useState<SaveState>("clean");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Son kaydın boyu — aralığı buna göre ayarlar. İlk kayıt eski hızda. */
  const lastSizeRef = useRef(0);
  const lastSavedRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const queuedRef = useRef(false);
  const mountedRef = useRef(true);
  const runSaveRef = useRef<() => Promise<void>>(async () => {});
  /** Tablo silindi — bundan sonra hiçbir şey gönderilmez. */
  const abandonedRef = useRef(false);
  /* ÇAKIŞMA DENETİMİ (20240374). `revRef` bu sekmenin üstüne yazdığı sürüm;
     başka sekme/kişi araya girdiyse sunucu kaydı reddeder ve otomatik kayıt
     DURUR — kullanıcı "yenile" ya da "benimkini kaydet" diyene kadar hiçbir
     şey ezilmez. */
  const revRef = useRef<number | null>(typeof sheet.snapshot_rev === "number" ? sheet.snapshot_rev : null);
  const conflictRef = useRef(false);
  const forceRef = useRef(false);
  /** İstek sunucuya hiç ulaşmadı; bağlantı dönünce kendiliğinden denenir. */
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const runSave = useCallback(async () => {
    const api = apiRef.current;
    if (!api || readOnly || abandonedRef.current || conflictRef.current) return;
    // Uçmakta olan bir kayıt varsa bunu kuyruğa al — iki eşzamanlı yazma
    // birbirinin üstüne binerse eski hâl geri gelebiliyordu.
    if (savingRef.current) { queuedRef.current = true; return; }

    const json = JSON.stringify(api.getSnapshot());
    if (json === lastSavedRef.current) {
      dirtyRef.current = false;
      if (mountedRef.current) setSaveState((s) => (s === "clean" ? s : "saved"));
      return;
    }

    savingRef.current = true;
    if (mountedRef.current) setSaveState("saving");

    const force = forceRef.current;
    forceRef.current = false;
    /* İnternet giderse istek HATA FIRLATIR. Yakalanmadığında `savingRef` açık
       kalıyor, ekran "Kaydediliyor…"da takılıyor ve sayfa yenilenene kadar
       hiçbir şey kaydedilmiyordu (26.12.2026). */
    let result: Awaited<ReturnType<typeof saveSpreadsheetSnapshot>>;
    try {
      result = await saveSpreadsheetSnapshot(sheet.id, json, force ? null : revRef.current ?? undefined);
    } catch {
      savingRef.current = false;
      queuedRef.current = false;
      if (force) forceRef.current = true;
      if (mountedRef.current) {
        setSaveError(navigator.onLine ? "Sunucuya ulaşılamadı, yeniden denenecek" : "İnternet yok, bağlantı gelince kaydedilecek");
        setSaveState("error");
        setUnreachable(true);
      }
      return;
    }
    savingRef.current = false;
    if (mountedRef.current) setUnreachable(false);

    if ("error" in result && result.conflict) {
      conflictRef.current = true;
      queuedRef.current = false;
      if (mountedRef.current) { setSaveError(result.error); setSaveState("conflict"); }
      return;
    }
    if ("error" in result) {
      // Kayıt başarısız — "kirli" bayrağı DURUYOR ki sonraki deneme veriyi
      // yeniden göndersin. Kuyruk temizlenir: bekleyen istek zaten aynı
      // veriyi taşıyordu, tekrar denemeyi kullanıcı ya da bir sonraki
      // değişiklik başlatır.
      queuedRef.current = false;
      if (mountedRef.current) { setSaveError(result.error); setSaveState("error"); }
      return;
    }

    if (result.rev !== null) revRef.current = result.rev;
    lastSavedRef.current = json;
    /* Boy her kayıtta ÖLÇÜLÜR, tahmin edilmez: tablo büyüdükçe aralık
       kendiliğinden uzar, satır silinince kısalır. */
    lastSizeRef.current = json.length;
    /* Kayıt yoldayken yazılmış bir şey varsa zamanlayıcı bekliyordur: "kirli"
       kalır, yoksa hemen sayfadan çıkan kullanıcının son yazdığı giderdi. */
    const newer = timerRef.current !== null || queuedRef.current;
    dirtyRef.current = newer;
    if (mountedRef.current) {
      setSaveError(null);
      setSavedAt(new Date());
      setSaveState(newer ? "dirty" : "saved");
    }
    if (queuedRef.current) {
      queuedRef.current = false;
      void runSaveRef.current();
    }
  }, [readOnly, sheet.id]);

  useEffect(() => { runSaveRef.current = runSave; }, [runSave]);

  useEffect(() => {
    if (!unreachable) return;
    const again = () => { void runSaveRef.current(); };
    window.addEventListener("online", again);
    const timer = window.setInterval(again, 10_000);
    return () => { window.removeEventListener("online", again); window.clearInterval(timer); };
  }, [unreachable]);

  const scheduleSave = useCallback(() => {
    if (readOnly) return;
    dirtyRef.current = true;
    // Zaten "dirty"/"saving" ise aynı değeri döndür: React yeniden çizmez,
    // her tuş vuruşunda ızgara boşuna render edilmez.
    setSaveState((s) => (s === "dirty" || s === "saving" ? s : "dirty"));
    setSaveError(null);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void runSaveRef.current();
    }, debounceForSize(lastSizeRef.current));
  }, [readOnly]);

  const flushNow = useCallback(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (dirtyRef.current) void runSaveRef.current();
  }, []);

  useEffect(() => {
    if (readOnly) return;

    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!dirtyRef.current && !savingRef.current) return;
      void runSaveRef.current();
      // Tarayıcı sunucu isteğinin bitmesini beklemez — bu yüzden kullanıcıya
      // sorulur. Onay penceresi çıkana kadar geçen süre kaydın tamamlanmasına
      // da yarar.
      e.preventDefault();
      e.returnValue = "";
    }
    function onHidden() {
      if (document.visibilityState === "hidden") flushNow();
    }
    /* ⌘S alışkanlığı: tarayıcının "sayfayı kaydet" penceresi açılmasın,
       bekleyen değişiklik hemen gitsin. */
    function onSaveKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") { e.preventDefault(); flushNow(); }
    }

    window.addEventListener("keydown", onSaveKey);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("blur", flushNow);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("keydown", onSaveKey);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("blur", flushNow);
      document.removeEventListener("visibilitychange", onHidden);
      // Uygulama içi gezinme (Link) `beforeunload` tetiklemez; sökülürken
      // bekleyen kayıt burada gönderilir.
      flushNow();
    };
  }, [readOnly, flushNow]);

  const onEditorReady = useCallback((api: SheetEditorApi) => { apiRef.current = api; }, []);

  /* ── Ad değiştirme (satır içi) ────────────────────────────────────────────
     Tablonun adı sayfada HİÇBİR YERDE yazmıyordu (uygulama çubuğu "AF
     Teamwork" diyor) — hangi tabloda olduğunuz görünmüyordu. Ad artık burada
     ve doğrudan düzeltilebiliyor; Drive'daki gibi. */
  const [title, setTitle] = useState(sheet.title);
  const savedTitleRef = useRef(sheet.title);

  /* Künye formundan ad değişirse (router.refresh sonrası) satır içi alan da
     güncel kalsın. Bu, React'in "prop değişince durumu ayarla" deseni: efekt
     içinde setState çağırmak fazladan bir çizim turu doğurur (ve lint kuralı
     bunu reddeder), oysa render sırasında ayarlamak tek turda biter. */
  const [serverTitle, setServerTitle] = useState(sheet.title);
  if (serverTitle !== sheet.title) {
    setServerTitle(sheet.title);
    setTitle(sheet.title);
  }
  useEffect(() => { savedTitleRef.current = sheet.title; }, [sheet.title]);

  /* Ad da ANLIK GÖRÜNTÜ KADAR veridir ve aynı üç kapıdan kaçabiliyordu.
     Eskiden yalnız kutunun `blur`u gönderiyordu: kullanıcı adı yazıp kutudan
     çıkmadan başka bir sayfaya geçince (ya da sekmeyi kapatınca) yazdığı ad
     sessizce yok oluyordu. Artık pencere odağı gidince, sekme gizlenince ve
     bileşen sökülürken de gönderilir.

     TEK GÖNDERİCİ: kutunun blur'u da bu işlevi çağırır, yoksa pencereden
     çıkarken ikisi birden aynı adı iki kez yollardı. Gönderilen ad hemen
     "kayıtlı" sayılır (tekrarı önler); hata dönerse geri alınır ki bir sonraki
     deneme yeniden göndersin. */
  const titleRef = useRef(title);
  useEffect(() => { titleRef.current = title; }, [title]);

  const flushTitle = useCallback(() => {
    const next = titleRef.current.trim();
    const prev = savedTitleRef.current;
    // Silinmiş tabloya ad göndermek anlamsız (bkz. handleDelete).
    if (!next || next === prev || abandonedRef.current) return;
    savedTitleRef.current = next;
    void renameOperationSpreadsheet(sheet.id, next).then((res) => {
      if ("error" in res) {
        savedTitleRef.current = prev;
        if (mountedRef.current) setNotice(res.error);
      } else if (mountedRef.current) {
        setNotice(null);
      }
    }).catch(() => {
      savedTitleRef.current = prev;
      if (mountedRef.current) setNotice("Ad kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.");
    });
  }, [sheet.id]);

  useEffect(() => {
    if (!canEditMeta) return;
    function onHiddenTitle() {
      if (document.visibilityState === "hidden") flushTitle();
    }
    window.addEventListener("blur", flushTitle);
    document.addEventListener("visibilitychange", onHiddenTitle);
    return () => {
      window.removeEventListener("blur", flushTitle);
      document.removeEventListener("visibilitychange", onHiddenTitle);
      // Uygulama içi gezinme `beforeunload` tetiklemez — sökülürken gönder.
      flushTitle();
    };
  }, [canEditMeta, flushTitle]);

  function commitTitle() {
    // Adsız tablo olmaz: boş bırakılırsa kutu eski ada döner.
    if (!titleRef.current.trim()) { setTitle(savedTitleRef.current); return; }
    flushTitle();
  }

  /* ── EXCEL'E AKTAR ────────────────────────────────────────────────────────
     Üç şey aynı anda doğru olmalı:
      1. İnen dosya EKRANDAKİYLE aynı olsun → bekleyen kayıt önce gönderilir.
         (Eskiden düz bir <a> vardı: yeni yazılan hücreler henüz kaydedilmeden
         sunucu eski anlık görüntüyü yazıyordu.)
      2. Rota bir hata dönerse düzenleyici AÇIK kalsın → dosya `fetch` ile
         alınır; `window.location` ile gidilseydi hata JSON'u sayfanın yerine
         geçer, kaydedilmemiş çalışma giderdi.
      3. Hata SESSİZ kalmasın → sunucunun Türkçe mesajı uyarı satırında yazar.
     İndirmeden önce tek soru sorulur (uygulama genelindeki indirme kuralı);
     indirme sunucu tarafında ayrıca günlüğe yazılır. */
  async function handleExport() {
    if (exporting) return;
    const ok = await ask({
      title: `"${savedTitleRef.current}" Excel'e aktarılsın mı?`,
      message: "",
      confirmLabel: "İndir",
    });
    if (!ok) return;

    setNotice(null);
    setExporting(true);
    try {
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      if (dirtyRef.current) await runSaveRef.current();

      const res = await fetch(`/sheets/${sheet.id}/export?format=xlsx`, { cache: "no-store" });
      if (!res.ok) {
        let message = "Dosya oluşturulamadı. Lütfen tekrar deneyin.";
        try {
          const body = (await res.json()) as { error?: string };
          if (body?.error) message = body.error;
        } catch {
          // Gövde JSON değilse genel mesaj kalır.
        }
        setNotice(message);
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = downloadNameOf(res.headers.get("content-disposition"), savedTitleRef.current);
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Serbest bırakılmazsa dosya tarayıcı belleğinde kalır.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setNotice("Dosya indirilemedi. Bağlantınızı kontrol edip tekrar deneyin.");
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  }

  function handleDuplicate() {
    setNotice(null);
    startWork(async () => {
      // Kopya en son hâli taşısın: önce bekleyen kayıt gönderilir.
      if (dirtyRef.current) {
        if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
        await runSaveRef.current();
      }
      const res = await duplicateOperationSpreadsheet(sheet.id).catch(() => ({ error: UNREACHABLE }));
      if ("error" in res) { setNotice(res.error); return; }
      router.push(`/sheets/${res.id}`);
    });
  }

  async function handleDelete() {
    const ok = await ask({
      title: "Tablo silinsin mi?",
      message: `"${savedTitleRef.current}" kalıcı olarak silinir; içindeki bütün veriler gider. Bu işlem geri alınamaz.`,
      confirmLabel: "Sil",
      tone: "danger",
    });
    if (!ok) return;
    setNotice(null);
    startWork(async () => {
      const res = await deleteOperationSpreadsheet(sheet.id).catch(() => ({ error: UNREACHABLE }));
      if ("error" in res) { setNotice(res.error); return; }
      // Silinen tabloya bekleyen kaydı (ya da adı) göndermeyelim.
      abandonedRef.current = true;
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      dirtyRef.current = false;
      queuedRef.current = false;
      router.push("/documents");
      router.refresh();
    });
  }

  const savedClock = savedAt
    ? savedAt.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
    : null;

  const home = folderTrail[folderTrail.length - 1];

  return (
    <OfficeFrame app="excel">
      <OfficeTitleBar
        app="excel"
        backHref={home ? `/documents?f=${home.id}` : "/documents"}
        backLabel={home ? `${home.name} klasörüne dön` : "AF Teamwork'e dön"}
        /* Yetkisi olmayana DÜZENLEME KONTROLÜ GÖSTERİLMEZ: devre dışı kutu
           "burayı değiştirebilirdim" diye okunuyordu. */
        name={canEditMeta ? (
          <OfficeName
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
              if (e.key === "Escape") {
                /* VAZGEÇ gerçekten vazgeçsin: `blur` React yeniden çizmeden
                   tetikleniyor, kaydedici hâlâ yazılmış adı görürdü. */
                titleRef.current = savedTitleRef.current;
                setTitle(savedTitleRef.current);
                e.currentTarget.blur();
              }
            }}
            disabled={isBusy}
            aria-label="Tablo adı"
            title="Adı değiştirmek için tıklayın"
            maxLength={300}
          />
        ) : (
          <h1 className="min-w-0 truncate px-2 text-[15px] font-medium" title={title}>{title}</h1>
        )}
        status={
          <SaveStatus
            readOnly={readOnly}
            state={saveState}
            error={saveError}
            savedClock={savedClock}
            onRetry={() => { void runSaveRef.current(); }}
            onOverwrite={() => { conflictRef.current = false; forceRef.current = true; void runSaveRef.current(); }}
          />
        }
        /* KİMLE BİRLİKTE ÇALIŞIYORUM — kimse yoksa hiç çizilmez. */
        people={<PresenceBar channelKey={`sheet:${sheet.id}`} me={me} className="shrink-0 text-ink max-sm:hidden" />}
        actions={
          <>
            {/* İNDİRME: gerçek bir GET rotası (bkz. [id]/export/route.ts). */}
            <OfficeBarButton onClick={() => void handleExport()} disabled={exporting} title="Excel dosyası olarak indir (.xlsx)">
              {exporting ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Download size={16} aria-hidden />}
              <span className="max-sm:sr-only">İndir</span>
            </OfficeBarButton>
            <OfficeBarButton
              aria-label="Diğer işlemler"
              title="Diğer işlemler"
              aria-haspopup="menu"
              aria-expanded={!!more}
              className="px-2"
              onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMore({ x: b.right - 220, y: b.bottom + 4 }); }}
            >
              <Ellipsis size={18} aria-hidden />
            </OfficeBarButton>
          </>
        }
      />
      {more && (
        <Pop x={more.x} y={more.y} label="Diğer işlemler" onClose={() => setMore(null)} className="w-56">
          <MItem icon={<Copy size={15} />} disabled={isBusy} onClick={() => { setMore(null); handleDuplicate(); }}>Kopyasını oluştur</MItem>
          {canEditMeta && (
            /* Formun göreceği ad, pencere AÇILDIĞI andaki kayıtlı addır. */
            <MItem icon={<Pencil size={15} />} onClick={() => { setMore(null); setMetaTitle(savedTitleRef.current); setMetaOpen(true); }}>Bilgileri düzenle</MItem>
          )}
          {canDelete && (
            <>
              <MSep />
              <MItem icon={<Trash2 size={15} />} danger disabled={isBusy} onClick={() => { setMore(null); void handleDelete(); }}>Tabloyu sil</MItem>
            </>
          )}
        </Pop>
      )}

      {notice && (
        <div role="alert" className="anim-fade-down flex shrink-0 items-center gap-2 border-b border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">
          <AlertCircle size={15} className="shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 break-words">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Kapat" className="tap-target grid size-6 shrink-0 place-items-center rounded-[4px] transition-colors duration-150 hover:bg-danger/10"><X size={14} aria-hidden /></button>
        </div>
      )}
      {readOnly && (
        <div role="status" className="flex shrink-0 items-center gap-2 border-b border-hairline bg-warning-soft px-3 py-2 text-[13px] text-ink">
          <Info size={15} className="shrink-0 text-warning" aria-hidden />
          {/* Tabloyu gören herkes düzenler (20240346); salt okunurluğun tek
              sebebi kilit ya da arşivdir. */}
          {sheet.status === "locked"
            ? "Bu tablo kilitli, içerik salt okunur. Düzenlemek için bir yönetici tablonun durumunu değiştirmelidir."
            : "Bu tablo arşivlendi, içerik salt okunur."}
        </div>
      )}

      <div className="min-h-0 min-w-0 flex-1">
        <SpreadsheetEditor
          initialSnapshot={initialGrid}
          readOnly={readOnly}
          onReady={onEditorReady}
          onDirty={scheduleSave}
        />
      </div>

      {dialog}

      {metaOpen && (
        <SheetFormModal
          departments={departments}
          tasks={tasks}
          contacts={contacts}
          /* Başlık satır içinde değişmiş olabilir; forma GÜNCEL adı ver,
             yoksa "Bilgileri düzenle" eski adı geri yazıyordu. */
          sheet={{
            id: sheet.id,
            title: metaTitle,
            description: sheet.description,
            sheet_type: sheet.sheet_type,
            status: sheet.status,
            department_id: sheet.department_id,
            related_task_id: sheet.related_task_id,
            related_contact_id: sheet.related_contact_id,
            tags: sheet.tags,
          }}
          readOnly={!canEditMeta}
          onClose={() => setMetaOpen(false)}
          onSaved={() => { setMetaOpen(false); router.refresh(); }}
        />
      )}
    </OfficeFrame>
  );
}

/**
 * Kaydetme durumu — yeşil başlık çubuğunda, tek satır.
 * Hata hâlinde SESSİZ KALMAZ: sebebi yazar ve elle tekrar denetir. Uyarı beyaz
 * kutudadır; yeşil zeminde kırmızı yazı okunmuyor.
 */
function SaveStatus({
  readOnly, state, error, savedClock, onRetry, onOverwrite,
}: {
  readOnly: boolean;
  state: SaveState;
  error: string | null;
  savedClock: string | null;
  onRetry: () => void;
  onOverwrite: () => void;
}) {
  if (readOnly) return <span className="max-sm:sr-only">Salt okunur</span>;

  const pill = "inline-flex items-center gap-1 rounded-[6px] bg-white py-1 pl-2.5 pr-1 text-[12.5px] font-medium";
  const btn = "tap-target inline-flex h-6 items-center gap-1 rounded-[4px] px-2 text-[12.5px] font-semibold transition-colors duration-150 pointer-coarse:h-9";
  if (state === "conflict") {
    return (
      <span role="alert" className={`${pill} text-warning`}>
        <AlertCircle size={14} className="shrink-0" aria-hidden />
        <span className="max-md:hidden">Başka bir yerde değişti</span>
        <button type="button" onClick={() => window.location.reload()} className={`${btn} text-ink hover:bg-surface-hover`}>Yenile</button>
        <button type="button" onClick={onOverwrite} className={`${btn} text-warning hover:bg-warning-soft`}>Benimkini kaydet</button>
      </span>
    );
  }
  if (state === "error") {
    return (
      <span role="alert" className={`${pill} text-danger`} title={error ?? undefined}>
        <CloudOff size={14} className="shrink-0" aria-hidden />
        <span className="max-w-[340px] truncate max-md:hidden">{error ?? "Kaydedilemedi"}</span>
        <button type="button" onClick={onRetry} className={`${btn} hover:bg-danger-soft`}><RotateCw size={12} aria-hidden /> Tekrar dene</button>
      </span>
    );
  }

  const label =
    state === "saving" || state === "dirty" ? "Kaydediliyor…" : state === "saved" ? (savedClock ? `${savedClock}'de kaydedildi` : "Kaydedildi") : null;
  return (
    <span aria-live="polite" title={label ?? undefined} className="inline-flex items-center gap-1.5">
      {label && (state === "saved" ? <Check size={14} aria-hidden /> : <Loader2 size={13} className="animate-spin" aria-hidden />)}
      {label && <span className="max-sm:sr-only">{label}</span>}
    </span>
  );
}
