"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArchiveRestore, Check, CloudOff, FileDown, Loader2, Printer, RotateCw, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/useConfirm";
import { useRememberedViews } from "@/lib/nav/nav-memory";
import { PresenceBar } from "@/components/ui/PresenceBar";
import { OfficeBarButton, OfficeFrame, OfficeName, OfficeStatusBar, OfficeTitleBar, OfficeZoom } from "@/components/office/Office";
import { saveTeamworkDoc, uploadDocImage, unarchiveOperationDocument } from "@/lib/actions/documents";
import { sanitizeRichText } from "@/lib/office/sanitize-html";
import { bodyRev } from "@/components/documents/doc-rev";
/* Yazıya giren görsel de föy görselleriyle AYNI kapıdan geçer: yoksa dosya
   ham hâlde Server Action gövdesine giriyor, Vercel 4,5 MB'ta kesiyor ve
   ekrana İngilizce "An unexpected response was received from the server"
   düşüyordu — sunucudaki nazik Türkçe uyarıya hiç sıra gelmiyordu. */
import { prepareImageUpload, DOC_IMAGE_TYPES, DOC_IMAGE_ACCEPT } from "@/lib/utils/compress-image";
import { cleanSetup, CM, openBody, PAGE_GAP, pageBox, setupMark, type PageSetup } from "./word/setup";
import { paginate, unpaginate } from "./word/paginate";
import { DOC_CSS, legacyDocCss, printCss } from "./word/css";
import { carlito } from "./word/fonts";
import {
  blocksIn, caretIn, cleanHtml, closestIn, currentCell, ensureParagraphs, escapeHtml, FONTS, hexOf, inlineStyles,
  lineHeightOf, liveRange, moveCell, NO_FMT, normalizeFontTags, readFmt, sameFmt, scrubInlined, SIZES, STYLES, textBeforeCaret, upgradeHeadings,
  type Fmt, type StyleKey,
} from "./word/dom";
import { WordRibbon, type RibbonTab, type WordActions } from "./word/WordRibbon";
import { useKeyLabel } from "@/lib/utils/use-key-label";
import { LAYER_ID } from "./word/RibbonBits";
import { Ruler } from "./word/Ruler";
import { FindPanel } from "./word/FindPanel";
import { LinkDialog, type LinkDraft } from "./word/LinkDialog";
import { ImageBox } from "./word/ImageBox";
import { columnResizer, keepWidths } from "./word/columns";

interface Props {
  docId: string;
  initialTitle: string;
  initialBody: string;
  /** "AF Teamwork › Föyler" — NEREYE kaydedildiği. Aslı Hanım (2026-09-07):
   *  "Nereye kaydetti?" Otomatik kayıt sessizdi ve hedefi söylemiyordu. */
  savedTo: string;
  /** Yazının klasörü; klasörü yoksa AF Teamwork. */
  backHref: string;
  backLabel: string;
  readOnly?: boolean;
  /** Bakan kişinin kimliği — "kimle birlikte çalışıyorum" şeridi için. */
  me: { userId: string; name: string; color: string | null; photo: string | null };
}

/** Bu komutlar CSS üretmeli (<font> ya da <blockquote> değil). */
const CSS_COMMANDS = new Set([
  "foreColor", "hiliteColor", "fontName", "fontSize", "justifyLeft", "justifyCenter", "justifyRight", "justifyFull", "indent", "outdent",
]);
/** Bu komutlar metni bir bloktan ötekine TAŞIR; tarayıcı eski biçimi satıra yapıştırır. */
const MOVING_COMMANDS = new Set(["insertUnorderedList", "insertOrderedList", "indent", "outdent", "formatBlock", "delete"]);
const INDENT = 1.27;                    // cm — Word'ün varsayılan sekme durağı
const LETTER = /[\p{L}\p{N}]/u;
const countWords = (t: string) => { const s = t.replace(/\u00a0/g, " ").trim(); return s ? s.split(/\s+/).length : 0; };

/* Yakınlaştırma ve cetvel tercihi TARAYICIDA yaşar (cihaz başına), Word gibi. */
const ZOOM_KEY = "af.word.zoom", RULER_KEY = "af.word.ruler";
const onStorage = (cb: () => void) => { window.addEventListener("storage", cb); return () => window.removeEventListener("storage", cb); };
const recall = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const remember = (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* gizli sekme */ } };
const onFullscreen = (cb: () => void) => { document.addEventListener("fullscreenchange", cb); return () => document.removeEventListener("fullscreenchange", cb); };

/** Tıklanan noktaya en yakın imleç yeri. */
function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    return p && { node: p.offsetNode, offset: p.offset };
  }
  const r = document.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/**
 * YAZI EDİTÖRÜ — AF Teamwork'ün Word'ü.
 *
 * Aslı Hanım (2026-08-28): "Excel'in yanına Word'ü de gir… Bize sunum yaparken
 * biz buradan açalım, Alev'in mailini okuyalım, revize verelim ve o bir format
 * olarak hazırlansın." Sıraç (26.12.2026): "Word, Word'ün aynısı, ekranı
 * tamamen büyük." Ekran açılır açılmaz bütün pencereyi kaplar: mavi başlık
 * çubuğu, sekmeli şerit, gri masanın üstünde A4 yaprak, altta durum çubuğu.
 *
 * PARÇALAR (components/documents/word):
 *   setup     sayfa yapısı (yönlendirme, kenar boşluğu) ve gövdedeki işareti
 *   paginate  yazıyı DOM'a dokunmadan yapraklara böler
 *   css       Word'ün "Normal" şablonu + kâğıt çıktısı
 *   dom       yazı tipi / punto / stil sözlüğü, seçimi okuyan işlevler
 *   WordRibbon · Ruler · FindPanel · LinkDialog · ImageBox — görünen parçalar
 * İş burada yapılır: kayıt, komutlar, klavye.
 *
 * Yeni bağımlılık YOK (proje kuralı): tarayıcının kendi `contentEditable`'ı +
 * `document.execCommand`. execCommand resmen "deprecated" ama tüm tarayıcılarda
 * çalışıyor ve yerine geçen bir standart hâlâ yok; alternatif 200 KB'lık bir
 * editör paketi kurmak olurdu.
 *
 * GÖVDE SUNUCUDA TEMİZLENİR (lib/office/sanitize-html.ts). Aynı temizleyici
 * yapıştırma anında istemcide de çalışır: ekranda gördüğün ile veritabanına
 * yazılan aynı olsun diye.
 *
 * Otomatik kaydetme: yazmayı bıraktıktan 1,5 sn sonra, alandan çıkınca ve
 * sayfadan ayrılırken. Kaydedilmemiş değişiklik varken sekme kapanmaz.
 */
export function DocEditor({
  docId, initialTitle, initialBody, savedTo, backHref, backLabel, readOnly = false, me,
}: Props) {
  const router = useRouter();
  const key = useKeyLabel();
  const { ask, dialog } = useConfirm();
  /* Klasörü olmayan yazıdan dönünce AF Teamwork'ün son açık kutusuna gidilir
     (bkz. lib/nav/nav-memory) — kökten başlamak yerine. */
  const views = useRememberedViews();
  const back = backHref.includes("?") ? backHref : views[backHref] ?? backHref;
  const bodyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const gapsRef = useRef<HTMLDivElement>(null);
  const rulesRef = useRef<HTMLStyleElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);

  const [opened] = useState(() => openBody(initialBody));
  const [setup, setSetupState] = useState<PageSetup>(opened.setup);
  const setupRef = useRef(opened.setup);

  const [title, setTitle] = useState(initialTitle);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /* ÇAKIŞMA: yazı açıkken başkası kaydetmiş. Kayıt durur (üzerine yazmaz),
     kullanıcı seçer — tablodaki düzenin aynısı. */
  const [conflict, setConflict] = useState(false);
  const [fmt, setFmt] = useState<Fmt>(NO_FMT);
  const [tab, setTab] = useState<RibbonTab>("home");
  const [link, setLink] = useState<LinkDraft | null>(null);
  const [find, setFind] = useState<{ replace: boolean } | null>(null);
  const [version, setVersion] = useState(0);
  const [img, setImgState] = useState<HTMLImageElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const setImg = useCallback((el: HTMLImageElement | null) => { imgRef.current = el; setImgState(el); }, []);
  const [painting, setPainting] = useState(false);
  const [lastColor, setLastColor] = useState("#ff0000");
  const [lastMark, setLastMark] = useState("#ffff00");
  const [busyImage, setBusyImage] = useState(false);
  const [unarchiving, setUnarchiving] = useState(false);
  const [counts, setCounts] = useState({ words: 0, chars: 0 });
  const [selected, setSelected] = useState(0);
  const [empty, setEmpty] = useState(false);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [view, setView] = useState({ w: 0, h: 0 });
  /** Yazı ve yaprak düğümleri — render'da gereken yerler (bul, resim çerçevesi). */
  const [nodes, setNodes] = useState<{ body: HTMLElement; sheet: HTMLElement } | null>(null);

  const titleRef = useRef(initialTitle);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const queuedRef = useRef(false);
  const mountedRef = useRef(true);
  const paintedRef = useRef(false);
  const saveTimer = useRef<number | null>(null);
  const countTimer = useRef<number | null>(null);
  const rangeRef = useRef<Range | null>(null);
  const flushRef = useRef<() => void>(() => {});
  /** Editörün bildiği son SUNUCU gövdesinin parmak izi. */
  const revRef = useRef(bodyRev(initialBody));
  const conflictRef = useRef(false);
  const forceRef = useRef(false);
  /** Yoldaki kayıt; ekrandan çıkarken son yazılanlar bunun arkasına dizilir. */
  const flightRef = useRef<Promise<void>>(Promise.resolve());
  /** İstek sunucuya hiç ulaşmadı; bağlantı dönünce kendiliğinden denenir. */
  const [unreachable, setUnreachable] = useState(false);
  /** "Yenile" denince tarayıcının "kaydedilmemiş değişiklik" sorusu çıkmasın. */
  const leavingRef = useRef(false);
  const frameRef = useRef(0);
  const scrollFrame = useRef(0);
  const flowRef = useRef(false);
  /** Yazarken bölünme değişti: imleç sonraki yaprağa geçtiyse görünür kalsın. */
  const followRef = useRef(false);
  const paintRef = useRef<Fmt | null>(null);
  /** Seçim yokken seçilen punto: sıradaki harfle birlikte uygulanır. */
  const nextSize = useRef<string | null>(null);

  /* ── Görünüm: yakınlaştırma, cetvel, telefon ────────────────────────── */

  const box = pageBox(setup);
  const flow = view.w > 0 && view.w < 700;
  const fit = view.w ? Math.max(40, Math.floor(((view.w - 40) / box.w) * 100)) : 100;
  const storedZoom = Number(useSyncExternalStore(onStorage, () => recall(ZOOM_KEY), () => null)) || null;
  const storedRuler = useSyncExternalStore(onStorage, () => recall(RULER_KEY), () => null);
  const [pickedZoom, setPickedZoom] = useState<number | null>(null);
  const [pickedRuler, setPickedRuler] = useState<boolean | null>(null);
  /* Geniş ekranda sayfa %120 açılır — Word'ün de büyük ekranda yaptığı gibi
     yazı rahat okunur; dar pencerede yaprak sığacak kadar küçülür. */
  const zoom = pickedZoom ?? (flow ? 100 : Math.min(storedZoom ?? (view.w >= 1500 ? 120 : 100), fit));
  const factor = (zoom / 100) * (flow ? 1.12 : 1);
  const showRuler = !flow && (pickedRuler ?? storedRuler !== "0");
  const fullscreen = useSyncExternalStore(onFullscreen, () => !!document.fullscreenElement, () => false);

  const changeZoom = useCallback((v: number) => {
    setPickedZoom(v);
    if (!flowRef.current) remember(ZOOM_KEY, String(v));
  }, []);

  const readPage = useCallback(() => {
    const c = canvasRef.current, s = sheetRef.current;
    if (!c || !s) return;
    const b = pageBox(setupRef.current), sr = s.getBoundingClientRect(), cr = c.getBoundingClientRect();
    const mid = (cr.top + cr.height / 2 - sr.top) / (sr.width / b.w || 1);
    setPage(Math.max(1, Math.floor(mid / (b.h + PAGE_GAP)) + 1));
  }, []);

  /** Yazıyı yapraklara yeniden böler. Yalnız ölçüm ve stil; DOM'a dokunmaz. */
  const relayout = useCallback((): number => {
    const body = bodyRef.current, gaps = gapsRef.current, sheet = sheetRef.current, rules = rulesRef.current;
    if (!body || !gaps || !sheet || !rules) return 1;
    if (flowRef.current) { unpaginate({ body, gaps, sheet, rules }); return 1; }
    return paginate({ body, gaps, sheet, rules }, pageBox(setupRef.current));
  }, []);

  const showCaret = useCallback(() => {
    const c = canvasRef.current, sel = window.getSelection();
    if (!c || !sel?.rangeCount || !bodyRef.current?.contains(sel.focusNode)) return;
    const r = sel.getRangeAt(0).cloneRange();
    r.collapse(sel.focusNode === r.startContainer && sel.focusOffset === r.startOffset);
    const n = sel.focusNode!;
    /* Boş satırda aralığın kutusu yoktur; satırın kendisi ölçülür. */
    const at = r.getClientRects()[0] ?? (n.nodeType === 1 ? (n as HTMLElement) : n.parentElement!).getBoundingClientRect();
    const v = c.getBoundingClientRect();
    if (at.bottom > v.bottom - 24) c.scrollBy({ top: at.bottom - v.bottom + Math.min(120, v.height / 4) });
    else if (at.top < v.top + 30) c.scrollBy({ top: at.top - v.top - 60 });
  }, []);

  const scheduleLayout = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0;
      setPages(relayout());
      if (followRef.current) { followRef.current = false; showCaret(); }
      readPage();
    });
  }, [readPage, relayout, showCaret]);

  /* ── Sayaç ve boşluk durumu ─────────────────────────────────────────── */

  const recount = useCallback(() => {
    const el = bodyRef.current;
    if (!el) return;
    const text = (el.innerText ?? "").replace(/\u00a0/g, " ");
    setCounts({ words: countWords(text), chars: text.replace(/\n/g, "").length });
    setEmpty(!text.trim() && !el.querySelector("img,table,hr,li"));
  }, []);

  const scheduleCount = useCallback(() => {
    if (countTimer.current) window.clearTimeout(countTimer.current);
    countTimer.current = window.setTimeout(() => { recount(); setVersion((v) => v + 1); }, 300);
  }, [recount]);

  /* ── Kaydetme ───────────────────────────────────────────────────────── */

  const scheduleSave = useCallback((ms = 1500) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { flushRef.current(); }, ms);
  }, []);

  const flush = useCallback(async (announce = false) => {
    if (readOnly) return;
    const el = bodyRef.current;
    if (!el) return;
    if (savingRef.current) { queuedRef.current = true; return; }
    if (conflictRef.current && !forceRef.current) return;   // çözülene kadar yazma
    savingRef.current = true;
    queuedRef.current = false;
    let landed = () => {};
    flightRef.current = new Promise<void>((r) => { landed = r; });
    dirtyRef.current = false;             // buradan sonraki her tuş yeniden kirletir
    if (mountedRef.current) { setSaving(true); setError(null); }

    try {
      const res = await saveTeamworkDoc(docId, {
        title: titleRef.current.trim() || "Adsız yazı",
        body: setupMark(setupRef.current) + cleanHtml(el),
      }, forceRef.current ? undefined : revRef.current);
      if (mountedRef.current) setUnreachable(false);
      if ("error" in res) {
        dirtyRef.current = true;
        if (res.conflict) {
          conflictRef.current = true;
          queuedRef.current = false;
          if (mountedRef.current) { setConflict(true); setDirty(true); }
          return;
        }
        if (mountedRef.current) { setError(res.error); setDirty(true); }
        return;
      }
      revRef.current = res.rev;
      forceRef.current = false;
      conflictRef.current = false;
      if (mountedRef.current) {
        setConflict(false);
        setDirty(dirtyRef.current);
      }
      if (announce) router.refresh();      // liste önizlemesi tazelensin
    } catch {
      dirtyRef.current = true;
      if (mountedRef.current) {
        setError(navigator.onLine ? "Sunucuya ulaşılamadı. Birazdan yeniden denenecek." : "İnternet yok. Bağlantı gelince kendiliğinden kaydedilecek.");
        setDirty(true);
        setUnreachable(true);
      }
    } finally {
      savingRef.current = false;
      landed();
      if (mountedRef.current) setSaving(false);
      /* Kaydederken yazmaya devam edildiyse bir tur daha at. HATADA otomatik
         denemeyiz: sunucu hayır diyorsa saniyede bir aynı hatayı basmak
         kullanıcıyı bilgilendirmez, yalnız yorar — "Tekrar dene" elinde. */
      if (queuedRef.current) { queuedRef.current = false; scheduleSave(700); }
    }
  }, [docId, readOnly, router, scheduleSave]);

  useEffect(() => { flushRef.current = () => { void flush(false); }; });

  useEffect(() => {
    if (!unreachable) return;
    const again = () => flushRef.current();
    window.addEventListener("online", again);
    const timer = window.setInterval(again, 10_000);
    return () => { window.removeEventListener("online", again); window.clearInterval(timer); };
  }, [unreachable]);

  /** Yazmayı bırakınca kaydet — her tuşta sunucuya gitmeyelim. */
  const touch = useCallback(() => {
    if (readOnly) return;
    dirtyRef.current = true;
    setDirty(true);
    scheduleSave();
    scheduleCount();
    scheduleLayout();
  }, [readOnly, scheduleSave, scheduleCount, scheduleLayout]);

  /** "Benimkini kaydet" — sunucudakinin üzerine bilerek yazar. */
  const overwrite = useCallback(() => {
    if (readOnly) return;
    forceRef.current = true;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    void flush(true);
  }, [flush, readOnly]);

  /** ⌘S / "Kaydet" — bekleyen zamanlayıcıyı iptal edip hemen yazar. */
  const saveNow = useCallback(() => {
    if (readOnly) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    void flush(true);
  }, [flush, readOnly]);

  /* Sayfadan ayrılırken kaydedilmemiş bir şey kalmasın: hem uyarı, hem
     sökülme anında son bir yazma denemesi.

     Gövde elemanı BURADA yakalanır: React, ref'i geçici efektler çalışmadan
     önce boşaltıyor; `bodyRef.current` sökülme anında null olurdu ve son
     paragraf sessizce kaybolurdu. Kapanış (closure) düğümü canlı tutar. */
  useEffect(() => {
    const el = bodyRef.current;
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      if (countTimer.current) window.clearTimeout(countTimer.current);
      if (frameRef.current) { window.cancelAnimationFrame(frameRef.current); frameRef.current = 0; }
      /* Çakışma çözülmeden çıkılıyorsa yazılmaz: kullanıcı uyarıyı gördü ve
         "Benimkini kaydet" demedi. Aksi hâlde korumalı son yazma denenir. */
      if (dirtyRef.current && el && !readOnly && !conflictRef.current) {
        const last = {
          title: titleRef.current.trim() || "Adsız yazı",
          body: setupMark(setupRef.current) + cleanHtml(el),
        };
        /* Bir kayıt yoldaysa önce o bitsin: sürüm ondan gelir. Beklenmeden
           gönderilen son yazılanlar "başka yerde değişti" sayılıp düşüyordu. */
        void flightRef.current
          .then(async () => { if (!conflictRef.current) await saveTeamworkDoc(docId, last, revRef.current); })
          .catch(() => { /* ekran gitti; uyarıyı gösterecek yer yok */ });
      }
    };
  }, [docId, readOnly]);

  useEffect(() => {
    if (!dirty || readOnly) return;
    const warn = (e: BeforeUnloadEvent) => { if (leavingRef.current) return; e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, readOnly]);

  /* ── İlk boyama ─────────────────────────────────────────────────────── */

  /* Gövde YALNIZ bir kez yazılır. React her render'da innerHTML'i tazelerse
     imleç her tuş vuruşunda başa atlar — contentEditable'ın klasik tuzağı. */
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || paintedRef.current) return;
    paintedRef.current = true;
    /* Boş yazı bir paragrafla başlar: ilk harf de Word'deki gibi paragrafa düşer. */
    el.innerHTML = opened.html.trim() || (readOnly ? "" : "<p><br></p>");
    if (opened.legacy) upgradeHeadings(el);
    /* Tabloyla ya da çizgiyle biten yazıda altına yazılacak bir satır kalsın. */
    if (!readOnly && /^(TABLE|HR)$/.test(el.lastElementChild?.tagName ?? "")) el.insertAdjacentHTML("beforeend", "<p><br></p>");
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch { /* eski tarayıcı */ }
    /* Word gibi: ekran açılınca imleç yazıdadır. Telefonda klavye fırlamasın. */
    if (!readOnly && window.matchMedia("(pointer: fine)").matches) {
      el.focus({ preventScroll: true });
      if (el.firstElementChild) caretIn(el.firstElementChild);
    }
  }, [opened, readOnly]);

  useLayoutEffect(() => {
    flowRef.current = flow;
    relayout();
    scheduleLayout();
  }, [flow, factor, setup, relayout, scheduleLayout]);

  useEffect(() => {
    const canvas = canvasRef.current, body = bodyRef.current, sheet = sheetRef.current;
    if (!canvas || !body || !sheet) return;
    /* Görsel inince, yazı tipi gelince, pencere değişince yeniden bölünür. */
    const ro = new ResizeObserver(() => {
      setNodes((n) => n ?? { body, sheet });
      setView((v) => (v.w === canvas.clientWidth && v.h === canvas.clientHeight ? v : { w: canvas.clientWidth, h: canvas.clientHeight }));
      scheduleLayout();
    });
    ro.observe(canvas);
    ro.observe(body);
    void document.fonts?.ready.then(() => { if (mountedRef.current) { scheduleLayout(); recount(); } });
    return () => ro.disconnect();
  }, [recount, scheduleLayout]);

  /* Yakınlaştırınca bakılan yer yerinde kalsın. */
  const zoomedRef = useRef(factor);
  useLayoutEffect(() => {
    const c = canvasRef.current, was = zoomedRef.current;
    zoomedRef.current = factor;
    if (c && was !== factor && was > 0) c.scrollTop = c.scrollTop * (factor / was);
  }, [factor]);

  const onScroll = useCallback(() => {
    if (scrollFrame.current) return;
    scrollFrame.current = window.requestAnimationFrame(() => { scrollFrame.current = 0; readPage(); });
  }, [readPage]);

  /* ── İmleçteki biçim ────────────────────────────────────────────────── */

  const refreshFmt = useCallback(() => {
    const el = bodyRef.current;
    const sel = window.getSelection();
    /* Seçim yazının dışındaysa (şeritteki bir kutu, arama) son biçim kalır:
       "Sonra: 8 nk" kutusuna yazarken değer sıfırlanmasın. */
    if (!el || !sel?.rangeCount || !el.contains(sel.anchorNode)) return;
    // Araç çubuğundaki bir açılır liste odağı çalınca seçim kaybolur;
    // gövdedeki SON geçerli aralığı burada saklarız.
    rangeRef.current = sel.getRangeAt(0).cloneRange();
    const next = readFmt(el);
    if (next) setFmt((prev) => (sameFmt(prev, next) ? prev : next));
    setSelected(sel.isCollapsed ? 0 : countWords(sel.toString()));
  }, []);

  useEffect(() => {
    let frame = 0;
    const onSelect = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; refreshFmt(); });
    };
    document.addEventListener("selectionchange", onSelect);
    return () => {
      document.removeEventListener("selectionchange", onSelect);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [refreshFmt]);

  /* ── Komutlar ───────────────────────────────────────────────────────── */

  /** Gövdeyi odakla ve seçimi (araç çubuğuna kaydıysa) geri koy. CANLI seçim
   *  yazının içindeyse o geçerlidir; saklanan aralık bir kare geriden gelir. */
  const focusBody = useCallback(() => {
    const el = bodyRef.current;
    const sel = window.getSelection();
    if (!el || !sel) return el;
    const keep = liveRange(el, rangeRef.current)?.cloneRange();
    el.focus({ preventScroll: true });
    if (keep) {
      const now = sel.rangeCount ? sel.getRangeAt(0) : null;
      if (!now || now.compareBoundaryPoints(Range.START_TO_START, keep) !== 0 || now.compareBoundaryPoints(Range.END_TO_END, keep) !== 0) {
        sel.removeAllRanges();
        sel.addRange(keep);
      }
      rangeRef.current = keep;
    }
    return el;
  }, []);

  const exec = useCallback((command: string, value?: string) => {
    if (readOnly) return;
    const el = focusBody();
    if (!el) return;
    if (command === "undo" || command === "redo") {
      try { document.execCommand(command); } catch { /* yoksay */ }
      touch(); refreshFmt();
      return;
    }
    ensureParagraphs(el);
    /* styleWithCSS: renk / hizalama / girinti komutları <font> ya da
       <blockquote> yerine stil üretsin. Temizleyici `style` içinden yalnız
       izinli özellikleri geçirir; <font> hiç izinli değil. */
    const known = MOVING_COMMANDS.has(command) ? inlineStyles(el) : null;
    try { document.execCommand("styleWithCSS", false, CSS_COMMANDS.has(command) ? "true" : "false"); } catch { /* eski */ }
    try { document.execCommand(command, false, value); } catch { /* yoksay */ }
    normalizeFontTags(el);
    if (known) scrubInlined(el, known);
    touch();
    refreshFmt();
  }, [focusBody, readOnly, refreshFmt, touch]);

  /** Seçim yoksa Word'deki gibi imlecin içinde durduğu SÖZCÜK biçimlenir;
   *  sözcüğün dışındaysa biçim bundan sonra yazılana geçer. */
  const onWord = useCallback((run: () => void) => {
    const el = focusBody();
    const sel = window.getSelection();
    if (!el || !sel) return;
    const n = sel.anchorNode, o = sel.anchorOffset;
    const inWord = sel.isCollapsed && n?.nodeType === 3 && LETTER.test((n as Text).data[o - 1] ?? "") && LETTER.test((n as Text).data[o] ?? "");
    if (!inWord) { run(); return; }
    sel.modify("move", "backward", "word");
    sel.modify("extend", "forward", "word");
    rangeRef.current = sel.getRangeAt(0).cloneRange();
    run();
    sel.collapseToEnd();
    refreshFmt();
  }, [focusBody, refreshFmt]);

  const setFont = useCallback((label: string) => {
    const f = FONTS.find((x) => x.label === label);
    if (!f) return;
    onWord(() => exec("fontName", f.value));
    setFmt((p) => ({ ...p, font: label }));
  }, [exec, onWord]);

  /** execCommand("fontSize") yalnız 1–7 kabul eder; en büyüğünü işaret olarak
   *  kullanıp çıkan stili gerçek puntoya çeviriyoruz. */
  const realSize = useCallback((el: HTMLElement, pt: string) => {
    el.querySelectorAll<HTMLElement>('[style*="xxx-large"]').forEach((s) => { s.style.fontSize = `${pt}pt`; });
  }, []);

  const setSize = useCallback((pt: string) => {
    if (!pt || readOnly) return;
    onWord(() => {
      const caret = window.getSelection()?.isCollapsed;
      exec("fontSize", "7");
      if (bodyRef.current) realSize(bodyRef.current, pt);
      nextSize.current = caret ? pt : null;
    });
    setFmt((p) => ({ ...p, size: pt }));
  }, [exec, onWord, readOnly, realSize]);

  const stepSize = useCallback((dir: 1 | -1) => {
    const cur = parseFloat(fmt.size) || 11;
    const list = SIZES.map(Number);
    const next = dir > 0 ? list.find((s) => s > cur) : [...list].reverse().find((s) => s < cur);
    if (next) setSize(String(next));
  }, [fmt.size, setSize]);

  /** Rengi KALDIRIR (Otomatik / Renk yok): işaret rengiyle boyanıp işaret silinir;
   *  böylece kalın, punto ve bağlantı yerinde kalır. */
  const paintColor = useCallback((command: "foreColor" | "hiliteColor", hex: string | null) => {
    onWord(() => {
      if (hex) { exec(command, hex); return; }
      const MARK = "#010203";
      exec(command, MARK);
      const el = bodyRef.current;
      if (!el) return;
      const prop = command === "foreColor" ? "color" : "background-color";
      el.querySelectorAll<HTMLElement>("[style]").forEach((s) => {
        if (hexOf(s.style.getPropertyValue(prop)) !== MARK) return;
        s.style.removeProperty(prop);
        if (!s.getAttribute("style")) s.removeAttribute("style");
      });
    });
    if (hex && command === "foreColor") setLastColor(hex);
    if (hex && command === "hiliteColor") setLastMark(hex);
    refreshFmt();
  }, [exec, onWord, refreshFmt]);

  /** Seçimin dokunduğu bloklar — odak şeritteki bir kutudaysa saklanan aralıktan. */
  const eachBlock = useCallback((run: (_b: HTMLElement) => void) => {
    const el = bodyRef.current;
    if (!el || readOnly) return;
    ensureParagraphs(el);
    for (const b of blocksIn(el, liveRange(el, rangeRef.current))) run(b);
    touch();
    const next = readFmt(el);
    if (next) setFmt(next);
  }, [readOnly, touch]);

  /** Hücrenin çıplak metni paragrafa alınır: girinti ve aralık hücreye değil ona yazılır. */
  const paragraphOf = (b: HTMLElement): HTMLElement => {
    if (b.tagName !== "TD" && b.tagName !== "TH") return b;
    const p = document.createElement("p");
    p.append(...Array.from(b.childNodes));
    b.append(p);
    return p;
  };

  const setParagraph = useCallback((v: { before?: number; after?: number; left?: number; right?: number }) => {
    eachBlock((b) => {
      const p = paragraphOf(b);
      if (v.before !== undefined) p.style.marginTop = `${v.before}pt`;
      if (v.after !== undefined) p.style.marginBottom = `${v.after}pt`;
      if (v.left !== undefined) p.style.marginLeft = v.left ? `${v.left}cm` : "";
      if (v.right !== undefined) p.style.marginRight = v.right ? `${v.right}cm` : "";
    });
    setFmt((f) => ({ ...f, ...v }));
  }, [eachBlock]);

  /**
   * Girinti. Listede tarayıcının iç içe liste davranışı doğrudur; DÜZ
   * paragrafta ise execCommand("indent") Chrome'da
   * `<blockquote style="margin:0 0 0 40px;border:none;padding:0">` üretir ve
   * paragraf ALINTI olur. Bu yüzden girinti `margin-left` ile yazılır, Word
   * gibi bir sonraki sekme durağına (1,27 cm).
   */
  const applyIndent = useCallback((dir: 1 | -1) => {
    const el = bodyRef.current;
    if (readOnly || !el) return;
    if (blocksIn(el, liveRange(el, rangeRef.current)).some((b) => b.closest("li"))) {
      exec(dir > 0 ? "indent" : "outdent");
      return;
    }
    eachBlock((b) => {
      const p = paragraphOf(b);
      const cur = (parseFloat(getComputedStyle(p).marginLeft) || 0) / CM;
      const next = dir > 0 ? (Math.floor(cur / INDENT + 0.02) + 1) * INDENT : (Math.ceil(cur / INDENT - 0.02) - 1) * INDENT;
      p.style.marginLeft = next > 0.05 ? `${Math.round(Math.min(next, 12.7) * 100) / 100}cm` : "";
    });
  }, [eachBlock, exec, readOnly]);

  const setStyle = useCallback((k: StyleKey) => {
    const s = STYLES.find((x) => x.key === k);
    if (!s || readOnly) return;
    exec("formatBlock", s.tag.toUpperCase());
    eachBlock((b) => {
      const block = b.closest<HTMLElement>(s.tag) ?? b;
      if (s.data) block.setAttribute("data-style", s.data); else block.removeAttribute("data-style");
    });
  }, [eachBlock, exec, readOnly]);

  /** Word'ün "Tüm Biçimlendirmeyi Temizle"si: harf biçimi + paragraf Normal'e. */
  const clearFormat = useCallback(() => {
    const el = focusBody();
    const sel = window.getSelection();
    if (!el || !sel || readOnly) return;
    const caret = sel.isCollapsed;
    if (caret) {
      const b = blocksIn(el, liveRange(el, null))[0];
      /* Boş paragrafta silinecek harf yoktur; biçimi taşıyan boş <span> gider. */
      if (b && !b.textContent && !b.querySelector("img,table")) { b.replaceChildren(document.createElement("br")); caretIn(b); }
      else if (b) sel.selectAllChildren(b);
      if (b) rangeRef.current = sel.getRangeAt(0).cloneRange();
      nextSize.current = null;
    }
    exec("removeFormat");
    exec("formatBlock", "P");
    eachBlock((b) => { b.removeAttribute("style"); b.removeAttribute("data-style"); });
    if (caret) sel.collapseToEnd();
    refreshFmt();
  }, [eachBlock, exec, focusBody, readOnly, refreshFmt]);

  /* ── Biçim boyacısı ─────────────────────────────────────────────────── */

  const stopPainting = useCallback(() => { paintRef.current = null; setPainting(false); }, []);

  const paintSelection = useCallback(() => {
    const f = paintRef.current, sel = window.getSelection();
    if (!f || !sel) return;
    if (sel.isCollapsed) { sel.modify("move", "backward", "word"); sel.modify("extend", "forward", "word"); }
    if (sel.isCollapsed) return;
    rangeRef.current = sel.getRangeAt(0).cloneRange();
    stopPainting();
    exec("removeFormat");
    const font = FONTS.find((x) => x.label === f.font);
    if (font && font.label !== "Calibri") exec("fontName", font.value);
    if (f.size && f.size !== "11") { exec("fontSize", "7"); if (bodyRef.current) realSize(bodyRef.current, f.size); }
    if (f.color && f.color !== "#000000") exec("foreColor", f.color);
    if (f.mark) exec("hiliteColor", f.mark);
    for (const [on, cmd] of [[f.bold, "bold"], [f.italic, "italic"], [f.underline, "underline"], [f.strike, "strikeThrough"], [f.sub, "subscript"], [f.sup, "superscript"]] as const) {
      if (document.queryCommandState(cmd) !== on) exec(cmd);
    }
  }, [exec, realSize, stopPainting]);

  /* ── Pano ───────────────────────────────────────────────────────────── */

  /** Blok eklemeden önce imleci bloğa hazırlar. Tarayıcı, başlığın içindeyken
   *  konan paragrafı ve tabloyu başlığın İÇİNE yerleştiriyor (hepsi mavi, iri).
   *  Komutlar tarayıcınındır ki ⌘Z tek tek geri alabilsin. */
  const openGround = useCallback(() => {
    const el = bodyRef.current, sel = window.getSelection();
    if (!el || !sel) return;
    if (!sel.isCollapsed) {
      document.execCommand("delete");
      /* Bütün yazı seçilip değiştiriliyorsa geride boş bir madde kalır; yeni
         içerik o maddenin içine girmesin. */
      for (let li = closestIn(el, "li"), i = 0; li && !(li.textContent ?? "").trim() && i < 9; li = closestIn(el, "li"), i++) document.execCommand("outdent");
      if (!closestIn(el, "p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,pre")) document.execCommand("formatBlock", false, "P");
    }
    const b = closestIn(el, "h1,h2,h3,h4,h5,h6,blockquote,pre,p[data-style]");
    if (!b) return;
    if ((b.textContent ?? "").trim()) document.execCommand("insertParagraph");
    /* Tablo da silindiyse boş başlıkta iki satır kalıyor; biçim yalnız ilkine
       işler, ikincisi başlık olarak dururdu. */
    else for (let i = 0; i < 9 && b.querySelectorAll("br").length > 1; i++) document.execCommand("forwardDelete");
    document.execCommand("formatBlock", false, "P");
    closestIn(el, "p[data-style]")?.removeAttribute("data-style");
  }, []);

  /** Word / Google Docs'tan gelen biçim KORUNUR ama sunucudaki temizleyicinin
   *  aynısından geçer: `mso-*`, script, sınıf, kimlik hiçbiri girmez. Word'ün
   *  sayfa sonu (`<br style="page-break-before:always">`) bizim işarete döner. */
  const insertClipboard = useCallback((html: string, text: string) => {
    const el = bodyRef.current;
    if (!el) return;
    const clean = html ? sanitizeRichText(html.replace(/<br\b[^>]*page-break-before\s*:\s*always[^>]*>/gi, '<hr data-break="page">')) : "";
    if (clean) {
      if (/<(p|h[1-6]|ul|ol|table|hr|blockquote|pre|div)\b/i.test(clean)) openGround();
      try { document.execCommand("insertHTML", false, clean); } catch { /* yoksay */ }
      normalizeFontTags(el);
    } else if (text) {
      try { document.execCommand("insertText", false, text); } catch { /* yoksay */ }
    }
    touch();
    refreshFmt();
  }, [openGround, refreshFmt, touch]);

  /* Kapı BURADA durur, seçicide değil: yapıştırma yolu (onPaste) da aynı
     yerden geçsin — panodan gelen ekran görüntüsü de korumasız kalmasın. */
  const insertImages = useCallback(async (files: File[]) => {
    if (readOnly || !files.length) return;
    setNotice(null);
    setBusyImage(true);
    try {
      for (const file of files) {
        /* YAZI YOLU FÖY YOLUNDAN AYRI AYARLANIR. Föy fotoğrafı için doğru olan
           (JPEG · 1600px · 0,72) belge görseli için yanlıştı: JPEG'in alfa kanalı
           olmadığı için saydam PNG — macOS pencere ekran görüntüsü, şeffaf logo —
           zeminini kaybediyor, 1600px + 0,72 ise yüksek-DPI ekran görüntüsündeki
           METNİ okunmaz hâle getiriyordu. WEBP saydamlığı taşır; belge görseli
           okunmak içindir, bu yüzden daha büyük ve daha az bozulmuş kalır. */
        const prep = await prepareImageUpload(file, { accept: DOC_IMAGE_TYPES, mimeType: "image/webp", maxDim: 2000, quality: 0.85 });
        if ("error" in prep) { setNotice(prep.error); continue; }
        const fd = new FormData();
        fd.append("file", prep.file);
        const res = await uploadDocImage(fd);
        if ("error" in res) { setNotice(res.error); continue; }
        focusBody();
        try { document.execCommand("insertHTML", false, `<img src="${escapeHtml(res.url)}" alt="" />`); } catch { /* yoksay */ }
        refreshFmt();
        touch();
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Resim yüklenemedi.");
    } finally {
      if (mountedRef.current) setBusyImage(false);
    }
  }, [focusBody, readOnly, refreshFmt, touch]);

  const paste = useCallback(async () => {
    if (readOnly) return;
    setNotice(null);
    try {
      const items = await navigator.clipboard.read();
      let html = "", text = "";
      const images: File[] = [];
      for (const it of items) {
        const image = it.types.find((t) => t.startsWith("image/"));
        if (it.types.includes("text/html")) html += await (await it.getType("text/html")).text();
        if (it.types.includes("text/plain")) text += await (await it.getType("text/plain")).text();
        else if (image) images.push(new File([await it.getType(image)], `pano.${image.split("/")[1]}`, { type: image }));
      }
      focusBody();
      if (images.length && !html) await insertImages(images); else insertClipboard(html, text);
    } catch {
      setNotice(`Tarayıcı panoyu okumaya izin vermedi. ${key("V")} ile yapıştırabilirsiniz.`);
    }
  }, [focusBody, insertClipboard, insertImages, key, readOnly]);

  /* ── Ekle ───────────────────────────────────────────────────────────── */

  /** Bloğu imlecin yerine koyar, konan düğümü döner. */
  const insertBlock = useCallback((html: string): HTMLElement | null => {
    const el = focusBody();
    if (!el || readOnly) return null;
    ensureParagraphs(el);
    openGround();
    try { document.execCommand("insertHTML", false, html); } catch { /* yoksay */ }
    const node = el.querySelector<HTMLElement>("[data-new]");
    node?.removeAttribute("data-new");
    /* Ardında yazılacak bir satır her zaman kalsın. */
    if (node && !node.nextElementSibling) {
      const p = document.createElement("p");
      p.append(document.createElement("br"));
      node.after(p);
    }
    return node;
  }, [focusBody, openGround, readOnly]);

  const insertTable = useCallback((rows: number, cols: number) => {
    /* İç içe tablo YOK: hücrenin içine tablo eklenince `table-layout:fixed`
       ile iç tablo hücreyi taşırıyor ve Word çıktısı da bozuluyordu. */
    focusBody();
    if (currentCell(bodyRef.current)) { setNotice("Tablonun içine tablo eklenemez. Önce tablonun dışına çıkın."); return; }
    setNotice(null);
    const row = `<tr>${"<td><br></td>".repeat(cols)}</tr>`;
    const t = insertBlock(`<table data-new><tbody>${row.repeat(rows)}</tbody></table>`) as HTMLTableElement | null;
    const first = t?.rows[0]?.cells[0];
    if (first) caretIn(first);
    touch();
    refreshFmt();
  }, [focusBody, insertBlock, refreshFmt, touch]);

  const insertPageBreak = useCallback(() => {
    focusBody();
    if (closestIn(bodyRef.current, "table,li")) { setNotice("Sayfa sonu listenin ya da tablonun içine konamaz."); return; }
    setNotice(null);
    const hr = insertBlock('<hr data-break="page" data-new>');
    const next = hr?.nextElementSibling;
    if (next) caretIn(next);
    touch();
    relayout();
    next?.scrollIntoView({ block: "center" });
    refreshFmt();
  }, [focusBody, insertBlock, refreshFmt, relayout, touch]);

  const insertText = useCallback((t: string) => exec("insertText", t), [exec]);

  /* ── Bağlantı ───────────────────────────────────────────────────────── */

  const openLink = useCallback(() => {
    if (readOnly) return;
    const el = focusBody();
    if (!el) return;
    const a = closestIn(el, "a");
    const sel = window.getSelection();
    rangeRef.current = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : rangeRef.current;
    setLink({ text: a?.textContent ?? sel?.toString() ?? "", url: a?.getAttribute("href") ?? "", editing: !!a });
  }, [focusBody, readOnly]);

  const applyLink = useCallback((text: string, url: string) => {
    setLink(null);
    /* Pencere kapanınca odak düğmeye döner; seçim ondan SONRA geri konur. */
    window.requestAnimationFrame(() => {
      const el = focusBody();
      if (!el) return;
      const a = closestIn(el, "a");
      const sel = window.getSelection();
      if (a) {
        a.setAttribute("href", url);
        if (a.textContent !== text) a.textContent = text;
      } else if (sel && !sel.isCollapsed && sel.toString() === text) {
        try { document.execCommand("createLink", false, url); } catch { /* yoksay */ }
      } else {
        try { document.execCommand("insertHTML", false, `<a href="${escapeHtml(url)}">${escapeHtml(text)}</a>`); } catch { /* yoksay */ }
      }
      touch();
      refreshFmt();
    });
  }, [focusBody, refreshFmt, touch]);

  const removeLink = useCallback(() => {
    setLink(null);
    window.requestAnimationFrame(() => {
      const el = focusBody();
      const a = closestIn(el, "a");
      if (a) window.getSelection()?.selectAllChildren(a);
      try { document.execCommand("unlink"); } catch { /* yoksay */ }
      touch();
      refreshFmt();
    });
  }, [focusBody, refreshFmt, touch]);

  /* ── Tablo ──────────────────────────────────────────────────────────── */

  const addRow = useCallback((where: "above" | "below") => {
    const cell = currentCell(bodyRef.current);
    /* Tip ZORLAMASI değil gerçek kontrol: yapıştırılan bozuk bir tabloda
       hücrenin ebeveyni <tr> olmayabilir; `row.cells` okuması editörü
       çökertip kaydedilmemiş yazıyı götürüyordu. */
    const parent = cell?.parentElement;
    const row = parent instanceof HTMLTableRowElement ? parent : null;
    if (!cell || !row) return;
    const fresh = document.createElement("tr");
    for (let i = 0; i < row.cells.length; i++) {
      const td = document.createElement("td");
      td.appendChild(document.createElement("br"));
      fresh.appendChild(td);
    }
    const table = cell.closest("table");
    const inHead = row.parentElement?.tagName === "THEAD";
    if (inHead && where === "below") {
      const tbody = table?.querySelector("tbody");
      if (tbody) tbody.insertBefore(fresh, tbody.firstChild);
      else row.parentElement?.appendChild(fresh);
    } else {
      row.parentElement?.insertBefore(fresh, where === "above" ? row : row.nextSibling);
    }
    if (fresh.cells[cell.cellIndex]) caretIn(fresh.cells[cell.cellIndex]);
    touch();
  }, [touch]);

  const addColumn = useCallback((where: "left" | "right") => {
    const cell = currentCell(bodyRef.current);
    const table = cell?.closest("table");
    if (!cell || !table) return;
    const at = where === "left" ? cell.cellIndex : cell.cellIndex + 1;
    keepWidths(table, at, 1, () => Array.from(table.rows).forEach((r) => {
      const fresh = document.createElement(r.cells[Math.min(at, r.cells.length - 1)]?.tagName === "TH" ? "th" : "td");
      fresh.appendChild(document.createElement("br"));
      r.insertBefore(fresh, r.cells[at] ?? null);
    }));
    touch();
  }, [touch]);

  const removeRow = useCallback(async () => {
    const cell = currentCell(bodyRef.current);
    const parent = cell?.parentElement;
    const row = parent instanceof HTMLTableRowElement ? parent : null;
    const table = cell?.closest("table");
    if (!cell || !row || !table) return;
    if ((row.textContent ?? "").trim() &&
      !(await ask({ message: "Bu satır ve içindeki metin silinsin mi?", confirmLabel: "Satırı sil", tone: "danger" }))) return;
    if (table.rows.length <= 1) table.remove();
    else row.remove();
    touch();
    refreshFmt();
  }, [ask, refreshFmt, touch]);

  const removeColumn = useCallback(async () => {
    const cell = currentCell(bodyRef.current);
    const table = cell?.closest("table");
    if (!cell || !table) return;
    const index = cell.cellIndex;
    const filled = Array.from(table.rows).some((r) => (r.cells[index]?.textContent ?? "").trim());
    if (filled &&
      !(await ask({ message: "Bu sütun ve içindeki metin silinsin mi?", confirmLabel: "Sütunu sil", tone: "danger" }))) return;
    const firstRow = table.rows[0];
    if (firstRow && firstRow.cells.length <= 1) table.remove();
    else keepWidths(table, index, -1, () => Array.from(table.rows).forEach((r) => r.cells[index]?.remove()));
    touch();
    refreshFmt();
  }, [ask, refreshFmt, touch]);

  const removeTable = useCallback(async () => {
    const table = currentCell(bodyRef.current)?.closest("table");
    if (!table) return;
    if (!(await ask({ message: "Tablo tümüyle silinsin mi?", confirmLabel: "Tabloyu sil", tone: "danger" }))) return;
    const next = table.nextElementSibling ?? table.previousElementSibling;
    table.remove();
    if (next) { bodyRef.current?.focus({ preventScroll: true }); caretIn(next); }
    touch();
    refreshFmt();
  }, [ask, refreshFmt, touch]);

  /** İlk satır başlık satırı olur (kalın, gri) ya da düz satıra döner. */
  const toggleHeadRow = useCallback(() => {
    const cell = currentCell(bodyRef.current);
    const first = cell?.closest("table")?.rows[0];
    if (!cell || !first) return;
    const at = first === cell.parentElement ? cell.cellIndex : -1;
    const tag = first.querySelector("th") ? "td" : "th";
    for (const c of Array.from(first.cells)) {
      const n = document.createElement(tag);
      for (const a of Array.from(c.attributes)) n.setAttribute(a.name, a.value);
      n.append(...Array.from(c.childNodes));
      c.replaceWith(n);
    }
    if (at >= 0 && first.cells[at]) caretIn(first.cells[at], true);
    touch();
    refreshFmt();
  }, [refreshFmt, touch]);

  /* Sütun çizgisini sürüklemek (fare). */
  useEffect(() => {
    const el = bodyRef.current;
    return el && !readOnly ? columnResizer(el, touch) : undefined;
  }, [readOnly, touch]);

  const shadeCells = useCallback((hex: string | null) => {
    const el = bodyRef.current;
    const table = currentCell(el)?.closest("table");
    const range = el && liveRange(el, rangeRef.current);
    if (!table || !range) return;
    for (const c of Array.from(table.querySelectorAll<HTMLElement>("td,th"))) {
      if (!range.intersectsNode(c)) continue;
      if (hex) c.style.backgroundColor = hex; else c.style.removeProperty("background-color");
      if (!c.getAttribute("style")) c.removeAttribute("style");
    }
    touch();
  }, [touch]);

  /* ── Resim ──────────────────────────────────────────────────────────── */

  const imageWidth = useCallback((percent: number) => {
    const el = imgRef.current;
    if (!el) return;
    el.style.width = `${percent}%`;
    el.style.height = "auto";
    touch();
  }, [touch]);

  const removeImage = useCallback(() => {
    const el = imgRef.current;
    if (!el) return;
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNode(el);
    bodyRef.current?.focus({ preventScroll: true });
    sel?.removeAllRanges();
    sel?.addRange(r);
    setImg(null);
    try { document.execCommand("delete"); } catch { /* yoksay */ }
    touch();
    refreshFmt();
  }, [refreshFmt, setImg, touch]);

  /* ── Sayfa yapısı ───────────────────────────────────────────────────── */

  const applySetup = useCallback((s: PageSetup) => {
    if (readOnly) return;
    const next = cleanSetup(s);
    setupRef.current = next;
    setSetupState(next);
    touch();
  }, [readOnly, touch]);

  /* ── Bul ve değiştir ────────────────────────────────────────────────── */

  const showRange = useCallback((r: Range) => {
    const c = canvasRef.current;
    if (!c) return;
    const at = r.getBoundingClientRect(), v = c.getBoundingClientRect();
    if (at.top < v.top + 60 || at.bottom > v.bottom - 40) c.scrollBy({ top: at.top - v.top - v.height / 3 });
    if (at.right > v.right - 16 || at.left < v.left + 8) c.scrollBy({ left: at.left - v.left - v.width / 3 });
  }, []);

  const replaceRange = useCallback((r: Range, text: string) => {
    const el = bodyRef.current, sel = window.getSelection();
    if (!el || !sel || readOnly) return;
    el.focus({ preventScroll: true });
    sel.removeAllRanges();
    sel.addRange(r);
    try { document.execCommand(text ? "insertText" : "delete", false, text); } catch { /* yoksay */ }
    setVersion((v) => v + 1);
    touch();
  }, [readOnly, touch]);

  const closeFind = useCallback((at: Range | null) => {
    setFind(null);
    const el = bodyRef.current, sel = window.getSelection();
    if (!el || !sel) return;
    el.focus({ preventScroll: true });
    if (at && el.contains(at.commonAncestorContainer)) { sel.removeAllRanges(); sel.addRange(at); }
  }, []);

  /* ── Arşivden çıkar ─────────────────────────────────────────────────── */

  /* Arşivli yazı /documents listesinden düşüyor; yani burası onu geri
     açabileceğin TEK yer. Eskiden bu ekrandaki cümle "bir yöneticinin yazıyı
     arşivden çıkarması gerekir" diyordu ama öyle bir eylem hiç yoktu:
     arşivlenen yazı kalıcı olarak donuyordu. Kural sunucuda (yönetici ya da
     ekleyen); yetkisi olmayana ne yapması gerektiğini söyleyen Türkçe cümle
     uyarı satırında çıkar. */
  const unarchive = useCallback(async () => {
    setNotice(null);
    setUnarchiving(true);
    try {
      const res = await unarchiveOperationDocument(docId);
      if ("error" in res) { setNotice(res.error); return; }
      router.refresh();
    } catch {
      setNotice("Arşivden çıkarılamadı. Tekrar deneyin.");
    } finally {
      if (mountedRef.current) setUnarchiving(false);
    }
  }, [docId, router]);

  /* ── Yazı alanının olayları ─────────────────────────────────────────── */

  /* Silme ve Enter'dan önceki satır içi stiller (bkz. scrubInlined). React'in
     `onBeforeInput`'u tarayıcının olayı değildir, o yüzden doğrudan dinlenir. */
  const knownRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || readOnly) return;
    const before = (e: InputEvent) => { knownRef.current = /^delete|^insertParagraph/.test(e.inputType) ? inlineStyles(el) : null; };
    el.addEventListener("beforeinput", before);
    return () => el.removeEventListener("beforeinput", before);
  }, [readOnly]);

  function onInput(e: React.FormEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    const type = (e.nativeEvent as InputEvent).inputType;
    /* Konu başlığından sonraki paragraf Normal'dir (Word: "sonraki stil"). */
    if (type === "insertParagraph") {
      const p = closestIn(el, 'p[data-style="title"],p[data-style="subtitle"]');
      if (p && !p.textContent) p.removeAttribute("data-style");
    }
    if (nextSize.current) { realSize(el, nextSize.current); if (type !== "insertParagraph") nextSize.current = null; }
    /* Her şey silinince yazı yine bir paragrafla başlasın. */
    if (!el.firstElementChild && !el.textContent) {
      el.innerHTML = "<p><br></p>";
      caretIn(el.firstElementChild!);
    }
    if (knownRef.current) {
      scrubInlined(el, knownRef.current);
      knownRef.current = null;
    }
    if (img && !img.isConnected) setImg(null);
    followRef.current = true;
    touch();
  }

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
    if (readOnly) return;
    e.preventDefault();
    const dt = e.clipboardData;
    const html = dt.getData("text/html");
    const images = Array.from(dt.files ?? []).filter((f) => f.type.startsWith("image/"));
    /* Word'den kopyalanan METİN panoya bir de resmini koyar; metin varsa o girer. */
    if (images.length && !dt.getData("text/plain").trim()) { void insertImages(images); return; }
    insertClipboard(html, dt.getData("text/plain"));
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    const images = Array.from(e.dataTransfer.files ?? []).filter((f) => f.type.startsWith("image/"));
    if (readOnly || !images.length) return;
    e.preventDefault();
    const at = caretAt(e.clientX, e.clientY);
    if (at && e.currentTarget.contains(at.node)) {
      window.getSelection()?.collapse(at.node, at.offset);
      refreshFmt();
    }
    void insertImages(images);
  }

  function onMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    const t = e.target;
    if (t instanceof HTMLImageElement && !readOnly) {
      e.preventDefault();
      const r = document.createRange();
      r.selectNode(t);
      e.currentTarget.focus({ preventScroll: true });
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      setImg(t);
      setTab("image");
    } else if (img) setImg(null);
  }

  /** Kenar boşluğuna tıklamak en yakın satıra imleç koyar (Word). */
  function onSheetDown(e: React.MouseEvent<HTMLDivElement>) {
    const el = bodyRef.current;
    if (!el || readOnly || e.button !== 0 || el.contains(e.target as Node)) return;
    e.preventDefault();
    setImg(null);
    const r = el.getBoundingClientRect();
    const at = caretAt(Math.min(r.right - 3, Math.max(r.left + 2, e.clientX)), Math.min(r.bottom - 3, Math.max(r.top + 2, e.clientY)));
    el.focus({ preventScroll: true });
    if (at && el.contains(at.node)) window.getSelection()?.collapse(at.node, at.offset);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (readOnly) return;
    const el = bodyRef.current;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === "Escape") {
      if (painting) { e.preventDefault(); stopPainting(); }
      else if (img) setImg(null);
      return;
    }
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "b") { e.preventDefault(); exec("bold"); return; }
      if (k === "i") { e.preventDefault(); exec("italic"); return; }
      if (k === "u") { e.preventDefault(); exec("underline"); return; }
      if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); exec("redo"); return; }
      if (k === "z") { e.preventDefault(); exec("undo"); return; }
      if (k === "enter") { e.preventDefault(); insertPageBreak(); return; }
      if (e.shiftKey && (k === ">" || k === ".")) { e.preventDefault(); stepSize(1); return; }
      if (e.shiftKey && (k === "<" || k === ",")) { e.preventDefault(); stepSize(-1); return; }
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const cell = currentCell(el);
      if (!cell) { applyIndent(e.shiftKey ? -1 : 1); return; }
      if (!moveCell(cell, e.shiftKey ? -1 : 1)) addRow("below");
      refreshFmt();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      /* Boş alıntı / kod satırında Enter normal paragrafa çıkarır. */
      const b = closestIn(el, "blockquote,pre");
      if (b && !(b.textContent ?? "").trim()) { e.preventDefault(); setStyle("normal"); }
      return;
    }
    if (e.key === " " && el) {
      /* "* " ve "1. " yazınca liste başlar (Word'ün otomatik biçimi). */
      const p = closestIn(el, "p");
      const before = p && !p.closest("li,td,th") ? textBeforeCaret(p) : null;
      const list = before === "*" || before === "-" || before === "•" ? "insertUnorderedList" : before === "1." || before === "1)" ? "insertOrderedList" : null;
      if (list && p) {
        e.preventDefault();
        const sel = window.getSelection()!;
        const r = sel.getRangeAt(0).cloneRange();
        r.setStart(p, 0);
        sel.removeAllRanges();
        sel.addRange(r);
        document.execCommand("delete");
        rangeRef.current = sel.getRangeAt(0).cloneRange();
        exec(list);
      }
    }
  }

  /* Sayfanın her yerinde çalışan kısayollar (şerit ya da ad kutusu odaktayken
     de). Yakalama aşamasında: ⌘K genel aramaya, ⌘F ve ⌘S tarayıcıya gitmesin. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const k = e.key.toLowerCase();
      if (k === "f") { e.preventDefault(); setFind((f) => ({ replace: f?.replace ?? false })); }
      if (readOnly) return;
      if (k === "s") { e.preventDefault(); saveNow(); }
      if (k === "k") { e.preventDefault(); openLink(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openLink, readOnly, saveNow]);

  /* ── Word olarak indir ──────────────────────────────────────────────── */

  /* GERÇEK .docx (bkz. docx-export.ts). Eskiden HTML `.doc` uzantısıyla
     iniyordu: Word "biçim ile uzantı uyuşmuyor" diye soruyor, görseller
     dosyaya girmiyordu. Paket kurulamazsa (çok eski tarayıcı) eski yol
     yedektir — indirme hiçbir durumda boş dönmez. */
  const [busyWord, setBusyWord] = useState(false);
  async function downloadWord() {
    const el = bodyRef.current;
    if (busyWord || !el) return;
    const name = (title || "yazi").replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "yazi";
    const save = (blob: Blob, ext: string) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      /* İptal bir sonraki tick'e ERTELENİR: Safari/Firefox indirmeyi senkron
         başlatmadığı için aynı blokta iptal edilen blob URL'inde düğme sessizce
         hiçbir şey yapmamış görünüyordu. Tek atımlık, temizlik gerektirmez. */
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    setBusyWord(true);
    try {
      const { buildDocx } = await import("@/components/documents/docx-export");
      save(await buildDocx(title, el, setup), "docx");
    } catch {
      const html =
        `<html xmlns:o="urn:schemas-microsoft-com:office:office" ` +
        `xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">` +
        `<head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
        `<style>${legacyDocCss(setup)}</style></head><body><div class="S">` +
        cleanHtml(el).replace(/<hr\b[^>]*data-break[^>]*>/gi, `<br clear="all" style="page-break-before:always">`) +
        `</div></body></html>`;
      save(new Blob(["\uFEFF", html], { type: "application/msword" }), "doc");
    } finally {
      setBusyWord(false);
    }
  }

  /* ── Görünüm ────────────────────────────────────────────────────────── */

  const actions: WordActions = {
    undo: () => exec("undo"), redo: () => exec("redo"),
    cut: () => { focusBody(); document.execCommand("cut"); touch(); },
    copy: () => { focusBody(); document.execCommand("copy"); },
    paste: () => void paste(),
    painter: () => {
      if (painting) { stopPainting(); return; }
      const el = focusBody();
      const f = el && readFmt(el);
      if (f) { paintRef.current = f; setPainting(true); }
    },
    toggle: (cmd) => exec(cmd),
    align: (a) => exec({ left: "justifyLeft", center: "justifyCenter", right: "justifyRight", justify: "justifyFull" }[a]),
    font: setFont, size: setSize, stepSize,
    color: (h) => paintColor("foreColor", h), mark: (h) => paintColor("hiliteColor", h),
    clear: clearFormat, style: setStyle,
    indent: applyIndent,
    spacing: (v) => { eachBlock((b) => { b.style.lineHeight = lineHeightOf(v); }); setFmt((f) => ({ ...f, spacing: v })); },
    paragraph: setParagraph,
    find: (replace) => setFind({ replace }),
    link: openLink, table: insertTable, image: () => imageRef.current?.click(),
    rule: () => exec("insertHorizontalRule"), pageBreak: insertPageBreak, text: insertText,
    setup: applySetup,
    row: addRow, column: addColumn, removeRow: () => void removeRow(), removeColumn: () => void removeColumn(), removeTable: () => void removeTable(),
    headRow: toggleHeadRow, shade: shadeCells,
    imageWidth, removeImage,
    zoom: (z) => changeZoom(z === "100" ? 100 : z === "width" ? Math.min(200, fit) : Math.max(40, Math.min(fit, Math.floor(((view.h - 34) / (box.h + 24)) * 100)))),
    ruler: () => { setPickedRuler(!showRuler); remember(RULER_KEY, showRuler ? "0" : "1"); },
    fullscreen: () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => setNotice("Tarayıcı tam ekrana izin vermedi.")); },
  };
  const css = useMemo(() => printCss(setup), [setup]);
  const message = notice ?? error;

  return (
    <div className={carlito.variable}>
      <OfficeFrame app="word">
        <style dangerouslySetInnerHTML={{ __html: DOC_CSS }} />
        <style dangerouslySetInnerHTML={{ __html: css }} />
        <style ref={rulesRef} />

        <OfficeTitleBar
          app="word"
          backHref={back}
          backLabel={backLabel}
          name={readOnly ? (
            <span className="truncate px-2 text-[15px] font-medium">{title}</span>
          ) : (
            <OfficeName
              value={title}
              onChange={(e) => { setTitle(e.target.value); titleRef.current = e.target.value; touch(); }}
              onBlur={() => { if (dirtyRef.current) saveNow(); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusBody(); } }}
              onFocus={(e) => {
                /* "Adsız yazı" bir ad değil, ad YOKLUĞUNUN etiketi. Kullanıcı
                   yazmaya başlarken önce onu silmek zorunda kalmasın: odakta
                   tamamı seçili gelir, ilk harf üzerine yazar. */
                if (e.target.value.trim() === "Adsız yazı") e.target.select();
              }}
              aria-label="Yazının adı"
              title="Yazının adı — değiştirmek için tıklayın"
              placeholder="Yazıya bir ad verin"
              maxLength={300}
              className="pointer-coarse:h-10"
            />
          )}
          status={
            <SaveStatus
              state={readOnly ? "readonly" : conflict ? "conflict" : saving ? "saving" : error ? "error" : dirty ? "dirty" : "saved"}
              savedTo={savedTo}
              onSave={saveNow}
              onReload={() => { leavingRef.current = true; window.location.reload(); }}
              onOverwrite={overwrite}
            />
          }
          people={<PresenceBar channelKey={`doc:${docId}`} me={me} className="text-ink" />}
          actions={
            <>
              <OfficeBarButton onClick={() => void downloadWord()} disabled={busyWord} title="Word dosyası olarak indir (.docx)" aria-label="Word olarak indir">
                {busyWord ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <FileDown size={16} aria-hidden />}
                <span className="max-md:hidden">İndir</span>
              </OfficeBarButton>
              <OfficeBarButton onClick={() => window.print()} title={`Yazdır ya da PDF olarak kaydet (${key("P")})`} aria-label="Yazdır">
                <Printer size={16} aria-hidden />
                <span className="max-md:hidden">Yazdır</span>
              </OfficeBarButton>
            </>
          }
        />

        <WordRibbon
          tab={tab} onTab={setTab} readOnly={readOnly} fmt={fmt} setup={setup} actions={actions}
          painting={painting} busyImage={busyImage} lastColor={lastColor} lastMark={lastMark}
          ruler={showRuler} flow={flow} imageSelected={!!img} fullscreen={fullscreen}
        />

        {readOnly && (
          <div className="no-print mx-2 mb-1.5 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[8px] bg-warning-soft px-3 py-2 text-[13px] text-ink">
            {/* Salt okunurluğun TEK sebebi arşivdir (bkz. page.tsx: canEdit). */}
            <span>Bu yazı arşivlendi, içerik salt okunur.</span>
            <Button size="sm" variant="secondary" onClick={unarchive} loading={unarchiving}>
              {!unarchiving && <ArchiveRestore size={14} aria-hidden />} Arşivden çıkar
            </Button>
          </div>
        )}
        {message && (
          <div role="alert" className="no-print anim-fade-down mx-2 mb-1.5 flex shrink-0 items-start gap-2 rounded-[8px] bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
            <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 break-words">{message}</span>
            <button type="button" aria-label="Kapat" onClick={() => { setNotice(null); if (!notice) setError(null); }} className="tap-target -my-0.5 grid size-6 shrink-0 place-items-center rounded-[5px] hover:bg-danger/10">
              <X size={14} aria-hidden />
            </button>
          </div>
        )}

        <input
          ref={imageRef} type="file" accept={DOC_IMAGE_ACCEPT} multiple className="hidden"
          onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; void insertImages(files); }}
        />

        <div className="relative min-h-0 flex-1 print:static">
          <div ref={canvasRef} data-flow={flow || undefined} onScroll={onScroll} className="doc-canvas h-full overflow-auto overscroll-contain">
            <div className="doc-zoom" style={{ zoom: factor, width: flow ? undefined : box.w }}>
              {showRuler && <Ruler setup={setup} left={fmt.left} right={fmt.right} readOnly={readOnly} onSetup={applySetup} onIndent={setParagraph} />}
              <div ref={sheetRef} className="doc-sheet" onMouseDown={onSheetDown}>
                <div className="doc-flow">
                  <div ref={gapsRef} className="doc-gaps" aria-hidden />
                  <div
                    ref={bodyRef}
                    contentEditable={!readOnly}
                    suppressContentEditableWarning
                    onInput={onInput}
                    onBlur={() => { if (dirtyRef.current) flushRef.current(); }}
                    onPaste={onPaste}
                    onDrop={onDrop}
                    onDragOver={(e) => { if (!readOnly && e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
                    onKeyDown={onKeyDown}
                    onMouseDown={onMouseDown}
                    onMouseUp={() => { if (paintRef.current) window.setTimeout(paintSelection, 0); }}
                    role="textbox"
                    aria-multiline="true"
                    aria-label="Yazı gövdesi"
                    aria-readonly={readOnly || undefined}
                    data-empty={empty && !readOnly ? "true" : undefined}
                    data-paint={painting ? "" : undefined}
                    data-placeholder="Yazmaya başlayın…"
                    className="doc-body"
                  />
                </div>
                {img && nodes && <ImageBox img={img} sheet={nodes.sheet} onDone={touch} />}
              </div>
            </div>
          </div>
          {find && (
            <FindPanel
              body={nodes?.body ?? null} version={version}
              replaceMode={find.replace && !readOnly} onReplaceMode={(replace) => setFind({ replace })}
              onShow={showRange} onReplace={replaceRange} onClose={closeFind}
            />
          )}
        </div>

        <OfficeStatusBar right={<OfficeZoom value={zoom} onChange={changeZoom} />}>
          {!flow && <span>Sayfa {Math.min(page, pages)} / {pages}</span>}
          <span>{selected > 0 ? `${selected} / ` : ""}{counts.words.toLocaleString("tr-TR")} sözcük</span>
          <span className="max-sm:hidden">{counts.chars.toLocaleString("tr-TR")} karakter</span>
        </OfficeStatusBar>

        <div id={LAYER_ID} />
        {link && <LinkDialog draft={link} onClose={() => { setLink(null); window.requestAnimationFrame(focusBody); }} onApply={applyLink} onRemove={removeLink} />}
        {dialog}
      </OfficeFrame>
    </div>
  );
}

/**
 * KAYIT DURUMU — mavi çubukta, adın yanında. Ne olduğunu VE nereye
 * kaydedildiğini söyler (Aslı Hanım, 2026-09-07: "Nereye kaydetti?").
 */
function SaveStatus({ state, savedTo, onSave, onReload, onOverwrite }: {
  state: "readonly" | "conflict" | "saving" | "error" | "dirty" | "saved";
  savedTo: string;
  onSave: () => void;
  onReload: () => void;
  onOverwrite: () => void;
}) {
  const solid = "h-7 bg-white px-2.5 text-[var(--office)] hover:bg-white/85 pointer-coarse:h-9";
  if (state === "conflict") {
    return (
      <span role="alert" className="flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-medium text-white max-lg:hidden"><AlertCircle size={14} aria-hidden /> Başka bir yerde değişti</span>
        <OfficeBarButton onClick={onReload} title="Başka bir yerde değişti — son hâlini aç" className={solid}>Yenile</OfficeBarButton>
        <OfficeBarButton onClick={onOverwrite} title="Ekrandaki hâli kaydet" className={cn(solid, "bg-white/20 text-white hover:bg-white/30")}>Benimkini kaydet</OfficeBarButton>
      </span>
    );
  }
  if (state === "error") {
    return (
      <span role="alert" className="flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-medium text-white max-sm:hidden"><CloudOff size={14} aria-hidden /> Kaydedilemedi</span>
        <OfficeBarButton onClick={onSave} className={solid}><RotateCw size={13} aria-hidden /> Tekrar dene</OfficeBarButton>
      </span>
    );
  }
  const label = { readonly: "Salt okunur", saving: "Kaydediliyor…", dirty: "Kaydedilmedi", saved: `Kaydedildi · ${savedTo}` }[state];
  return (
    <span aria-live="polite" className="flex items-center gap-1.5" title={state === "saved" ? `Konum: ${savedTo}` : undefined}>
      {state === "saving" && <Loader2 size={13} className="animate-spin" aria-hidden />}
      {state === "saved" && <Check size={14} aria-hidden />}
      <span className="max-w-[320px] truncate max-md:sr-only">{label}</span>
      {state === "dirty" && <OfficeBarButton onClick={onSave} className="h-7 px-2 underline-offset-2 hover:underline">Kaydet</OfficeBarButton>}
    </span>
  );
}
