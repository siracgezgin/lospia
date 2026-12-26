"use client";

/**
 * Hesap tablosu düzenleyici — Excel / Google Sheets davranışı.
 *
 * Aslı Hanım (2026-08-24): "Sheets kısmını tamamen Excel gibi yapalım, Google
 * Sheet'te olduğu gibi. Profesyonelce olmalı." İlk sürümden sonra üç eksik
 * söyledi ve bu sürüm onları kapatır:
 *   • sayfa sekmeleri yok        → altta Sayfa1/Sayfa2… sekmeleri
 *   • doldurma tutamağı + sağ tık yok → köşeden çekip doldurma, sağ tık menüsü
 *   • biçimlendirme zayıf        → dolgu/yazı rengi, kenarlık, birleştirme,
 *                                  metni kaydır, ondalık artır/azalt
 * Kaydetme de elle değil, kendiliğinden (üst bileşen yürütür).
 *
 * NEDEN KÜTÜPHANE DEĞİL: panelin hızı yeni düzeltilmişti; sırf bu ekran için
 * ~1MB'lık bir paket taşımak mantıksızdı (kullanıcı kararı).
 *
 * MİMARİ
 *  • Tek doğruluk kaynağı `wb` (çok sayfalı kitap, lib/sheets/model).
 *  • Etkin sayfa her değiştiğinde bir kez hesaplanır (lib/sheets/formula).
 *  • Satır PENCERELEMESİ: yalnız görünen satırlar DOM'a çizilir.
 *  • Geri al/ileri al: kitap anlık görüntüsü yığını (hücreler seyrek, ucuz).
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight,
  Undo2, Redo2, Sigma, Plus, WrapText,
  PaintBucket, Baseline, Square, Combine, X, Pencil, ImagePlus, ImageOff, Loader2,
  Search, ChevronUp, ChevronDown, ListFilter,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useConfirm } from "@/components/ui/useConfirm";
import { SelectInput } from "@/components/ui/Field";
import { ImagePicker } from "./ImagePicker";
import { signSheetImages } from "@/lib/actions/sheet-images";
import {
  GUTTER_W, HEAD_H, ROW_H, MAX_COLS, MAX_ROWS,
  activeSheet, colName, colWidth, deleteCols, deleteRows, emptySheet, emptyWorkbook,
  dataBlock, getCell, insertCols, insertRows, key, mergeAt, mergeKey, mergesOf, newSheetId, reorderRows,
  rowHeight, setCell, toA1, uniqueSheetName, withCells, withSheet,
  type Cell, type CellStyle, type NumberFormat, type Sheet, type WorkbookSnapshot,
} from "@/lib/sheets/model";
import { evaluateSheet, isError, parseNumber, shiftFormula, type Scalar } from "@/lib/sheets/formula";
import { alignOf, formatValue, NUMBER_FORMAT_LABELS } from "@/lib/sheets/format";
import { fitRowHeights, fontsReady, fontsReadyOnServer, subscribeFontsReady } from "@/lib/sheets/autofit";
import { isImageFile, uploadSheetImage } from "@/lib/sheets/upload-image";
import { parseClipboardGrid } from "@/lib/sheets/clipboard";

export interface SheetEditorApi {
  getSnapshot: () => WorkbookSnapshot;
}

interface Props {
  initialSnapshot: WorkbookSnapshot | null;
  readOnly?: boolean;
  onReady: (_api: SheetEditorApi) => void;
  onDirty?: () => void;
}

type Sel = { r1: number; c1: number; r2: number; c2: number };
/** `quick`: düzenleme YAZARAK başladı (çift tık/F2 değil) — Excel'deki gibi ok
 *  tuşları imleci değil hücreyi yürütür: onaylar ve o yöne geçer. */
type EditState = { r: number; c: number; draft: string; quick?: boolean };

/** Hücre kenarlığı — Excel'in ince çizgisi. 1,5 px mürekkep siyahı tabloyu
 *  olduğundan ağır gösteriyordu; ızgara çizgisinden (hairline) yine belirgin. */
const CELL_BORDER = "1px solid var(--color-line-strong)";

/** Pano izni reddedildiğinde gösterilir — sessizce hiçbir şey yapmasın. */
const FILTER_BLOCKS = "Süzgeç açıkken yapılamaz — önce süzgeci kaldırın";
const CLIPBOARD_WRITE_HINT = "Tarayıcı panoya yazamadı — ⌘C / Ctrl+C (kesmek için ⌘X / Ctrl+X) kullanın.";
const norm = (s: Sel) => ({
  r1: Math.min(s.r1, s.r2), c1: Math.min(s.c1, s.c2),
  r2: Math.max(s.r1, s.r2), c2: Math.max(s.c1, s.c2),
});
const inSel = (s: Sel, r: number, c: number) => {
  const n = norm(s);
  return r >= n.r1 && r <= n.r2 && c >= n.c1 && c <= n.c2;
};

/* TAŞMA PAYI SATIR DEĞİL PİKSEL.
   `OVERSCAN = 6` satırdı ve 30 piksellik satırlarda doğruydu. AFCOM'da satır
   yüksekliği 400 piksele çıkıyor: altı satır yukarı + altı satır aşağı, 600
   piksellik bir görünüm için ekranın BEŞ KATINI çizdiriyordu — üstelik o
   hücrelerin içi 500 karakterlik sarmalı metin. Sıraç (2026-09-16): "Aşırı
   kasıyor… aşağı inerken çok yavaş."
   Piksel cinsinden pay, satır ne kadar yüksek olursa olsun aynı kalır. */
const OVERSCAN_PX = 240;
/** Piksel payının üstüne EN AZ bu kadar satır. Uzun metinli satırlarda
 *  (300px) piksel payı tek satırı bile kapsamıyor. */
const ROW_OVERSCAN = 2;

/** Bundan geniş bir seçimde (⌘A gibi) biçim yalnız DOLU hücrelere yazılır. */
const WIDE_SELECTION = 20_000;

/** Dolgu ve yazı paleti — yazı editörüyle (DocEditor.DOC_COLORS) ve kişi
 *  paletiyle AYNI aile. Önce genel bir Tailwind paletiydi; tablodaki kırmızı
 *  ile yazıdaki kırmızı birbirini tutmuyordu. İlk göz "yok" demektir. */
const FILL_COLORS = [
  "", "#ffd4d4", "#fdebd9", "#f5dac0", "#dcf0e0", "#dbe7f8", "#ece4fb", "#fbe2f0", "#e8f0f6", "#111827",
];
const TEXT_COLORS = [
  "", "#d82717", "#dc751f", "#c08921", "#1e713d", "#1f63cb", "#7a3bed", "#ce2a93", "#5a6e8b", "#ffffff",
];

export function SpreadsheetEditor({ initialSnapshot, readOnly = false, onReady, onDirty }: Props) {
  const { ask, dialog } = useConfirm();
  /* GÖRSEL HÜCRESİ. Hücre yalnız Drive kaydının kimliğini tutar; görüntülenebilir
     adres imzalıdır ve saatliktir, o yüzden burada AYRI tutulur — anlık
     görüntüye yazılsaydı yarın kırık resim olurdu (lib/actions/sheet-images). */
  const [pickerOpen, setPickerOpen] = useState(false);
  const [wb, setWb] = useState<WorkbookSnapshot>(() => initialSnapshot ?? emptyWorkbook());
  const [sel, setSel] = useState<Sel>({ r1: 0, c1: 0, r2: 0, c2: 0 });
  const [editing, setEditingState] = useState<EditState | null>(null);
  /* Düzenleme durumu ref'te DE tutulur: stopEdit yan etkiyi (yazma, geri-al
     yığını, kayıt tetikleme) setState GÜNCELLEYİCİSİNİN İÇİNDE çalıştırıyordu.
     React güncelleyiciyi iki kez oynatabilir (StrictMode geliştirmede her
     zaman oynatır) → her hücre düzenlemesi geri-al yığınına İKİ adım bırakıp
     kaydı iki kez tetikliyordu. Yan etki artık güncelleyicinin dışında. */
  const editingRef = useRef<EditState | null>(null);
  const setEditing = useCallback((next: EditState | null) => {
    editingRef.current = next;
    setEditingState(next);
  }, []);
  const [scrollTop, setScrollTop] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewH, setViewH] = useState(600);
  const [viewW, setViewW] = useState(1200);
  const [dragging, setDragging] = useState(false);
  /* Başlıktan sürükleyerek birden çok satır/sütun seçme. */
  const [hdrDrag, setHdrDrag] = useState<"row" | "col" | null>(null);
  /* SÜRÜKLEME PENCEREDE BİTER. Bırakma yalnız ızgaranın kendi `onMouseUp`'ında
     dinleniyordu: fare araç çubuğunun, sayfa sekmelerinin ya da pencerenin
     DIŞINDA bırakılınca `dragging` true kalıyor ve kullanıcı bir daha herhangi
     bir hücrenin üstünden geçtiğinde seçim düğmeye basmadan büyümeye devam
     ediyordu. Doldurma tutamağı bu sorunu zaten pencere seviyesinde çözmüştü;
     seçim sürüklemesi aynı çözümü almamıştı. */
  useEffect(() => {
    const stop = () => { setDragging(false); setHdrDrag(null); };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);
  /** Doldurma tutamacı sürükleniyorsa hedef aralık. */
  const [fillTo, setFillTo] = useState<{ r: number; c: number } | null>(null);
  /* Sürükleme durumu ref'te de tutulur: bırakma (mouseup) pencere seviyesinde
     dinleniyor — fare hücrenin dışında bırakılsa bile doldurma uygulanmalı.
     Yalnız state'e güvenmek, olay dinleyicisinin eski değeri görmesine yol
     açıyordu ve bırakınca hiçbir şey olmuyordu. */
  const fillRef = useRef<{ from: Sel; to: { r: number; c: number } } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; kind: "cell" | "row" | "col"; r: number; c: number } | null>(null);
  const [popover, setPopover] = useState<"fill" | "text" | "border" | null>(null);
  const [renaming, setRenaming] = useState<{ index: number; draft: string } | null>(null);
  /** Kısa bilgi (durum çubuğunda) — pano izni reddedilince sessiz kalmasın. */
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const undoStack = useRef<WorkbookSnapshot[]>([]);
  const redoStack = useRef<WorkbookSnapshot[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);

  /* KAYDIRMA ÇİZİM HIZINA KISILIR.
     Her `scroll` olayı doğrudan `setScrollTop` çağırıyordu; tarayıcı saniyede
     60'tan fazla olay üretebiliyor ve her biri ızgaranın TAMAMINI yeniden
     çizdiriyordu. Çizimden hızlı durum güncellemesinin karşılığı yok: bir
     sonraki kareye kadar bekleyip SON değeri yazmak aynı sonucu veriyor,
     yeniden çizim sayısını üçte bire indiriyor.
     Ayrıca pencere DEĞİŞMEDİYSE hiç yazılmaz — küçük kaydırmalarda aynı
     satırlar görünüyorsa React'i uyandırmanın anlamı yok. */
  /* ÇİFT TIK KENDİ SAYACIMIZLA.
     Sıraç (2026-09-16): "İki defa tıklayınca düzeltme kısmı olsun; istediğim
     kadar tıklıyorum, tıklıyor ama düzeltmiyor, imleç de gelmiyor."

     Eskiden `e.detail === 2` okunuyordu — tarayıcının kendi tıklama sayacı.
     O sayaç, iki tık ARASINDAKİ süre sistem eşiğini (~500ms) aşarsa sıfırlanır.
     Izgara kastığı için ilk tıkın yeniden çizimi yüzlerce milisaniye sürüyor,
     ikinci tık eşiğin dışına düşüyor ve `detail` hep 1 kalıyordu: kullanıcı
     çift tıklıyor, hiçbir şey olmuyor. Yani düzenleme ÖLMÜŞTÜ, üstelik
     sebebi görünmezdi.

     Kendi sayacımız hücreye ve zamana bakar; eşik 600ms ve yeniden çizim
     süresinden etkilenmez. Performans düzeltmesiyle birlikte bu da kalıcı bir
     güvence: ızgara bir gün yine yavaşlarsa düzenleme yine de açılır. */
  const lastClickRef = useRef<{ r: number; c: number; t: number } | null>(null);
  const DBL_MS = 600;

  const rafRef = useRef<number | null>(null);
  const pendingTopRef = useRef(0);
  const pendingLeftRef = useRef(0);
  const onScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.target as HTMLDivElement;
    pendingTopRef.current = el.scrollTop;
    pendingLeftRef.current = el.scrollLeft;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setScrollTop((prev) => (prev === pendingTopRef.current ? prev : pendingTopRef.current));
      setScrollLeft((prev) => (prev === pendingLeftRef.current ? prev : pendingLeftRef.current));
    });
  }, []);
  useEffect(() => () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); }, []);
  /* Formül çubuğu ayrı bir ref tutar: aşağıdaki odak etkisi, odak ZATEN fx'te
     iken hücre kutusuna atlamasın diye buna bakar. Yoksa fx'e yazılan her
     karakter setEditing ile etkiyi tetikliyor ve imleç hücreye kaçıyordu. */
  const formulaRef = useRef<HTMLInputElement>(null);
  const wbRef = useRef(wb);
  useEffect(() => { wbRef.current = wb; }, [wb]);

  const sheet = activeSheet(wb);
  const sheetRef = useRef(sheet);
  useEffect(() => { sheetRef.current = sheet; }, [sheet]);
  const selRef = useRef(sel);
  useEffect(() => { selRef.current = sel; }, [sel]);

  /* BUL (⌘F). Izgara sanallaştırılmış: tarayıcının kendi araması ekranda
     ÇİZİLMEYEN satırları görmez. */
  const [find, setFind] = useState<{ query: string; index: number } | null>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const openFind = useCallback(() => {
    setFind((f) => f ?? { query: "", index: 0 });
    requestAnimationFrame(() => { findRef.current?.focus(); findRef.current?.select(); });
  }, []);
  const closeFind = useCallback(() => {
    setFind(null);
    requestAnimationFrame(() => scrollRef.current?.focus({ preventScroll: true }));
  }, []);

  /* SÜZGEÇ — yalnız GÖRÜNÜM. Gizlenen satırlar kaydedilmez, tabloya yazılmaz;
     uygulandığı andaki satırları gizler (Excel gibi: sonradan yazılan değer
     kendiliğinden kaybolmaz). Satır sayısı değişince ya da başka sayfaya
     geçilince satır numaraları kayacağı için süzgeç KALKAR. */
  const [filter, setFilter] = useState<{ sheetId: string; rows: number; c: number; hidden: Set<number> } | null>(null);
  const [filterPanel, setFilterPanel] = useState<{ c: number; x: number; y: number } | null>(null);
  if (filter && (filter.sheetId !== sheet.id || filter.rows !== sheet.rows)) setFilter(null);
  const hidden = filter && filter.sheetId === sheet.id && filter.rows === sheet.rows ? filter.hidden : null;
  const hiddenRef = useRef<Set<number> | null>(null);
  useEffect(() => { hiddenRef.current = hidden; }, [hidden]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { setViewH(el.clientHeight); setViewW(el.clientWidth); });
    ro.observe(el);
    setViewH(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const onReadyRef = useRef(onReady);
  useEffect(() => { onReadyRef.current = onReady; }, [onReady]);
  useEffect(() => { onReadyRef.current({ getSnapshot: () => wbRef.current }); }, []);

  // Menü/paletleri dışarı tıklayınca kapat
  useEffect(() => {
    if (!menu && !popover && !filterPanel) return;
    const close = () => { setMenu(null); setPopover(null); setFilterPanel(null); };
    window.addEventListener("mousedown", close);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("resize", close); };
  }, [menu, popover, filterPanel]);

  /* Hesaplama render sırasında çalışıyor: burada atılan bir istisna (çok derin
     formül zinciri yığını taşırıyordu) tüm ekranı beyaza çeviriyor ve
     kaydedilmemiş iş gidiyordu. Hata sınırı yok, o yüzden kapı burada. */
  const evaluated = useMemo(() => {
    try {
      return { values: evaluateSheet(wb, sheet), failed: false };
    } catch {
      return { values: new Map<string, Scalar>(), failed: true };
    }
  }, [wb, sheet]);
  const values = evaluated.values;
  const valueAt = useCallback((r: number, c: number): Scalar => values.get(key(r, c)) ?? "", [values]);

  /* SATIR İÇERİĞE GÖRE UZAR (bkz. lib/sheets/autofit.ts). Kayıtlı yükseklik
     alt sınır; kaydırılan metin sığmıyorsa satır gerektiği kadar çizilir.
     Ölçüm yazı tipi yüklendikten sonra, yalnız tarayıcıda yapılır. */
  const measurable = useSyncExternalStore(subscribeFontsReady, fontsReady, fontsReadyOnServer);
  const fitted = useMemo(
    () => (measurable
      ? fitRowHeights(sheet, (r, c, cell) => formatValue(values.get(key(r, c)) ?? "", cell.s))
      : new Map<number, number>()),
    [measurable, sheet, values],
  );
  const rowH = useCallback(
    (r: number) => (hidden?.has(r) ? 0 : Math.max(rowHeight(sheet, r), fitted.get(r) ?? 0)),
    [sheet, fitted, hidden],
  );
  const rowHRef = useRef(rowH);
  useEffect(() => { rowHRef.current = rowH; }, [rowH]);

  // ── Değişiklik kaydı ──────────────────────────────────────────────────────
  const commitWb = useCallback((next: WorkbookSnapshot) => {
    if (readOnly) return;
    undoStack.current.push(wbRef.current);
    if (undoStack.current.length > 100) undoStack.current.shift();
    redoStack.current = [];
    setWb(next);
    onDirty?.();
  }, [readOnly, onDirty]);

  const commit = useCallback((nextSheet: Sheet) => {
    commitWb(withSheet(wbRef.current, wbRef.current.active, nextSheet));
  }, [commitWb]);

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(wbRef.current);
    setWb(prev);
    onDirty?.();
  }, [onDirty]);

  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(wbRef.current);
    setWb(next);
    onDirty?.();
  }, [onDirty]);

  // ── Hücre yazma ───────────────────────────────────────────────────────────
  const writeCell = useCallback((g: Sheet, r: number, c: number, raw: string): Sheet => {
    const prev = getCell(g, r, c);
    const isFormula = raw.trim().startsWith("=");
    const cell: Cell = {
      ...(prev?.s ? { s: prev.s } : {}),
      ...(isFormula ? { f: raw } : raw !== "" ? { v: raw } : {}),
    };
    return setCell(g, r, c, cell);
  }, []);

  const applyEdit = useCallback((r: number, c: number, raw: string) => {
    commit(writeCell(sheetRef.current, r, c, raw));
  }, [commit, writeCell]);

  // ── Seçim ve gezinme ──────────────────────────────────────────────────────
  const active = { r: sel.r1, c: sel.c1 };

  /* IZGARA ÖLÇÜLERİ REF'TE. `moveTo` gerçek satır/sütun konumlarını okumak
     zorunda ama `rowTops`/`colLefts` bu satırın ALTINDA hesaplanıyor (çizim
     penceresiyle birlikte). Ref, kaydırma matematiğini son çizimin
     ölçülerine bağlar ve `moveTo`'yu her tuş vuruşunda yeniden kurmaktan
     kurtarır. */
  const metrics = useRef<{
    rowTops: { tops: number[]; total: number };
    colLefts: { lefts: number[]; total: number };
    frozenCount: number;
    frozenH: number;
  }>({ rowTops: { tops: [], total: 0 }, colLefts: { lefts: [], total: 0 }, frozenCount: 0, frozenH: 0 });

  /** Hücreyi görünür alana kaydırır (seçime dokunmaz). */
  const reveal = useCallback((rr: number, cc: number) => {
    const g = sheetRef.current;
    const el = scrollRef.current;
    if (!el) return;

    /* GERÇEK SATIR KONUMU, SABİT YÜKSEKLİK DEĞİL.
       Sıraç (2026-09-17): "Tıklıyorum aşağı yukarı gidip gelmiyor, yani çok
       esnek ve hızlı çalışmıyor."
       Kaydırma `rr * ROW_H` ile hesaplanıyordu — her satır 30 piksel
       varsayımı. Web metinlerinin (Size & Fit, Details & Care) olduğu
       tabloda satırlar 300 pikseli aşıyor: 10. satırın gerçek yeri 2000
       piksele düşerken hesap 300 diyordu. Sonuç: ok tuşu seçimi
       değiştiriyor ama görünüm ya hiç kaymıyor ya da yanlış yere gidiyor;
       kullanıcı hiçbir şey olmadığını görüyordu. Doğru konum, ızgaranın
       kendi çiziminde kullandığı `rowTops` tablosunda duruyor. */
    const top = metrics.current.rowTops.tops[rr] ?? rr * ROW_H;
    const h = rowHRef.current(rr);
    /* Dondurulmuş satırların ALTINDA kalan hücre de "görünmüyor" sayılır. */
    const pinned = rr < metrics.current.frozenCount ? 0 : metrics.current.frozenH;
    if (rr < metrics.current.frozenCount) { /* her zaman ekranda */ }
    else if (top < el.scrollTop + pinned) el.scrollTop = top - pinned;
    else if (top + h > el.scrollTop + el.clientHeight - HEAD_H) {
      el.scrollTop = top + h - el.clientHeight + HEAD_H;
    }

    /* YATAY KAYDIRMA HİÇ YOKTU: sağ/sol oka basınca seçim yürüyor ama sütun
       görünüme girmiyordu. Geniş tabloda (K, L sütunları) imleç ekranın
       dışında kalıyor, kullanıcı nerede olduğunu göremiyordu. */
    const left = metrics.current.colLefts.lefts[cc] ?? 0;
    const w = colWidth(g, cc);
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (left + w > el.scrollLeft + el.clientWidth - GUTTER_W) {
      el.scrollLeft = left + w - el.clientWidth + GUTTER_W;
    }
  }, []);

  const moveTo = useCallback((r: number, c: number, extend = false) => {
    const g = sheetRef.current;
    let rr = Math.max(0, Math.min(g.rows - 1, r));
    const cc = Math.max(0, Math.min(g.cols - 1, c));
    /* Süzgeçte gizli satıra inilmez: aynı yönde ilk görünen satıra geçilir. */
    const hid = hiddenRef.current;
    if (hid?.has(rr)) {
      const from = extend ? selRef.current.r2 : selRef.current.r1;
      const dir = rr >= from ? 1 : -1;
      let t = rr;
      while (t >= 0 && t < g.rows && hid.has(t)) t += dir;
      if (t < 0 || t >= g.rows) { t = rr; while (t >= 0 && t < g.rows && hid.has(t)) t -= dir; }
      if (t >= 0 && t < g.rows) rr = t;
    }
    setSel((s) => (extend ? { ...s, r2: rr, c2: cc } : { r1: rr, c1: cc, r2: rr, c2: cc }));
    reveal(rr, cc);
  }, [reveal]);

  const startEdit = useCallback((r0: number, c0: number, initial?: string) => {
    if (readOnly) return;
    /* BİRLEŞİK HÜCRENİN GİZLİ PARÇASI düzenlenemez: o hücre çizilmiyor, kutu
       hiç açılmıyor ve `editing` takılı kalıp klavyeyi kilitliyordu
       (17.11.2026 denetimi). Düzenleme her zaman ÇAPA hücrede açılır. */
    const mg = mergeAt(sheetRef.current, r0, c0);
    const r = mg ? mg.rect.r1 : r0;
    const c = mg ? mg.rect.c1 : c0;
    const cell = getCell(sheetRef.current, r, c);
    /* Fareyle uzağa kaydırıp yazmaya başlayınca hücre çizim penceresinin
       dışında olabilir — önce görünüme getir, yoksa kutu yine açılmaz. */
    reveal(r, c);
    setEditing({ r, c, draft: initial !== undefined ? initial : (cell?.f ?? cell?.v ?? ""), quick: initial !== undefined });
  }, [readOnly, setEditing, reveal]);

  /* Kutu AÇILDIĞINDA odaklanır ve imleç SONA gider; sonraki tuşlarda imlece
     dokunulmaz (metnin ortasında düzeltme yapılabilsin). */
  const editKey = editing ? `${editing.r}:${editing.c}` : null;
  useEffect(() => {
    if (!editKey) return;
    if (document.activeElement === formulaRef.current) return;
    const el = editRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editKey]);

  /* Kutunun boyu metne göre — çok satırlı hücre tek satıra sıkışmasın. */
  const editDraft = editing?.draft;
  useLayoutEffect(() => {
    const el = editRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 4}px`;
  }, [editDraft, editKey]);

  /**
   * Düzenlemeyi kapatır. `refocus`: KLAVYEYLE kapandıysa (Enter, Tab, Esc, ok)
   * odak ızgaraya döner — yoksa odak <body>'ye düşüyor ve sonraki her tuş
   * boşa gidiyordu ("Excel rahatlığında çalışamıyoruz"un asıl nedeni:
   * her hücreden sonra fareyle tıklamak gerekiyordu). Fareyle başka yere
   * tıklanarak kapandıysa odak tıklanan yerde kalır.
   */
  const stopEdit = useCallback((save: boolean, move?: "down" | "right" | "up" | "left", refocus = false) => {
    const e = editingRef.current;
    if (!e) return;
    setEditing(null);
    if (refocus) scrollRef.current?.focus({ preventScroll: true });
    /* DEĞİŞMEDİYSE yazma. fx çubuğuna tıklayıp başka yere geçmek de burayı
       çağırıyor; her seferinde geri-al yığınına boş bir adım eklemesin ve
       belgeyi kirli işaretleyip gereksiz kayıt tetiklemesin. */
    const cur = getCell(sheetRef.current, e.r, e.c);
    if (save && e.draft !== (cur?.f ?? cur?.v ?? "")) applyEdit(e.r, e.c, e.draft);
    /* Birleşik hücreden çıkarken birleşmenin SONUNDAN devam edilir. */
    const mg = mergeAt(sheetRef.current, e.r, e.c);
    if (move === "down") moveTo((mg ? mg.rect.r2 : e.r) + 1, e.c);
    if (move === "right") moveTo(e.r, (mg ? mg.rect.c2 : e.c) + 1);
    if (move === "up") moveTo(e.r - 1, e.c);
    if (move === "left") moveTo(e.r, e.c - 1);
  }, [applyEdit, moveTo, setEditing]);

  /* Seçim DEĞİL, dolu hücreler taranır: ⌘A 5.000×100 = 500.000 hücre seçer ve
     her setCell haritanın tamamını kopyaladığı için silme O(n²) oluyordu —
     sekme dakikalarca donuyordu. Boş hücrede silinecek bir şey zaten yok. */
  const clearRange = useCallback((n: Sel, alsoStyle = false) => {
    const g0 = sheetRef.current;
    commit(withCells(g0, (put) => {
      for (const k of Object.keys(g0.cells)) {
        const sep = k.indexOf(":");
        const r = Number(k.slice(0, sep));
        const c = Number(k.slice(sep + 1));
        if (r < n.r1 || r > n.r2 || c < n.c1 || c > n.c2) continue;
        if (hiddenRef.current?.has(r)) continue;   // süzgeçte görünmeyen satır silinmez
        const prev = g0.cells[k];
        put(r, c, !alsoStyle && prev?.s ? { s: prev.s } : undefined);
      }
    }));
  }, [commit]);

  // ── Biçim ─────────────────────────────────────────────────────────────────

  /* Seçili hücreye Drive'dan seçilen görseli koyar. Metni SİLMEZ: kullanıcı
     hem ürün adını hem fotoğrafını aynı hücrede tutmak isteyebilir; görsel
     varsa çizimde o öne geçer. */
  /* Elle eklenen görselin VARSAYILAN boyu. Tek hücre 128×30 piksel; oraya
     sıkışan fotoğraf "küçücük" görünüyordu (Sıraç, 2026-09-06). Excel'den
     gelen görseller kendi yayılmasını taşıyor, elle eklenende öyle bir bilgi
     yok — bu yüzden görülebilir bir başlangıç veriyoruz. Kullanıcı sağ tık
     menüsünden büyütüp küçültebilir. */
  const DEFAULT_IMG_CS = 3;
  const DEFAULT_IMG_RS = 4;

  /* SATIR ZATEN YÜKSEKSE GÖRSEL HÜCRENİN İÇİNE OTURUR. Fotoğraf sütunu olan
     tabloda (Excel'den gelen sipariş formu: satırlar ~170 px) 3×4 hücreye
     yayılan görsel yandaki ve alttaki hücreleri örtüyordu. */
  const IN_CELL_MIN_H = 80;
  /** Birden çok fotoğraf eklenince satırların alacağı en az yükseklik. */
  const PHOTO_ROW_H = 120;

  /**
   * Görsel(ler)i koyar. Tek görsel `at` hücresine (yoksa seçili hücreye);
   * birden çok görsel aynı sütunda AŞAĞI DOĞRU, her satıra bir tane, hücrenin
   * içinde — kısa satırlar fotoğraf görünecek kadar yükseltilir.
   */
  const putImages = useCallback((images: { id: string; name: string }[], at?: { r: number; c: number }) => {
    if (readOnly || !images.length) return;
    const g0 = sheetRef.current;
    const r0 = at?.r ?? active.r, c0 = at?.c ?? active.c;
    if (images.length === 1) {
      const inCell = rowHRef.current(r0) >= IN_CELL_MIN_H;
      const prev = getCell(g0, r0, c0);
      commit(setCell(g0, r0, c0, {
        ...(prev ?? {}),
        img: { id: images[0].id, name: images[0].name, cs: inCell ? 1 : DEFAULT_IMG_CS, rs: inCell ? 1 : DEFAULT_IMG_RS },
      }));
      return;
    }
    /* Süzgeç açıkken yalnız GÖRÜNEN satırlara dizilir. */
    const hid = hiddenRef.current;
    const targets: number[] = [];
    for (let r = r0; targets.length < images.length && r < MAX_ROWS; r++) if (!hid?.has(r)) targets.push(r);
    const rows = hid ? g0.rows : Math.min(MAX_ROWS, Math.max(g0.rows, r0 + images.length));
    const rowH = { ...(g0.rowH ?? {}) };
    targets.forEach((r) => { if (r < rows && (rowH[r] ?? ROW_H) < PHOTO_ROW_H) rowH[r] = PHOTO_ROW_H; });
    commit(withCells({ ...g0, rows, rowH }, (put) => {
      images.forEach((im, i) => {
        const r = targets[i];
        if (r === undefined || r >= rows) return;
        put(r, c0, { ...(getCell(g0, r, c0) ?? {}), img: { id: im.id, name: im.name, cs: 1, rs: 1 } });
      });
    }));
  }, [readOnly, active.r, active.c, commit]);
  const putImage = useCallback((image: { id: string; name: string }) => putImages([image]), [putImages]);

  /* BİLGİSAYARDAN GÖRSEL — sürükle-bırak ve yapıştır (seçicideki "Bilgisayardan
     yükle" aynı yükleyiciyi kullanır). Sırayla yüklenir; olmayan dosyanın
     nedeni alt şeritte yazar, olanlar yine yerleşir. */
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const uploadImages = useCallback(async (files: File[], at?: { r: number; c: number }) => {
    if (readOnly || !files.length) return;
    setUploading({ done: 0, total: files.length });
    const ok: { id: string; name: string }[] = [];
    let firstError: string | null = null;
    for (const [i, file] of files.entries()) {
      const res = await uploadSheetImage(file);
      if ("error" in res) firstError ??= res.error;
      else ok.push(res);
      setUploading({ done: i + 1, total: files.length });
    }
    setUploading(null);
    putImages(ok, at);
    if (firstError) setNotice(firstError);
  }, [readOnly, putImages]);

  /** Seçili hücredeki görseli büyütür/küçültür (en az 1 hücre). */
  const resizeImage = useCallback((delta: number) => {
    if (readOnly) return;
    const g0 = sheetRef.current;
    const prev = getCell(g0, active.r, active.c);
    if (!prev?.img) return;
    const cs = Math.max(1, Math.min(20, (prev.img.cs ?? 1) + delta));
    const rs = Math.max(1, Math.min(40, (prev.img.rs ?? 1) + delta));
    commit(setCell(g0, active.r, active.c, { ...prev, img: { ...prev.img, cs, rs } }));
  }, [readOnly, active.r, active.c, commit]);

  /** Seçimdeki görselleri kaldırır (metin ve biçim kalır). */
  const clearImages = useCallback(() => {
    if (readOnly) return;
    const n = norm(sel);
    const g0 = sheetRef.current;
    commit(withCells(g0, (put) => {
      for (let r = n.r1; r <= n.r2; r++) {
        if (hiddenRef.current?.has(r)) continue;
        for (let c = n.c1; c <= n.c2; c++) {
          const prev = getCell(g0, r, c);
          if (!prev?.img) continue;
          const next = { ...prev };
          delete next.img;
          put(r, c, next);
        }
      }
    }));
  }, [readOnly, sel, commit]);

  const applyStyle = useCallback((patch: Partial<CellStyle>) => {
    if (readOnly) return;
    const n = norm(sel);
    const g0 = sheetRef.current;
    const styled = (prev: Cell | undefined): Cell => {
      const s: CellStyle = { ...(prev?.s ?? {}), ...patch };
      for (const k of Object.keys(s) as (keyof CellStyle)[]) {
        if (s[k] === undefined || s[k] === false || s[k] === "") delete s[k];
      }
      return { ...(prev ?? {}), s };
    };
    const area = (n.r2 - n.r1 + 1) * (n.c2 - n.c1 + 1);
    commit(withCells(g0, (put) => {
      if (area > WIDE_SELECTION) {
        /* ⌘A + ⌘B seçilen 500.000 hücrenin HEPSİNE stil nesnesi yazıyordu:
           seyrek harita yarım milyon kayda şişiyor, kaydedilen JSON onlarca
           MB oluyordu. Excel de görünmeyen boş hücreye biçim taşımaz. */
        for (const k of Object.keys(g0.cells)) {
          const sep = k.indexOf(":");
          const r = Number(k.slice(0, sep));
          const c = Number(k.slice(sep + 1));
          if (r < n.r1 || r > n.r2 || c < n.c1 || c > n.c2) continue;
          if (hiddenRef.current?.has(r)) continue;
          put(r, c, styled(g0.cells[k]));
        }
        return;
      }
      for (let r = n.r1; r <= n.r2; r++) {
        if (hiddenRef.current?.has(r)) continue;
        for (let c = n.c1; c <= n.c2; c++) put(r, c, styled(getCell(g0, r, c)));
      }
    }));
    setPopover(null);
  }, [readOnly, sel, commit]);

  const activeStyle = getCell(sheet, active.r, active.c)?.s ?? {};

  /** Ondalık basamağı artır/azalt — biçim "Genel" ise "Sayı"ya geçer. */
  const stepDecimals = (delta: number) => {
    const cur = activeStyle.d ?? (activeStyle.n === "money" ? 2 : 0);
    const next = Math.max(0, Math.min(8, cur + delta));
    applyStyle({ n: activeStyle.n && activeStyle.n !== "auto" ? activeStyle.n : "number", d: next });
  };

  // ── Klavye ────────────────────────────────────────────────────────────────
  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (editing) return;
    const meta = e.metaKey || e.ctrlKey;

    if (meta && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (meta && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (meta && e.key.toLowerCase() === "a") { e.preventDefault(); setSel({ r1: 0, c1: 0, r2: sheet.rows - 1, c2: sheet.cols - 1 }); return; }
    if (meta && e.key.toLowerCase() === "f") { e.preventDefault(); openFind(); return; }
    /* BİÇİM O ANKİ HÜCREDEN OKUNUR, kapanıştan değil. `activeStyle` render
       sırasında türetiliyor ama bu geri çağırımın bağımlılıklarında YOK
       (yukarıdaki eslint-disable); biçim değiştikten sonra kapanış eski
       değeri görüyor ve ⌘B ikinci kez basıldığında yine `true` hesaplıyordu —
       kalın bir daha KAPANMIYORDU. Araç çubuğundaki aynı düğme çalışıyordu:
       aynı iş, iki ayrı sonuç. `sheetRef` her zaman günceldir. */
    if (meta && "biu".includes(e.key.toLowerCase())) {
      e.preventDefault();
      const cur = getCell(sheetRef.current, active.r, active.c)?.s ?? {};
      const k = e.key.toLowerCase() as "b" | "i" | "u";
      applyStyle({ [k]: !cur[k] });
      return;
    }

    /* Shift+ok seçimi UCUNDAN büyütür.
       Hareket her zaman `active`ten (seçimin çıpası) hesaplanıyordu; bu yüzden
       Shift+Aşağı'ya ikinci kez basmak seçimi büyütmüyor, hep bir satır
       aşağıda kalıyordu. Excel'de çıpa sabit kalır, hareket eden UÇTUR. */
    const er = e.shiftKey ? sel.r2 : active.r;
    const ec = e.shiftKey ? sel.c2 : active.c;

    /* ⌘/Ctrl + ok = blok atlaması (Excel'deki gibi). Duyurulmuştu ama kodda
       yoktu: ok tuşları `meta` durumuna hiç bakmıyor, Ctrl+Aşağı tek satır
       iniyordu. Kural: bir sonraki hücre DOLUYSA bloğun son dolu hücresine,
       BOŞSA boşluğu atlayıp ilk dolu hücreye; hiç yoksa sayfanın ucuna. */
    if (meta && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const g = sheetRef.current;
      const dr = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      const dc = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      const filled = (r: number, c: number) => {
        const cell = getCell(g, r, c);
        return !!cell && ((cell.f ?? "") !== "" || (cell.v ?? "") !== "");
      };
      const inGrid = (r: number, c: number) => r >= 0 && r < g.rows && c >= 0 && c < g.cols;
      let tr = er;
      let tc = ec;
      if (inGrid(er + dr, ec + dc) && filled(er + dr, ec + dc)) {
        while (inGrid(tr + dr, tc + dc) && filled(tr + dr, tc + dc)) { tr += dr; tc += dc; }
      } else {
        let rr = er + dr;
        let cc = ec + dc;
        let found = false;
        while (inGrid(rr, cc)) {
          if (filled(rr, cc)) { found = true; break; }
          rr += dr; cc += dc;
        }
        if (found) { tr = rr; tc = cc; }
        else {
          tr = dr > 0 ? g.rows - 1 : dr < 0 ? 0 : tr;
          tc = dc > 0 ? g.cols - 1 : dc < 0 ? 0 : tc;
        }
      }
      moveTo(tr, tc, e.shiftKey);
      return;
    }

    switch (e.key) {
      case "ArrowUp":    e.preventDefault(); moveTo(er - 1, ec, e.shiftKey); return;
      case "ArrowDown":  e.preventDefault(); moveTo(er + 1, ec, e.shiftKey); return;
      case "ArrowLeft":  e.preventDefault(); moveTo(er, ec - 1, e.shiftKey); return;
      case "ArrowRight": e.preventDefault(); moveTo(er, ec + 1, e.shiftKey); return;
      case "Tab":        e.preventDefault(); moveTo(active.r, active.c + (e.shiftKey ? -1 : 1)); return;
      case "Enter":      e.preventDefault(); if (readOnly) moveTo(active.r + 1, active.c); else startEdit(active.r, active.c); return;
      case "F2":         e.preventDefault(); startEdit(active.r, active.c); return;
      case "Home":       e.preventDefault(); moveTo(er, 0, e.shiftKey); return;
      case "End":        e.preventDefault(); moveTo(er, sheet.cols - 1, e.shiftKey); return;
      case "PageDown":   e.preventDefault(); moveTo(er + 20, ec, e.shiftKey); return;
      case "PageUp":     e.preventDefault(); moveTo(er - 20, ec, e.shiftKey); return;
      case "Delete":
      case "Backspace":  if (readOnly) return; e.preventDefault(); clearRange(norm(sel)); return;
      case "Escape":     setSel({ r1: active.r, c1: active.c, r2: active.r, c2: active.c }); return;
    }

    if (!meta && !e.altKey && e.key.length === 1) { e.preventDefault(); startEdit(active.r, active.c, e.key); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, active.r, active.c, sel, sheet.rows, sheet.cols, moveTo, startEdit, clearRange, undo, redo, readOnly, openFind]);

  // ── Kopyala / kes / yapıştır ──────────────────────────────────────────────
  /* PANELDEN KOPYALANAN SON SEÇİM — nereden kopyalandığı. Aynı metin panele
     geri yapıştırılırsa formüller Excel'deki gibi KAYAR (=A1*B1 iki satır
     aşağı → =A3*B3); dışarıdan gelen metinde (Excel, e-posta) kaydırma yok. */
  const clipRef = useRef<{ text: string; r1: number; c1: number } | null>(null);
  const selectionTsv = useCallback((): string => {
    const n = norm(sel);
    const lines: string[] = [];
    /* Satır sonu / sekme / baştaki tırnak içeren hücre Excel kuralıyla
       tırnağa alınır — yoksa çok satırlı hücre yapıştırılınca satırlara dağılır. */
    const quote = (t: string) => (/[\t\n]/.test(t) || t.startsWith('"') ? `"${t.replace(/"/g, '""')}"` : t);
    for (let r = n.r1; r <= n.r2; r++) {
      if (hiddenRef.current?.has(r)) continue;   // süzgeçte yalnız görünen satırlar kopyalanır
      const row: string[] = [];
      for (let c = n.c1; c <= n.c2; c++) {
        const cell = getCell(sheet, r, c);
        row.push(quote(String(cell?.f ?? cell?.v ?? "")));
      }
      lines.push(row.join("\t"));
    }
    const text = lines.join("\n");
    clipRef.current = { text, r1: n.r1, c1: n.c1 };
    return text;
  }, [sel, sheet]);

  /**
   * Seçimi panoya yazar; başarılıysa true.
   *
   * SAHİPSİZ PROMISE YOKTUR: writeText belge odakta değilken, izin
   * verilmediğinde ya da güvensiz bağlamda REDDEDİLİR. Eskiden yakalanmıyordu;
   * "Kes" panoya yazamadığı hâlde hücreleri siliyordu — pano boş, hücreler
   * boş, veri gitmiş oluyordu.
   */
  const writeClipboard = useCallback(async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(selectionTsv());
      return true;
    } catch {
      return false;
    }
  }, [selectionTsv]);

  const onCopy = useCallback((e: React.ClipboardEvent) => {
    if (editing) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", selectionTsv());
  }, [editing, selectionTsv]);

  const onCut = useCallback((e: React.ClipboardEvent) => {
    if (editing || readOnly) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", selectionTsv());
    clearRange(norm(sel), true);
  }, [editing, readOnly, selectionTsv, sel, clearRange]);

  function pasteText(text: string) {
    /* Çok satırlı hücreyi (Alt+Enter) tek hücre olarak okur — bkz. clipboard.ts. */
    const rows = parseClipboardGrid(text);
    if (rows.length === 0) return;   // Math.max(...[]) = -Infinity → bozuk seçim
    let g = sheetRef.current;
    /* SÜZGEÇ AÇIKKEN yalnız GÖRÜNEN satırlara yazılır: bitişik yazmak gizli
       satırların üstüne sessizce yazardı. Sığmayan satırlar yapıştırılmaz. */
    const hid = hiddenRef.current;
    const targets: number[] = [];
    if (hid) {
      for (let r = active.r; targets.length < rows.length && r < g.rows; r++) if (!hid.has(r)) targets.push(r);
    } else {
      for (let i = 0; i < rows.length; i++) targets.push(active.r + i);
    }
    const needRows = (targets[targets.length - 1] ?? active.r) + 1;
    const needCols = active.c + Math.max(...rows.map((r) => r.length));
    if (needRows > g.rows) g = { ...g, rows: Math.min(MAX_ROWS, needRows) };
    if (needCols > g.cols) g = { ...g, cols: Math.min(MAX_COLS, needCols) };
    /* Panelin kendi kopyasıysa formüller hedefe göre kayar. */
    const norml = (t: string) => t.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    const own = clipRef.current && norml(clipRef.current.text) === norml(text) ? clipRef.current : null;
    // Tek harita kopyası: hücre başına writeCell çağırmak 5.000 hücrelik bir
    // yapıştırmayı O(n²) yapıyordu.
    const base = g;
    g = withCells(base, (put) => {
      rows.forEach((line, dr0) => {
        const r = targets[dr0];
        if (r === undefined) return;
        line.forEach((cellText, dc0) => {
          const c = active.c + dc0;
          if (r >= base.rows || c >= base.cols) return;   // ızgara sınırını aşma
          const prev = getCell(base, r, c);
          const isFormula = cellText.trim().startsWith("=");
          /* Çok satırlı metin "metni kaydır" ile gelir; yoksa tek satıra
             sıkışıp yalnız ilk satırı görünürdü. */
          const style = cellText.includes("\n") ? { ...(prev?.s ?? {}), w: true } : prev?.s;
          put(r, c, {
            ...(style ? { s: style } : {}),
            ...(isFormula
              ? { f: own ? shiftFormula(cellText, r - (own.r1 + dr0), c - (own.c1 + dc0)) : cellText }
              : cellText !== "" ? { v: cellText } : {}),
          });
        });
      });
    });
    commit(g);
    if (targets.length < rows.length) setNotice(`Süzgeç açık: ${rows.length} satırın ${targets.length} tanesi yapıştırıldı`);
    setSel({
      r1: active.r, c1: active.c,
      r2: Math.min(g.rows - 1, needRows - 1),
      c2: Math.min(g.cols - 1, needCols - 1),
    });
  }

  function onPaste(e: React.ClipboardEvent) {
    if (editing || readOnly) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) {
      /* Metin yoksa panodaki GÖRSEL yapıştırılır (ekran görüntüsü, kopyalanan
         fotoğraf). Metin varsa o önceliklidir: Excel hücre kopyalarken panoya
         metnin yanında hücrelerin RESMİNİ de koyar. */
      const files = [...e.clipboardData.files].filter(isImageFile);
      if (!files.length) return;
      e.preventDefault();
      void uploadImages(files);
      return;
    }
    e.preventDefault();
    pasteText(text);
  }

  /** Seçimi birleştir / birleşmeyi çöz. */
  const toggleMerge = () => {
    if (readOnly) return;
    if (hiddenRef.current) { setNotice(FILTER_BLOCKS); return; }
    const n = norm(sel);
    const g = sheetRef.current;
    const existing = mergeAt(g, n.r1, n.c1);
    if (existing) {
      commit({ ...g, merges: (g.merges ?? []).filter((m) => m !== mergeKey(existing.rect)) });
      return;
    }
    if (n.r1 === n.r2 && n.c1 === n.c2) return;   // tek hücre birleşmez
    // Kapsanan eski birleşmeleri temizle, sonra ekle
    const kept = mergesOf(g).filter(
      (m) => m.r2 < n.r1 || m.r1 > n.r2 || m.c2 < n.c1 || m.c1 > n.c2,
    ).map(mergeKey);
    commit({ ...g, merges: [...kept, mergeKey(n)] });
  };

  const autoSum = useCallback(() => {
    if (readOnly) return;
    const n = norm(sel);
    const target = { r: n.r2 + 1, c: n.c1 };
    if (target.r >= sheetRef.current.rows) return;
    const range = `${toA1(n.r1, n.c1)}:${toA1(n.r2, n.c1)}`;
    commit(writeCell(sheetRef.current, target.r, target.c, `=TOPLA(${range})`));
    moveTo(target.r, target.c);
  }, [readOnly, sel, commit, writeCell, moveTo]);

  // ── Doldurma tutamağı ─────────────────────────────────────────────────────
  /**
   * Seçimi hedefe kadar doldurur. Formüller GÖRECELİ referanslarıyla kayar
   * (=A1*B1 bir aşağı → =A2*B2); sayı dizisi ise seri devam eder (1,2 → 3,4).
   */
  const doFill = useCallback((from: Sel, to: { r: number; c: number }) => {
    if (readOnly) return;
    if (hiddenRef.current) { setNotice(FILTER_BLOCKS); return; }
    const n = norm(from);
    const g0 = sheetRef.current;
    const down = to.r > n.r2;
    const right = to.c > n.c2;
    if (!down && !right) return;

    let g = g0;
    const srcH = n.r2 - n.r1 + 1;
    const srcW = n.c2 - n.c1 + 1;

    // Sayı serisi adımı: kaynak tek sütun/satır ve hepsi sayıysa
    const stepOf = (vals: (number | null)[]): number | null => {
      if (vals.length < 2 || vals.some((v) => v === null)) return null;
      const d = (vals[1] as number) - (vals[0] as number);
      for (let i = 2; i < vals.length; i++) {
        if ((vals[i] as number) - (vals[i - 1] as number) !== d) return null;
      }
      return d;
    };

    /* ÖNCE SAĞA, SONRA AŞAĞI — sırası ÖNEMLİ.
       Eskiden iki döngü birbirinden bağımsızdı: "aşağı" yalnız kaynak
       sütunları, "sağa" yalnız kaynak satırları dolduruyordu. Tutamak hem
       aşağı hem sağa çekilince SAĞ ALT DÖRTGEN hiçbirine girmiyor, boş
       kalıyordu — üstelik ekran o alanı doldurulmuş gibi vurguluyor ve
       sonunda seçiyordu. Kullanıcı "doldu" görüp delikli veri alıyordu.
       Sağa uzatma önce yapılınca kaynak satırlar `to.c`ye kadar uzar;
       ardından aşağı döngüsü o GENİŞLEMİŞ aralığı temel alır ve köşe de
       kendiliğinden dolar. */
    if (right) {
      for (let r = n.r1; r <= n.r2; r++) {
        const row = [];
        for (let c = n.c1; c <= n.c2; c++) row.push(parseNumber(getCell(g0, r, c)?.v ?? ""));
        const step = stepOf(row);
        for (let c = n.c2 + 1; c <= to.c; c++) {
          const srcC = n.c1 + ((c - n.c1) % srcW);
          const src = getCell(g0, r, srcC);
          if (step !== null) {
            const base = row[row.length - 1] as number;
            g = writeCell(g, r, c, String(base + step * (c - n.c2)));
          } else if (src?.f) {
            g = setCell(g, r, c, { ...src, f: shiftFormula(src.f, 0, c - srcC) });
          } else {
            g = setCell(g, r, c, src ? { ...src } : undefined);
          }
        }
      }
    }
    if (down) {
      const lastCol = right ? to.c : n.c2;
      for (let c = n.c1; c <= lastCol; c++) {
        const col = [];
        for (let r = n.r1; r <= n.r2; r++) col.push(parseNumber(getCell(g, r, c)?.v ?? ""));
        const step = stepOf(col);
        for (let r = n.r2 + 1; r <= to.r; r++) {
          const srcR = n.r1 + ((r - n.r1) % srcH);
          const src = getCell(g, srcR, c);
          if (step !== null) {
            const base = col[col.length - 1] as number;
            g = writeCell(g, r, c, String(base + step * (r - n.r2)));
          } else if (src?.f) {
            g = setCell(g, r, c, { ...src, f: shiftFormula(src.f, r - srcR, 0) });
          } else {
            g = setCell(g, r, c, src ? { ...src } : undefined);
          }
        }
      }
    }
    commit(g);
    setSel({ r1: n.r1, c1: n.c1, r2: Math.max(n.r2, to.r), c2: Math.max(n.c2, to.c) });
  }, [readOnly, commit, writeCell]);

  /* Doldurma sürüklemesi pencere seviyesinde dinlenir — fare ızgaranın dışına
     çıksa bile bırakma yakalansın. POINTER olayları kullanılır: yalnız fare
     olaylarıyla tutamak TELEFONDA hiç çalışmıyordu (parmak sürüklemesi mouse
     değil kaydırma üretir). Parmakta hedef hücre `elementFromPoint` ile
     bulunur; dokunmada pointermove olayları tutamağa yakalandığı için
     hücrelerin onMouseEnter'ı hiç tetiklenmez. */
  useEffect(() => {
    function onMove(e: PointerEvent) {
      if (!fillRef.current) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const cellEl = el?.closest?.("[data-cell-r]") as HTMLElement | null;
      if (!cellEl) return;
      const r = Number(cellEl.dataset.cellR);
      const c = Number(cellEl.dataset.cellC);
      if (!Number.isFinite(r) || !Number.isFinite(c)) return;
      fillRef.current = { ...fillRef.current, to: { r, c } };
      setFillTo({ r, c });
    }
    function onUp() {
      const st = fillRef.current;
      fillRef.current = null;
      if (!st) return;
      setFillTo(null);
      const n = norm(st.from);
      const to = { r: Math.max(st.to.r, n.r2), c: Math.max(st.to.c, n.c2) };
      if (to.r > n.r2 || to.c > n.c2) doFill(st.from, to);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [doFill]);

  // ── Satır / sütun ─────────────────────────────────────────────────────────
  /* SEÇİLİ BÜTÜN satırlar/sütunlar birlikte eklenir, silinir (Excel gibi).
     Eskiden kaç satır seçilirse seçilsin yalnız İLKİ siliniyordu. Süzgeç
     açıkken gizli satırlar SAYILMAZ ve silinmez. */
  const selRows = (n: Sel) => {
    const out: number[] = [];
    for (let r = n.r1; r <= n.r2; r++) if (!hidden?.has(r)) out.push(r);
    return out;
  };
  const doInsertRows = (at: number, count: number) => commit(insertRows(sheetRef.current, at, count));
  const doDeleteRows = (n: Sel) => {
    const rows = selRows(n);
    if (!rows.length) return;
    let g = sheetRef.current;
    /* Alttan yukarı, bitişik öbekler hâlinde: üstteki indeksler kaymaz. */
    for (let i = rows.length - 1; i >= 0; ) {
      let j = i;
      while (j > 0 && rows[j - 1] === rows[j] - 1) j--;
      g = deleteRows(g, rows[j], i - j + 1);
      i = j - 1;
    }
    commit(g);
    const r = Math.min(n.r1, g.rows - 1);
    setSel({ r1: r, c1: n.c1, r2: r, c2: n.c1 });
  };
  const doInsertCols = (at: number, count: number) => { setFilter(null); commit(insertCols(sheetRef.current, at, count)); };
  const doDeleteCols = (n: Sel) => {
    setFilter(null);
    const g = deleteCols(sheetRef.current, n.c1, n.c2 - n.c1 + 1);
    commit(g);
    const c = Math.min(n.c1, g.cols - 1);
    setSel({ r1: n.r1, c1: c, r2: n.r1, c2: c });
  };

  // ── Sıralama · süzgeç · bul ───────────────────────────────────────────────
  /** Başlık sayılan üst satırlar: dondurulmuşsa onlar; değilse ilk satırın
   *  dolu hücrelerinin HEPSİ kalınsa o satır (içe aktarılan tablolarda başlık
   *  böyle gelir); o da değilse Excel'in yaptığı tahmin — ilk satır tamamen
   *  METİN ve altındaki satırlarda en az bir sütun SAYI ise başlıktır ("Ürün ·
   *  Adet" düz yazılmış olsa da sıralamada verinin arasına karışmasın).
   *  Sıralama ve süzgeç bu satırlara dokunmaz. */
  const headRows = (g: Sheet): number => {
    if ((g.frozen ?? 0) > 0) return Math.min(g.frozen ?? 0, g.rows);
    const filled: number[] = [];
    for (let c = 0; c < g.cols; c++) {
      const cell = getCell(g, 0, c);
      if (cell && ((cell.v ?? "") !== "" || (cell.f ?? "") !== "")) filled.push(c);
    }
    if (!filled.length) return 0;
    if (filled.every((c) => getCell(g, 0, c)?.s?.b)) return 1;
    const isNum = (r: number, c: number) => {
      const v = getCell(g, r, c)?.v;
      return typeof v === "number" || (typeof v === "string" && v.trim() !== "" && parseNumber(v) !== null);
    };
    if (filled.some((c) => isNum(0, c) || (getCell(g, 0, c)?.f ?? "") !== "")) return 0;
    for (const c of filled) for (let r = 1; r < Math.min(g.rows, 6); r++) if (isNum(r, c)) return 1;
    return 0;
  };
  /** Sıralanacak / süzülecek satır aralığı. Birden çok satır seçiliyse o
   *  satırlar; değilse başlığın altındaki veri bloğu (ilk boş satıra kadar —
   *  boş satırla ayrılmış "Toplam" satırı karışmaz). */
  const dataRange = (g: Sheet, n: Sel): { r1: number; r2: number } | null => {
    const whole = n.r1 === 0 && n.r2 === g.rows - 1;
    if (n.r2 > n.r1 && !whole) return { r1: n.r1, r2: n.r2 };
    return dataBlock(g, headRows(g));
  };
  const multiRowMerge = (g: Sheet, r1: number, r2: number) =>
    mergesOf(g).some((m) => m.r2 >= r1 && m.r1 <= r2 && (m.r1 !== m.r2 || m.r1 < r1 || m.r2 > r2));

  const sortBy = (c: number, dir: 1 | -1) => {
    if (readOnly) return;
    const g = sheetRef.current;
    const range = dataRange(g, norm(sel));
    if (!range || range.r2 <= range.r1) return;
    if (multiRowMerge(g, range.r1, range.r2)) { setNotice("Birleştirilmiş hücre varken sıralanamaz"); return; }
    /* Sayılar önce (küçükten büyüğe), sonra metin (Türkçe sıra), boşlar HER
       İKİ yönde en sonda. "12.03.2026" gibi yazılmış tarih, tarih gibi sıralanır. */
    const keyOf = (r: number): { rank: number; n: number; t: string } => {
      const v = valueAt(r, c);
      if (v === "" || v === null || v === undefined) return { rank: 2, n: 0, t: "" };
      if (typeof v === "number") return { rank: 0, n: v, t: "" };
      if (typeof v === "boolean") return { rank: 1, n: 0, t: v ? "DOĞRU" : "YANLIŞ" };
      const d = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(v.trim());
      if (d) return { rank: 0, n: Date.UTC(Number(d[3].length === 2 ? `20${d[3]}` : d[3]), Number(d[2]) - 1, Number(d[1])) / 86400000 + 25569, t: "" };
      return { rank: 1, n: 0, t: v };
    };
    const rows = Array.from({ length: range.r2 - range.r1 + 1 }, (_, i) => range.r1 + i);
    const keys = new Map(rows.map((r) => [r, keyOf(r)]));
    const order = [...rows].sort((a, b) => {
      const ka = keys.get(a)!, kb = keys.get(b)!;
      if (ka.rank === 2 || kb.rank === 2) return ka.rank === kb.rank ? a - b : ka.rank - kb.rank;
      if (ka.rank !== kb.rank) return (ka.rank - kb.rank) * dir;
      const d = ka.rank === 0 ? ka.n - kb.n : ka.t.localeCompare(kb.t, "tr", { numeric: true, sensitivity: "base" });
      return d !== 0 ? d * dir : a - b;
    });
    if (order.every((r, i) => r === rows[i])) return;
    setFilter(null);
    commit(reorderRows(g, range.r1, range.r2, order));
  };

  /** Süzgeç penceresinin listeleyeceği değerler (sütundaki farklı görünen metinler). */
  const filterValues = (g: Sheet, c: number): { range: { r1: number; r2: number }; values: { text: string; rows: number[] }[] } | null => {
    const range = dataRange(g, { r1: 0, c1: c, r2: g.rows - 1, c2: c });
    if (!range) return null;
    const by = new Map<string, number[]>();
    for (let r = range.r1; r <= range.r2; r++) {
      const t = formatValue(valueAt(r, c), getCell(g, r, c)?.s).trim();
      by.set(t, [...(by.get(t) ?? []), r]);
    }
    const values = [...by.entries()]
      .map(([text, rows]) => ({ text, rows }))
      .sort((a, b) => (a.text === "" ? 1 : b.text === "" ? -1 : a.text.localeCompare(b.text, "tr", { numeric: true, sensitivity: "base" })));
    return { range, values };
  };
  const openFilter = (c: number, x: number, y: number) => {
    const g = sheetRef.current;
    const range = dataRange(g, { r1: 0, c1: c, r2: g.rows - 1, c2: c });
    if (!range) return;
    if (multiRowMerge(g, range.r1, range.r2)) { setNotice("Birleştirilmiş hücre varken süzülemez"); return; }
    setFilterPanel({ c, x, y });
  };
  const applyFilter = (c: number, hiddenRows: number[]) => {
    setFilterPanel(null);
    if (!hiddenRows.length) { setFilter(null); return; }
    const g = sheetRef.current;
    setFilter({ sheetId: g.id, rows: g.rows, c, hidden: new Set(hiddenRows) });
    /* Seçim gizlenen satırda kalmasın. */
    const head = headRows(g);
    let r = Math.max(head, 0);
    const hid = new Set(hiddenRows);
    while (r < g.rows - 1 && hid.has(r)) r++;
    setSel({ r1: r, c1: c, r2: r, c2: c });
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const matchesFor = (query: string): { r: number; c: number }[] => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    if (!q) return [];
    const out: { r: number; c: number }[] = [];
    for (const [k, cell] of Object.entries(sheet.cells)) {
      const sep = k.indexOf(":");
      const r = Number(k.slice(0, sep)), c = Number(k.slice(sep + 1));
      if (hidden?.has(r)) continue;
      const shown = formatValue(values.get(k) ?? "", cell.s);
      const raw = String(cell.f ?? cell.v ?? "");
      if (shown.toLocaleLowerCase("tr-TR").includes(q) || raw.toLocaleLowerCase("tr-TR").includes(q)) out.push({ r, c });
    }
    return out.sort((a, b) => a.r - b.r || a.c - b.c);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const findMatches = useMemo(() => matchesFor(find?.query ?? ""), [find?.query, sheet.cells, values, hidden]);
  const findKeys = useMemo(() => new Set(findMatches.map((m) => key(m.r, m.c))), [findMatches]);
  /** Eşleşmeye gider; `step` = ±1 (sonraki/önceki) ya da 0 (ilk eşleşme). */
  const gotoMatch = (matches: { r: number; c: number }[], index: number) => {
    if (!matches.length) return;
    const i = ((index % matches.length) + matches.length) % matches.length;
    setFind((f) => (f ? { ...f, index: i } : f));
    setSel({ r1: matches[i].r, c1: matches[i].c, r2: matches[i].r, c2: matches[i].c });
    reveal(matches[i].r, matches[i].c);
  };

  // ── Sayfa sekmeleri ───────────────────────────────────────────────────────
  const addSheet = () => {
    const w = wbRef.current;
    // Kayıtlı kitapta eski kimlikler korunuyor; çakışma olmadığını burada da
    // güvenceye al (aynı kimlik = çift React anahtarı + karışan formül önbelleği).
    const used = new Set(w.sheets.map((x) => x.id));
    let id = newSheetId();
    while (used.has(id)) id = newSheetId();
    const s: Sheet = { ...emptySheet(uniqueSheetName(w, `Sayfa${w.sheets.length + 1}`)), id };
    commitWb({ engine: "wb", sheets: [...w.sheets, s], active: w.sheets.length });
    setSel({ r1: 0, c1: 0, r2: 0, c2: 0 });
  };
  const removeSheet = async (index: number) => {
    const w = wbRef.current;
    if (w.sheets.length <= 1) return;               // son sayfa silinmez
    const name = w.sheets[index].name;
    if (!(await ask({
      title: "Sayfa silinsin mi?",
      message: `"${name}" sayfası ve içindeki tüm veriler kalıcı olarak silinir. Bu işlem geri alınamaz.`,
    }))) return;
    const sheets = w.sheets.filter((_, i) => i !== index);
    commitWb({ engine: "wb", sheets, active: Math.max(0, Math.min(sheets.length - 1, index > 0 ? index - 1 : 0)) });
    setSel({ r1: 0, c1: 0, r2: 0, c2: 0 });
  };
  const renameSheet = (index: number, name: string) => {
    const w = wbRef.current;
    const clean = uniqueSheetName(w, name.trim() || w.sheets[index].name, index);
    commitWb({ ...w, sheets: w.sheets.map((s, i) => (i === index ? { ...s, name: clean } : s)) });
  };
  const selectSheet = (index: number) => {
    if (index === wbRef.current.active) return;
    setWb((w) => ({ ...w, active: index }));
    setSel({ r1: 0, c1: 0, r2: 0, c2: 0 });
    setEditing(null);
    /* Etkin sayfa KAYDEDİLEN anlık görüntünün parçası. onDirty çağrılmazsa
       Sayfa2'ye geçip çıkan kullanıcı, tabloyu bir dahaki açışında yine
       Sayfa1'de buluyordu. (Geri-al yığınını kirletmemek için commitWb değil.) */
    if (!readOnly) onDirty?.();
  };

  // ── Sütun genişliği / satır yüksekliği sürükleme ──────────────────────────
  const resizeRef = useRef<{ kind: "col" | "row"; i: number; start: number; startSize: number } | null>(null);
  useEffect(() => {
    /* SALT OKUNUR TABLO BOYUTLANDIRILAMAZ. Diğer bütün değişiklikler
       `commitWb` üzerinden geçiyor ve orada `if (readOnly) return` var; bu
       efekt ise doğrudan `setWb` çağırıp ardından `onDirty` tetikliyordu —
       kilitli/arşivli bir tabloda sütun çekilince kitap değişiyor, kaydetme
       başlıyor ve sunucu haklı olarak reddedip ekrana hata basıyordu. */
    if (readOnly) return;
    // POINTER: boyutlandırma çubukları da telefonda çalışsın (bkz. doldurma).
    function onMove(e: PointerEvent) {
      const st = resizeRef.current;
      if (!st) return;
      if (st.kind === "col") {
        const w = Math.max(48, Math.min(600, st.startSize + (e.clientX - st.start)));
        setWb((prev) => withSheet(prev, prev.active, { ...activeSheet(prev), colW: { ...(activeSheet(prev).colW ?? {}), [st.i]: w } }));
      } else {
        const h = Math.max(22, Math.min(300, st.startSize + (e.clientY - st.start)));
        setWb((prev) => withSheet(prev, prev.active, { ...activeSheet(prev), rowH: { ...(activeSheet(prev).rowH ?? {}), [st.i]: h } }));
      }
    }
    function onUp() { if (resizeRef.current) { resizeRef.current = null; onDirty?.(); } }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [onDirty, readOnly]);

  // ── Yerleşim hesapları ────────────────────────────────────────────────────
  const rowTops = useMemo(() => {
    const tops: number[] = [];
    let y = 0;
    for (let r = 0; r < sheet.rows; r++) { tops.push(y); y += rowH(r); }
    return { tops, total: y };
  }, [sheet, rowH]);

  const firstRow = useMemo(() => {
    const target = scrollTop - OVERSCAN_PX;
    let lo = 0, hi = sheet.rows - 1, out = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rowTops.tops[mid] <= target) { out = mid; lo = mid + 1; } else hi = mid - 1;
    }
    /* PİKSEL PAYI YETMİYOR, SATIR PAYI DA ŞART.
       Sıraç (2026-09-17): "Çok esnek ve hızlı çalışmıyor, bir sıkıntı var."
       240 piksellik pay normal satırda (30px) sekiz satır eder ama web
       metinlerinin olduğu tabloda satırlar 300 pikseli buluyor — pay TEK
       satırı bile kapsamıyordu ve kaydırdıkça her karede yeni satır mount
       ediliyordu. İki satırlık taban pay, satır ne kadar uzun olursa olsun
       kaydırmanın önünde hazır içerik bırakır. */
    return Math.max(0, out - ROW_OVERSCAN);
  }, [scrollTop, rowTops, sheet.rows]);

  const lastRow = useMemo(() => {
    const limit = scrollTop + viewH + OVERSCAN_PX;
    let r = firstRow;
    while (r < sheet.rows - 1 && rowTops.tops[r] < limit) r++;
    return Math.min(sheet.rows - 1, r + ROW_OVERSCAN);
  }, [firstRow, scrollTop, viewH, rowTops, sheet.rows]);

  const visibleRows: number[] = [];
  for (let r = firstRow; r <= lastRow; r++) visibleRows.push(r);

  /* DONDURULMUŞ BAŞLIK SATIRLARI. Excel'deki "Bölmeleri Dondur" içe aktarımda
     okunuyordu (`sheet.frozen`) ama HİÇ UYGULANMIYORDU: Volkan Bey'in tablosunda
     aşağı kaydırınca "Ürün Kodları / Ürün Grubu…" başlığı kayboluyor, hangi
     sütunun ne olduğu okunmuyordu (17.11.2026 denetimi). Dondurulan satırlar
     her zaman çizilir ve sütun başlığının altına yapışır.
     Emniyet: en çok 12 satır ve görünen alanın yarısından kısa — yoksa
     dondurulan kısım ekranı kaplar, veri görünmez (o durumda dondurma yok
     sayılır). */
  const frozenCount = useMemo(() => {
    const n = Math.min(sheet.frozen ?? 0, sheet.rows, 12);
    if (n <= 0) return 0;
    const h = rowTops.tops[n] ?? rowTops.total;
    return h <= viewH * 0.5 ? n : 0;
  }, [sheet.frozen, sheet.rows, rowTops, viewH]);
  const frozenH = frozenCount ? (rowTops.tops[frozenCount] ?? rowTops.total) : 0;

  /* GÖRSEL ADRESLERİ YALNIZ GÖRÜNENLER İÇİN ÜRETİLİR.
     Sıraç (2026-09-16): "Donmanın sebebi önceden eklediğim resimlerse onları
     kaldıralım DB'den."

     Sebep resimlerin VARLIĞI değil, hepsinin birden imzalanmasıydı. Kod
     sayfadaki BÜTÜN görselleri topluyordu: AFCOM'da ~990 ürün fotoğrafı var ve
     tablo her açılışta 990 imzalı adres ürettiriyordu (tek sorgu + 990 yollu
     imza çağrısı + yüzlerce kilobaytlık cevap). Üstelik `Object.values(cells)`
     ~15.000 hücreyi HER TUŞ VURUŞUNDA tarıyordu.

     Artık yalnız GÖRÜNÜR satırlardaki görseller imzalanıyor — ekranda beş
     fotoğraf varsa beş imza. Aşağı inildikçe yenileri eklenir; harita kimlikle
     anahtarlı olduğu için önceden alınanlar durur ve tekrar istenmez.
     Resimleri silmeye gerek yok. */
  const [imageUrls, setImageUrlsState] = useState<Record<string, string>>({});
  /* Hangi kimlikler İSTENDİ. Durumu render sırasında okumak yasak (React
     derleyicisi haklı olarak reddediyor) ve zaten yetmezdi: aynı fotoğraf
     için cevap dönmeden ikinci istek gitmesin diye İSTEK anında işaretlenir,
     cevap değil. */
  const requestedRef = useRef<Set<string>>(new Set());

  const visibleImageKey = useMemo(() => {
    const ids = new Set<string>();
    for (let r = firstRow; r <= lastRow; r++) {
      for (let c = 0; c < sheet.cols; c++) {
        const id = sheet.cells[key(r, c)]?.img?.id;
        if (id) ids.add(id);
      }
    }
    return [...ids].sort().join(",");
  }, [sheet.cells, sheet.cols, firstRow, lastRow]);

  useEffect(() => {
    if (!visibleImageKey) return;
    /* Zaten adresi olanlar atlanır: kaydırırken aynı fotoğraf için ikinci kez
       imza istenmesin. */
    const need = visibleImageKey.split(",").filter((id) => !requestedRef.current.has(id));
    if (need.length === 0) return;
    need.forEach((id) => requestedRef.current.add(id));
    /* CEVAP ÇÖPE ATILMAZ (08.11.2026 — "fotoğraflar gelmiyor, bazısı geliyor
       bazısı gelmiyor"; Volkan Bey'in dosyasında hiçbiri). Eskiden burada bir
       `cancelled` bayrağı vardı: görünen satırlar istek sürerken değişince
       (açılışta ekran ölçüsü oturur, kaydırma) cevap atılıyordu — ama kimlikler
       `requestedRef`'te "istendi" diye işaretli kaldığı için bir daha hiç
       istenmiyordu. İlk ekrandaki fotoğraflar kalıcı olarak kırık kalıyordu.
       Adres kimliğe bağlıdır, görünen satıra değil: hangi anda gelirse gelsin
       birleştirmek doğrudur. */
    (async () => {
      const res = await signSheetImages(need);
      if ("error" in res) {
        /* Başarısız istekler İŞARETTEN DÜŞER: yoksa geçici bir ağ hatası o
           fotoğrafları oturum boyunca kalıcı olarak boş bırakırdı. */
        need.forEach((id) => requestedRef.current.delete(id));
        return;
      }
      setImageUrlsState((prev) => ({ ...prev, ...res.urls }));
    })();
  }, [visibleImageKey]);

  const colLefts = useMemo(() => {
    const out: number[] = [];
    let x = 0;
    for (let c = 0; c < sheet.cols; c++) { out.push(x); x += colWidth(sheet, c); }
    return { lefts: out, total: x };
  }, [sheet]);

  /* SÜTUN PENCERESİ — satırlarda olduğu gibi yatayda da yalnız görüneni çiz.
     AFCOM 38 sütun ve K/L gibi kolonlarda 500 karakterlik sarmalı metinler
     var; ekranda 8 sütun görünürken 38'ini çizmek her satırı beş kat
     pahalılaştırıyordu. Sol menü açılıp kapanırken tarayıcının bu metinleri
     yeniden yerleştirmesi de "aç kapat yaparken kasıyor"un sebebi.

     BİRLEŞMELER İÇİN GERİYE YÜRÜNÜR: pencerenin solunda başlayıp içine uzanan
     bir birleşme (ör. A1:E1 başlığı) çizilmezse ekranda delik kalırdı. */
  const [firstCol, lastCol] = useMemo(() => {
    const left = scrollLeft - OVERSCAN_PX;
    const right = scrollLeft + viewW + OVERSCAN_PX;
    let a = 0;
    while (a < sheet.cols - 1 && colLefts.lefts[a + 1] <= left) a++;
    let b = a;
    while (b < sheet.cols - 1 && colLefts.lefts[b] < right) b++;
    /* En fazla 12 sütun geriye bak: bundan geniş bir birleşme yok denecek
       kadar seyrek ve sınırsız gerileme pencereyi anlamsızca büyütür. */
    const back = Math.max(0, a - 12);
    return [back, Math.min(sheet.cols - 1, b)];
  }, [scrollLeft, viewW, colLefts, sheet.cols]);

  const visibleCols: number[] = [];
  for (let c = firstCol; c <= lastCol; c++) visibleCols.push(c);
  /* Soldaki çizilmeyen sütunların toplam genişliği — ızgara kaymasın diye
     onların yerine tek bir boşluk konur. */
  /* Ölçüler değiştikçe ref yenilenir (satır yüksekliği, sütun genişliği,
     satır/sütun ekleme). Effect içinde: render sırasında ref yazmak React
     Compiler'ın uyardığı bir desen ve gerek yok — klavye olayı her zaman
     bir sonraki boyamadan sonra geliyor. */
  useEffect(() => { metrics.current = { rowTops, colLefts, frozenCount, frozenH }; }, [rowTops, colLefts, frozenCount, frozenH]);

  /* DÜZENLERKEN KAYDIRMA: satır sanal pencereden düşünce kutu SÖKÜLÜYOR, blur
     olayı gelmiyor ve `editing` takılı kalıyordu — ızgara her tuşu yutuyordu,
     sayfa yenilenene kadar. Hücre pencereden çıktığı an yazılan kaydedilir
     ve düzenleme kapanır. */
  const editGone = !!editing && editing.r >= frozenCount &&
    (editing.r < firstRow || editing.r > lastRow || editing.c < firstCol || editing.c > lastCol);
  useEffect(() => {
    /* fx çubuğundan yazılıyorsa hücre kutusuna gerek yok — dokunma. */
    if (editGone && document.activeElement !== formulaRef.current) stopEdit(true);
  }, [editGone, stopEdit]);

  const colPadLeft = colLefts.lefts[firstCol] ?? 0;

  // ── Durum çubuğu ──────────────────────────────────────────────────────────
  const summary = useMemo(() => {
    const n = norm(sel);
    const nums: number[] = [];
    let filled = 0;
    for (let r = n.r1; r <= n.r2; r++)
      for (let c = n.c1; c <= n.c2; c++) {
        const v = valueAt(r, c);
        if (v === "" || isError(v)) continue;
        filled++;
        const num = typeof v === "number" ? v : parseNumber(String(v));
        if (num !== null) nums.push(num);
      }
    if (nums.length === 0) return filled > 0 ? `${filled} dolu hücre` : null;
    const sum = nums.reduce((s, x) => s + x, 0);
    const f = (x: number) => x.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
    return `Toplam ${f(sum)}  ·  Ortalama ${f(sum / nums.length)}  ·  Sayı ${nums.length}`;
  }, [sel, valueAt]);

  const selN = norm(sel);
  const selLabel = selN.r1 === selN.r2 && selN.c1 === selN.c2
    ? toA1(selN.r1, selN.c1)
    : `${toA1(selN.r1, selN.c1)}:${toA1(selN.r2, selN.c2)}`;
  const activeCell = getCell(sheet, active.r, active.c);
  const formulaBarValue = editing ? editing.draft : (activeCell?.f ?? activeCell?.v ?? "");

  const fillTarget = fillTo ? { r: Math.max(fillTo.r, selN.r2), c: Math.max(fillTo.c, selN.c2) } : null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-card border border-hairline bg-surface shadow-card">
      {/* ── Araç çubuğu ──────────────────────────────────────────────────── */}
      {!readOnly && (
        <div role="toolbar" aria-label="Biçim" className="flex flex-wrap items-center gap-0.5 border-b border-hairline px-2 py-1.5">
          <TBtn onClick={undo} title="Geri al (⌘Z)"><Undo2 size={15} /></TBtn>
          <TBtn onClick={redo} title="İleri al (⇧⌘Z)"><Redo2 size={15} /></TBtn>
          <Sep />
          <TBtn onClick={() => applyStyle({ b: !activeStyle.b })} active={!!activeStyle.b} title="Kalın (⌘B)"><Bold size={15} /></TBtn>
          <TBtn onClick={() => applyStyle({ i: !activeStyle.i })} active={!!activeStyle.i} title="İtalik (⌘I)"><Italic size={15} /></TBtn>
          <TBtn onClick={() => applyStyle({ u: !activeStyle.u })} active={!!activeStyle.u} title="Altı çizili (⌘U)"><Underline size={15} /></TBtn>

          {/* Yazı rengi */}
          <div className="relative">
            <TBtn onClick={() => setPopover(popover === "text" ? null : "text")} active={popover === "text"} title="Yazı rengi" stop>
              <Baseline size={15} />
              <span className="ml-0.5 h-1 w-3 rounded-sm" style={{ background: activeStyle.fg || "currentColor" }} />
            </TBtn>
            {popover === "text" && <Palette colors={TEXT_COLORS} onPick={(c) => applyStyle({ fg: c })} />}
          </div>

          {/* Dolgu rengi */}
          <div className="relative">
            <TBtn onClick={() => setPopover(popover === "fill" ? null : "fill")} active={popover === "fill"} title="Dolgu rengi" stop>
              <PaintBucket size={15} />
              <span className="ml-0.5 h-1 w-3 rounded-sm ring-1 ring-line" style={{ background: activeStyle.bg || "transparent" }} />
            </TBtn>
            {popover === "fill" && <Palette colors={FILL_COLORS} onPick={(c) => applyStyle({ bg: c })} />}
          </div>

          {/* Kenarlık */}
          <div className="relative">
            <TBtn onClick={() => setPopover(popover === "border" ? null : "border")} active={popover === "border"} title="Kenarlık" stop>
              <Square size={15} />
            </TBtn>
            {popover === "border" && (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                role="menu"
                aria-label="Kenarlık"
                className="anim-fade-down absolute left-0 top-full z-50 mt-1 w-44 rounded-card border border-hairline bg-surface p-1 shadow-pop"
              >
                {[
                  { v: "tlbr", label: "Tüm kenarlar" },
                  { v: "t", label: "Üst" },
                  { v: "b", label: "Alt" },
                  { v: "l", label: "Sol" },
                  { v: "r", label: "Sağ" },
                  { v: "", label: "Kenarlığı kaldır" },
                ].map((o) => (
                  /* Ortak `MenuItem` — aynı dosyadaki sağ tık menüsüyle AYNI
                     dolgu ve AYNI dinlenme rengi. Elle yazılan sürüm `px-2` ve
                     `text-muted` taşıyordu: tek araç çubuğunda iki ayrı menü
                     görünümü vardı. */
                  <MenuItem key={o.label} onClick={() => applyStyle({ bd: o.v })}>
                    {o.label}
                  </MenuItem>
                ))}
              </div>
            )}
          </div>

          <Sep />
          <TBtn onClick={() => applyStyle({ a: "l" })} active={activeStyle.a === "l"} title="Sola yasla"><AlignLeft size={15} /></TBtn>
          <TBtn onClick={() => applyStyle({ a: "c" })} active={activeStyle.a === "c"} title="Ortala"><AlignCenter size={15} /></TBtn>
          <TBtn onClick={() => applyStyle({ a: "r" })} active={activeStyle.a === "r"} title="Sağa yasla"><AlignRight size={15} /></TBtn>
          <TBtn onClick={() => applyStyle({ w: !activeStyle.w })} active={!!activeStyle.w} title="Metni kaydır"><WrapText size={15} /></TBtn>
          <TBtn onClick={toggleMerge} active={!!mergeAt(sheet, active.r, active.c)} title="Hücreleri birleştir / çöz"><Combine size={15} /></TBtn>
          {/* GÖRSEL: hücreye dosya YÜKLENMEZ, Drive'da duran bir görsel SEÇİLİR
              — aynı fotoğraf her yerde tek kopya (Sıraç, 2026-09-06). */}
          <TBtn onClick={() => setPickerOpen(true)} title="Görsel ekle"><ImagePlus size={15} /></TBtn>
          {getCell(sheet, active.r, active.c)?.img && (
            <TBtn onClick={clearImages} title="Görseli kaldır"><ImageOff size={15} /></TBtn>
          )}

          <Sep />
          {/* Ortak SelectInput — araç çubuğu boyuna (h-8) indirilmiş. */}
          <SelectInput
            value={activeStyle.n ?? "auto"}
            onChange={(e) => applyStyle({ n: e.target.value as NumberFormat })}
            /* `pr-8` ŞART: ok globals.css'te 1.9rem sağ pay ayırıyor, `pr-7`
               (28px) onun altında kalıp son harfin üstüne biniyordu (bkz.
               ui/Field notu). `max-md:pointer-coarse:h-8` de ŞART: ortak
               CONTROL dokunmatikte h-11 veriyor ve `h-8` başka bir varyant
               grubunda olduğu için onu EZMİYOR — telefonda 44px'lik bu kutu
               32px'lik düğmelerin arasından dışarı taşıyordu. */
            className="h-8 max-md:pointer-coarse:h-8 w-auto py-0 pl-2 pr-8 text-[12.5px] text-muted"
            aria-label="Sayı biçimi"
          >
            {NUMBER_FORMAT_LABELS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </SelectInput>
          <TBtn onClick={() => stepDecimals(-1)} title="Ondalık azalt"><span className="text-[12px] font-semibold tabular-nums">.0−</span></TBtn>
          <TBtn onClick={() => stepDecimals(1)} title="Ondalık artır"><span className="text-[12px] font-semibold tabular-nums">.00+</span></TBtn>
          <TBtn onClick={autoSum} title="Otomatik toplam"><Sigma size={15} /></TBtn>
          <TBtn onClick={openFind} title="Bul (⌘F)" active={!!find}><Search size={15} /></TBtn>
        </div>
      )}

      {/* ── Formül çubuğu ────────────────────────────────────────────────── */}
      <div className="flex items-center gap-0 border-b border-hairline">
        {/* Kutu SABİT genişlikte (76px) ama etiket "A1:CV5000" kadar uzayabilir;
            kırpılmayınca yandaki "fx" hücresinin üstüne taşıyordu. */}
        <span className="grid h-8 shrink-0 place-items-center overflow-hidden border-r border-hairline px-2 text-[12.5px] font-semibold tabular-nums text-muted" style={{ width: GUTTER_W + 24 }}>
          <span className="w-full truncate text-center" title={selLabel}>{selLabel}</span>
        </span>
        <span aria-hidden className="grid h-8 w-7 shrink-0 place-items-center border-r border-hairline text-[13px] font-medium italic text-subtle">fx</span>
        {/* onBlur ŞART: odak kaybında düzenleme kapanmazsa onKeyDown'daki
            "if (editing) return" yüzünden ızgara klavyesi tamamen ölüyordu. */}
        <input
          ref={formulaRef}
          value={formulaBarValue}
          readOnly={readOnly}
          onChange={(e) => setEditing({ r: active.r, c: active.c, draft: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); stopEdit(true, "down", true); }
            if (e.key === "Escape") { e.preventDefault(); stopEdit(false, undefined, true); }
          }}
          onFocus={() => { if (!editing && !readOnly) startEdit(active.r, active.c); }}
          onBlur={() => { if (!readOnly) stopEdit(true); }}
          placeholder="Değer veya =formül"
          aria-label="Formül çubuğu"
          className="h-8 min-w-0 flex-1 bg-transparent px-2.5 text-[13.5px] text-ink placeholder:text-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-ring/40"
        />
      </div>

      {/* ── Bul ──────────────────────────────────────────────────────────── */}
      {find && (
        <div role="search" className="flex items-center gap-1.5 border-b border-hairline bg-surface-muted px-2 py-1.5">
          <Search size={14} className="ml-1 shrink-0 text-subtle" aria-hidden />
          <input
            ref={findRef}
            value={find.query}
            onChange={(e) => {
              const query = e.target.value;
              setFind({ query, index: 0 });
              const first = matchesFor(query)[0];
              if (first) { setSel({ r1: first.r, c1: first.c, r2: first.r, c2: first.c }); reveal(first.r, first.c); }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); gotoMatch(findMatches, find.index + (e.shiftKey ? -1 : 1)); }
              else if (e.key === "Escape") { e.preventDefault(); closeFind(); }
              else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") { e.preventDefault(); e.currentTarget.select(); }
            }}
            placeholder="Tabloda bul"
            aria-label="Tabloda bul"
            className="h-8 min-w-0 flex-1 rounded-control border border-line bg-surface px-2.5 text-[13.5px] text-ink placeholder:text-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring/40 sm:max-w-xs"
          />
          <span className="min-w-[3.5rem] shrink-0 text-center text-[12.5px] tabular-nums text-muted" aria-live="polite">
            {find.query.trim() ? (findMatches.length ? `${Math.min(find.index, findMatches.length - 1) + 1}/${findMatches.length}` : "0") : ""}
          </span>
          <TBtn onClick={() => gotoMatch(findMatches, find.index - 1)} title="Önceki (⇧Enter)"><ChevronUp size={15} /></TBtn>
          <TBtn onClick={() => gotoMatch(findMatches, find.index + 1)} title="Sonraki (Enter)"><ChevronDown size={15} /></TBtn>
          <TBtn onClick={closeFind} title="Kapat (Esc)"><X size={15} /></TBtn>
        </div>
      )}

      {/* ── Izgara ───────────────────────────────────────────────────────── */}
      <div
        ref={scrollRef}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        onCopy={onCopy}
        onCut={onCut}
        onPaste={onPaste}
        onMouseUp={() => setDragging(false)}
        onDragOver={(e) => { if (!readOnly && e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
        onDrop={(e) => {
          if (readOnly || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          const files = [...e.dataTransfer.files].filter(isImageFile);
          if (!files.length) return;
          /* Bırakılan hücre: imlecin altındaki. Bulunamazsa seçili hücre. */
          const cell = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-cell-r]");
          const at = cell ? { r: Number(cell.dataset.cellR), c: Number(cell.dataset.cellC) } : undefined;
          if (at) setSel({ r1: at.r, c1: at.c, r2: at.r, c2: at.c });
          void uploadImages(files, at);
        }}
        role="grid"
        aria-label="Hücreler"
        aria-readonly={readOnly || undefined}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-ring/40"
      >
        <div style={{ width: colLefts.total + GUTTER_W, height: rowTops.total + HEAD_H, position: "relative" }}>
          {/* Sütun başlıkları */}
          <div className="sticky top-0 z-20 flex" style={{ height: HEAD_H }}>
            <div className="sticky left-0 z-30 shrink-0 border-b border-r border-line-strong bg-surface-muted" style={{ width: GUTTER_W, height: HEAD_H }} />
            {colPadLeft > 0 && <div aria-hidden className="shrink-0" style={{ width: colPadLeft }} />}
            {visibleCols.map((c) => (
              <div
                key={c}
                /* Shift+tık ve sürükleme ile BİRDEN ÇOK sütun seçilir; seçili
                   sütunlardan birine sağ tıklamak seçimi bozmaz. */
                onMouseDown={(e) => {
                  if (e.button === 2) return;
                  if (e.shiftKey) setSel((s) => ({ r1: 0, c1: s.c1, r2: sheet.rows - 1, c2: c }));
                  else { setSel({ r1: 0, c1: c, r2: sheet.rows - 1, c2: c }); setHdrDrag("col"); }
                }}
                onMouseEnter={() => { if (hdrDrag === "col") setSel((s) => ({ ...s, c2: c })); }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const wholeCols = selN.r1 === 0 && selN.r2 === sheet.rows - 1;
                  if (!(wholeCols && c >= selN.c1 && c <= selN.c2)) setSel({ r1: 0, c1: c, r2: sheet.rows - 1, c2: c });
                  setMenu({ x: e.clientX, y: e.clientY, kind: "col", r: 0, c });
                }}
                className={cn(
                  "relative shrink-0 cursor-pointer select-none border-b border-r border-line-strong text-center text-[12px] font-semibold tabular-nums text-muted",
                  c >= selN.c1 && c <= selN.c2
                    ? "bg-brand-soft text-brand-strong"
                    : "bg-surface-muted transition-colors duration-150 ease-standard hover:bg-surface-sunken hover:text-ink",
                )}
                style={{ width: colWidth(sheet, c), height: HEAD_H, lineHeight: `${HEAD_H}px` }}
                title={`${colName(c)} sütunu — sağ tık: ekle / sil`}
              >
                {colName(c)}
                {filter && hidden && filter.c === c && (
                  <ListFilter size={11} className="absolute left-1 top-1/2 -translate-y-1/2 text-brand-strong" aria-label="Süzgeç" />
                )}
                {/* Tutamak yalnız düzenlenebilir tabloda: çizilip hiçbir şey
                    yapmayan bir kontrol "bozuk" diye okunur. */}
                {!readOnly && (
                <span
                  onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); resizeRef.current = { kind: "col", i: c, start: e.clientX, startSize: colWidth(sheetRef.current, c) }; }}
                  style={{ touchAction: "none" }}
                  title={`${colName(c)} sütun genişliği`}
                  className="absolute right-0 top-0 h-full w-2.5 cursor-col-resize hover:bg-brand/40"
                />
                )}
              </div>
            ))}
          </div>

          {/* Satırlar */}
          {(() => {
            /* `pinned`: dondurulmuş satır — yapışkan kabın içinde çizilir, konumu
               kaba göredir (HEAD_H eklenmez) ve altından geçen satırı örtmesi
               için zemini doludur. */
            const renderRow = (r: number, pinned: boolean) => {
            const rh = rowH(r);
            return (
              /* SATIR KUTUSU TIKLAMAYI GEÇİRİR, hücreler alır. Dikey birleşmede
                 çapa hücresinin gövdesi alt satırlara taşar; alt satırın kutusu
                 (saydam yer tutucusuyla birlikte) onun ÜSTÜNDE durduğu için
                 birleşik hücrenin alt yarısına tıklamak hiçbir şey seçmiyordu. */
              <div key={r} className={cn("pointer-events-none absolute flex", pinned && "bg-surface")} style={{ top: rowTops.tops[r] + (pinned ? 0 : HEAD_H), height: rh, left: 0 }}>
                <div
                  onMouseDown={(e) => {
                    if (e.button === 2) return;
                    if (e.shiftKey) setSel((s) => ({ r1: s.r1, c1: 0, r2: r, c2: sheet.cols - 1 }));
                    else { setSel({ r1: r, c1: 0, r2: r, c2: sheet.cols - 1 }); setHdrDrag("row"); }
                  }}
                  onMouseEnter={() => { if (hdrDrag === "row") setSel((s) => ({ ...s, r2: r })); }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const wholeRows = selN.c1 === 0 && selN.c2 === sheet.cols - 1;
                    if (!(wholeRows && r >= selN.r1 && r <= selN.r2)) setSel({ r1: r, c1: 0, r2: r, c2: sheet.cols - 1 });
                    setMenu({ x: e.clientX, y: e.clientY, kind: "row", r, c: 0 });
                  }}
                  className={cn(
                    "pointer-events-auto sticky left-0 z-10 shrink-0 cursor-pointer select-none border-b border-r border-line text-center text-[12px] tabular-nums",
                    r >= selN.r1 && r <= selN.r2
                      ? "bg-brand-soft font-semibold text-brand-strong"
                      : "bg-surface-muted text-subtle transition-colors duration-150 ease-standard hover:bg-surface-sunken hover:text-muted",
                  )}
                  style={{ width: GUTTER_W, height: rh, lineHeight: `${rh - 1}px` }}
                  title="Sağ tık: satır ekle / sil"
                >
                  {r + 1}
                  {!readOnly && (
                  <span
                    onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); resizeRef.current = { kind: "row", i: r, start: e.clientY, startSize: rowHRef.current(r) }; }}
                    style={{ touchAction: "none" }}
                    title={`${r + 1}. satır yüksekliği`}
                    className="absolute bottom-0 left-0 h-2.5 w-full cursor-row-resize hover:bg-brand/40"
                  />
                  )}
                </div>

                {colPadLeft > 0 && <div aria-hidden className="shrink-0" style={{ width: colPadLeft }} />}
                {visibleCols.map((c) => {
                  const mg = mergeAt(sheet, r, c);
                  if (mg && !mg.anchor) {
                    /* ÇAPA SATIRI: genişliği çapa hücresi taşıyor (aşağıdaki
                       `w`), bu yüzden hiçbir şey çizilmez — yatay birleşme
                       böyle çalışıyor.

                       ALT SATIRLAR: burada da `null` dönülüyordu ve SATIR BİR
                       FLEX KUTUSU olduğu için birleşmenin altındaki her satırda
                       sağdaki bütün sütunlar birleşme genişliği kadar SOLA
                       KAYIYORDU — iki satırı aşan her birleşme ızgarayı boydan
                       boya hizasız bırakıyordu. Yer tutucu saydamdır ve
                       tıklamayı geçirir: çapa hücresinin taşan gövdesi altından
                       görünmeye devam eder, yalnız genişlik korunur. */
                    if (r === mg.rect.r1) return null;
                    return (
                      <div
                        key={c}
                        aria-hidden
                        className="pointer-events-none shrink-0"
                        style={{ width: colWidth(sheet, c), height: rh }}
                      />
                    );
                  }

                  const w = mg
                    ? Array.from({ length: mg.rect.c2 - mg.rect.c1 + 1 }, (_, i) => colWidth(sheet, mg.rect.c1 + i)).reduce((a, b) => a + b, 0)
                    : colWidth(sheet, c);
                  const h = mg
                    ? Array.from({ length: mg.rect.r2 - mg.rect.r1 + 1 }, (_, i) => rowH(mg.rect.r1 + i)).reduce((a, b) => a + b, 0)
                    : rh;

                  const isEditing = editing?.r === r && editing?.c === c;
                  const isActive = active.r === r && active.c === c;
                  const selected = inSel(sel, r, c);
                  const inFill =
                    fillTarget !== null &&
                    r >= selN.r1 && c >= selN.c1 &&
                    r <= fillTarget.r && c <= fillTarget.c &&
                    (r > selN.r2 || c > selN.c2);
                  const cell = getCell(sheet, r, c);
                  const val = valueAt(r, c);
                  const st = cell?.s;
                  const isFillCorner = r === selN.r2 && c === selN.c2;

                  if (isEditing) {
                    return (
                      <div key={c} className="pointer-events-auto relative shrink-0" style={{ width: w, height: h }}>
                        {/* ÇOK SATIRLI KUTU. Tek satırlık <input> hücredeki satır
                            sonlarını SİLİYORDU (üç satırlık not tek harf
                            eklenince tek satıra iniyordu) ve uzun metnin
                            yalnız sonu görünüyordu. Alt+Enter (ya da ⌘/Ctrl+
                            Enter) satır başı; Enter onaylar. */}
                        <textarea
                          ref={editRef}
                          rows={1}
                          value={editing.draft}
                          onChange={(e) => setEditing({ ...editing, draft: e.target.value })}
                          onBlur={() => stopEdit(true)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.altKey || e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              const el = e.currentTarget;
                              const at = el.selectionStart;
                              const next = el.value.slice(0, at) + "\n" + el.value.slice(el.selectionEnd);
                              setEditing({ ...editing, draft: next });
                              requestAnimationFrame(() => el.setSelectionRange(at + 1, at + 1));
                            }
                            else if (e.key === "Enter") { e.preventDefault(); stopEdit(true, e.shiftKey ? "up" : "down", true); }
                            else if (e.key === "Tab") { e.preventDefault(); stopEdit(true, e.shiftKey ? "left" : "right", true); }
                            else if (e.key === "Escape") { e.preventDefault(); stopEdit(false, undefined, true); }
                            else if (editing.quick && e.key.startsWith("Arrow")) {
                              e.preventDefault();
                              stopEdit(true, ({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" } as const)[e.key as "ArrowUp"], true);
                            }
                          }}
                          aria-label="Hücre"
                          className="absolute left-0 top-0 z-40 resize-none overflow-hidden whitespace-pre-wrap break-words border-2 border-brand bg-surface px-1.5 py-[3px] text-[13.5px] leading-[1.35] tabular-nums text-ink shadow-pop outline-none"
                          style={{ width: Math.max(w, 160), minHeight: h }}
                        />
                      </div>
                    );
                  }

                  /* Sağdaki hücre boşsa metin oraya taşabilir (bkz. className). */
                  /* Komşu "boş" = DEĞERİ yok. Yalnız biçim taşıyan (kenarlık,
                     dolgu) boş hücre dolu sayılıyordu; Excel'den gelen
                     başlık "ASLI FİLİNTA…" ilk sütunda "ASLI F" diye
                     kesiliyordu. */
                  const right = getCell(sheet, r, c + 1);
                  const rightEmpty = !right || ((right.v ?? "") === "" && (right.f ?? "") === "" && !right.img);
                  const textSpill = !st?.w && !cell?.img && formatValue(val, st) !== "" && rightEmpty;

                  /* GÖRSEL YAYILMASI — Excel'de görsel hücrenin içinde değil
                     ÜSTÜNDE yüzer ve birden çok hücreyi kaplar. Hücreler
                     BİRLEŞTİRİLMEZ (altlarındaki metin kaybolmasın); görsel
                     mutlak konumlu olarak kaplayacağı alan kadar çizilir. */
                  const imgSpan = cell?.img
                    ? {
                        w: Array.from(
                          { length: Math.max(1, cell.img.cs ?? 1) },
                          (_, i) => colWidth(sheet, c + i),
                        ).reduce((a, b) => a + b, 0),
                        h: Array.from(
                          { length: Math.max(1, cell.img.rs ?? 1) },
                          (_, i) => rowH(r + i),
                        ).reduce((a, b) => a + b, 0),
                      }
                    : null;
                  const spill = textSpill || (imgSpan !== null && ((cell?.img?.cs ?? 1) > 1 || (cell?.img?.rs ?? 1) > 1));

                  return (
                    <div
                      key={c}
                      /* Doldurma sürüklemesi hedef hücreyi elementFromPoint ile
                         bulur (dokunmada onMouseEnter tetiklenmiyor). */
                      data-cell-r={r}
                      data-cell-c={c}
                      onMouseDown={(e) => {
                        if (e.button === 2) return;
                        const now = e.timeStamp;
                        const prev = lastClickRef.current;
                        const isDouble =
                          e.detail === 2 ||
                          (prev !== null && prev.r === r && prev.c === c && now - prev.t < DBL_MS);
                        lastClickRef.current = { r, c, t: now };
                        if (isDouble) { lastClickRef.current = null; startEdit(r, c); return; }
                        setDragging(true);
                        setSel(e.shiftKey ? { r1: active.r, c1: active.c, r2: r, c2: c } : { r1: r, c1: c, r2: r, c2: c });
                        scrollRef.current?.focus();
                      }}
                      /* ÜÇÜNCÜ KAPI. `mousedown` tabanlı iki yol (tarayıcının
                         `detail` sayacı ve kendi zamanlayıcımız) kastığında
                         ıskalayabiliyor; `dblclick` tarayıcının KENDİ çift tık
                         kararıdır ve mousedown sırasına bağlı değildir. Üçü
                         birden aynı işi yapar — hangisi önce gelirse hücre
                         düzenlemeye açılır, ikinci çağrı zararsızdır. */
                      onDoubleClick={(e) => { e.preventDefault(); startEdit(r, c); }}
                      onMouseEnter={() => {
                        if (dragging) setSel((s) => ({ ...s, r2: r, c2: c }));
                        else if (fillRef.current) {
                          fillRef.current = { ...fillRef.current, to: { r, c } };
                          setFillTo({ r, c });
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (!inSel(sel, r, c)) setSel({ r1: r, c1: c, r2: r, c2: c });
                        setMenu({ x: e.clientX, y: e.clientY, kind: "cell", r, c });
                      }}
                      className={cn(
                        "pointer-events-auto relative shrink-0 select-none border-b border-r border-hairline px-1.5 text-[13.5px] tabular-nums",
                        /* TAŞMA — Excel davranışı. Uzun bir metin, sağındaki
                           hücre BOŞSA onun üzerine taşar; Excel'de de böyledir.
                           Önce her hücre overflow-hidden'dı ve uzun başlıklar
                           ortadan kesiliyordu (Sıraç, 2026-09-06). Kaydırma
                           açıksa ya da sağdaki hücre doluysa yine kırpılır —
                           yoksa iki metin üst üste binerdi. */
                        spill ? "overflow-visible" : "overflow-hidden",
                        st?.w ? "whitespace-pre-wrap break-words leading-[1.35]" : "whitespace-nowrap",
                        selected ? "bg-brand-soft/50" : "bg-surface",
                        inFill && "bg-brand-soft/30",
                        find && findKeys.has(key(r, c)) && "ring-2 ring-inset ring-warning/70",
                        /* Yayılan görselde seçim çerçevesi hücreye DEĞİL
                           görselin kendisine çizilir (aşağıda): küçük çapa
                           hücresinin etrafındaki kutu, kocaman bir görselin
                           yanında "hangi satır seçili?" sorusunu
                           cevaplamıyordu (Sıraç, 2026-09-06). */
                        isActive && !imgSpan && "outline outline-2 -outline-offset-2 outline-brand",
                        isError(val) && "text-danger",
                        st?.b && "font-semibold",
                        st?.i && "italic",
                        st?.u && "underline",
                      )}
                      style={{
                        width: w, height: h,
                        /* Taşan hücre komşusunun ZEMİNİNİN üstünde kalmalı;
                           yoksa boş komşu kendi arka planıyla yazıyı örterdi. */
                        zIndex: spill ? 1 : undefined,
                        textAlign: alignOf(val, st),
                        lineHeight: st?.w ? undefined : `${h - 1}px`,
                        background: st?.bg || undefined,
                        color: st?.fg || undefined,
                        borderTop: st?.bd?.includes("t") ? CELL_BORDER : undefined,
                        borderBottom: st?.bd?.includes("b") ? CELL_BORDER : undefined,
                        borderLeft: st?.bd?.includes("l") ? CELL_BORDER : undefined,
                        borderRight: st?.bd?.includes("r") ? CELL_BORDER : undefined,
                      }}
                      title={
                        cell?.img
                          ? cell.img.name ?? "Görsel"
                          : cell?.f ? `${cell.f} → ${formatValue(val, st)}` : undefined
                      }
                    >
                      {cell?.img ? (
                        /* GÖRSEL hücreyi doldurur ama TAŞMAZ: object-contain,
                           oranı bozmadan sığdırır. Satır yüksekliğini kullanıcı
                           belirler — resim yüksekliği dayatmaz, yoksa tablo
                           kendiliğinden şişerdi. */
                        imageUrls[cell.img.id] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={imageUrls[cell.img.id]}
                            alt={cell.img.name ?? "Görsel"}
                            loading="lazy"
                            draggable={false}
                            className={cn(
                              /* max-w-none ŞART: Tailwind'in `img{max-width:100%}`
                                 kuralı görseli hücrenin genişliğine kilitliyordu —
                                 birden çok sütuna yayılan görsel tek sütunda
                                 kalıyor, "Görseli büyüt" yalnız boyu uzatıyordu. */
                              "pointer-events-none absolute left-0 top-0 max-w-none object-contain p-0.5",
                              /* Sınır HER ZAMAN görünür: görselin nerede
                                 başlayıp bittiği, dolayısıyla hangi hücreye
                                 ait olduğu ızgaradan okunabilsin. */
                              "rounded-[2px] ring-1 ring-inset ring-hairline",
                              isActive && "ring-2 ring-brand",
                            )}
                            style={{ width: imgSpan?.w ?? w, height: imgSpan?.h ?? h }}
                          />
                        ) : (
                          /* Adres henüz gelmediyse ya da kayıt silindiyse hücre
                             BOŞ kalmaz; kullanıcı neyin eksik olduğunu görür. */
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-subtle">
                            <ImageOff size={14} aria-hidden />
                          </span>
                        )
                      ) : (
                        formatValue(val, st)
                      )}
                      {/* Doldurma tutamağı — seçimin sağ alt köşesi */}
                      {isFillCorner && !readOnly && (
                        <span
                          onPointerDown={(e) => {
                            e.stopPropagation(); e.preventDefault();
                            fillRef.current = { from: sel, to: { r, c } };
                            setFillTo({ r, c });
                          }}
                          /* touch-action: none — parmakla çekince tarayıcı
                             kaydırmasın; tap-target parmakta görünmez hedefi
                             büyütür (görsel boyut aynı kalır). */
                          style={{ touchAction: "none" }}
                          title="Aşağı ya da sağa çekerek doldur"
                          /* Tutamak hücrenin İÇİNDE durur. Eskiden
                             `-bottom-[3px] -right-[3px]` ile 8px'lik kutunun
                             3px'i dışarı taşıyordu; hücre `overflow-hidden`
                             olduğu için taşan kısım ve `ring` halkası
                             kırpılıyor, geriye köşeye yapışmış 5px'lik bir
                             kırıntı kalıyordu — hem görünmüyor hem
                             tutulamıyordu. */
                          className="tap-target absolute bottom-0 right-0 z-30 h-2.5 w-2.5 cursor-crosshair rounded-[1px] bg-brand ring-1 ring-surface"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            );
            };
            return (
              <>
                {frozenCount > 0 && (
                  <div className="sticky z-[15]" style={{ top: HEAD_H, height: 0 }}>
                    {Array.from({ length: frozenCount }, (_, r) => renderRow(r, true))}
                    <div
                      aria-hidden
                      className="pointer-events-none absolute left-0 h-px bg-line-strong shadow-[0_1px_3px_rgba(16,23,28,0.2)]"
                      style={{ top: frozenH, width: colLefts.total + GUTTER_W }}
                    />
                  </div>
                )}
                {visibleRows.filter((r) => r >= frozenCount && !hidden?.has(r)).map((r) => renderRow(r, false))}
              </>
            );
          })()}
        </div>
      </div>

      {/* ── Sayfa sekmeleri ──────────────────────────────────────────────── */}
      <div className="flex items-center gap-1 overflow-x-auto border-t border-line bg-surface-muted px-2 py-1">
        {!readOnly && (
          <button
            type="button"
            onClick={addSheet}
            title="Sayfa ekle"
            aria-label="Sayfa ekle"
            className="tap-target grid h-7 w-7 shrink-0 place-items-center rounded-control text-muted transition-colors duration-150 hover:bg-surface hover:text-ink"
          >
            <Plus size={15} />
          </button>
        )}
        {wb.sheets.map((s, i) => {
          const on = i === wb.active;
          if (renaming?.index === i) {
            return (
              <input
                key={s.id}
                autoFocus
                value={renaming.draft}
                onChange={(e) => setRenaming({ index: i, draft: e.target.value })}
                onBlur={() => { renameSheet(i, renaming.draft); setRenaming(null); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { renameSheet(i, renaming.draft); setRenaming(null); }
                  if (e.key === "Escape") setRenaming(null);
                }}
                aria-label="Sayfa adı"
                className="h-7 w-28 shrink-0 rounded-control border border-brand bg-surface px-2 text-[12.5px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand-ring/40"
              />
            );
          }
          return (
            <span
              key={s.id}
              className={cn(
                "group inline-flex h-7 shrink-0 items-center gap-1 rounded-control pl-2.5 pr-1 text-[12.5px] transition-colors duration-150",
                on ? "bg-surface font-semibold text-ink shadow-card ring-1 ring-line" : "text-muted hover:bg-surface/70 hover:text-ink",
              )}
            >
              <button type="button" aria-current={on ? "true" : undefined} onClick={() => selectSheet(i)} onDoubleClick={() => !readOnly && setRenaming({ index: i, draft: s.name })} className="max-w-40 truncate">
                {s.name}
              </button>
              {!readOnly && on && (
                <>
                  <button type="button" onClick={() => setRenaming({ index: i, draft: s.name })} title="Yeniden adlandır" aria-label="Sayfayı yeniden adlandır" className="tap-target grid h-5 w-5 place-items-center rounded-[4px] text-subtle transition-colors duration-150 hover:bg-surface-muted hover:text-ink">
                    <Pencil size={11} />
                  </button>
                  {wb.sheets.length > 1 && (
                    <button type="button" onClick={() => removeSheet(i)} title="Sayfayı sil" aria-label="Sayfayı sil" className="tap-target grid h-5 w-5 place-items-center rounded-[4px] text-subtle transition-colors duration-150 hover:bg-danger/10 hover:text-danger">
                      <X size={12} />
                    </button>
                  )}
                </>
              )}
            </span>
          );
        })}
      </div>

      {/* ── Durum çubuğu ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 border-t border-hairline px-3 py-1.5 text-[12px] text-subtle">
        <span className="flex min-w-0 items-center gap-2 tabular-nums">
          <span className="shrink-0">{sheet.rows} satır · {sheet.cols} sütun</span>
          {filter && hidden && (
            <button
              type="button"
              onClick={() => setFilter(null)}
              title="Süzgeci kaldır"
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-brand-soft px-2 text-[12px] font-semibold text-brand-strong transition-all hover:bg-brand-soft/70 pointer-coarse:h-9"
            >
              <ListFilter size={12} aria-hidden /> Süzgeç · {colName(filter.c)} <X size={12} aria-hidden />
            </button>
          )}
        </span>
        {uploading
          ? <span role="status" className="inline-flex min-w-0 items-center gap-1.5 font-medium tabular-nums text-ink"><Loader2 size={12} className="animate-spin" aria-hidden /> Görsel yükleniyor {uploading.done}/{uploading.total}</span>
          : notice
          ? <span role="status" className="min-w-0 truncate font-medium text-ink" title={notice}>{notice}</span>
          : evaluated.failed
            ? <span className="truncate font-medium text-danger">Tablo hesaplanamadı</span>
            : summary && <span className="truncate font-medium tabular-nums text-muted">{summary}</span>}
      </div>

      {/* ── Sağ tık menüsü ───────────────────────────────────────────────── */}
      {menu && !readOnly && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          role="menu"
          className="anim-fade fixed z-[70] max-h-[80vh] w-56 overflow-y-auto rounded-card border border-hairline bg-surface py-1 shadow-pop"
          /* Menü 12 madde ≈ 450px. Eskiden yalnız YATAY eksen kırpılıyordu:
             ızgaranın alt yarısına sağ tıklandığında "Satırı sil" ve
             "Sütunu sil" görünür alanın ALTINDA kalıyordu ve menü `fixed`
             olduğu için kaydırarak da erişilemiyordu. Artık iki eksen de
             kırpılır, taşarsa menü kendi içinde kayar. */
          style={{
            left: Math.max(8, Math.min(menu.x, (typeof window !== "undefined" ? window.innerWidth : 9999) - 232)),
            top: Math.max(8, Math.min(menu.y, (typeof window !== "undefined" ? window.innerHeight : 9999) - 460)),
          }}
        >
          <MenuItem onClick={async () => {
            try { if (!(await writeClipboard())) setNotice(CLIPBOARD_WRITE_HINT); }
            finally { setMenu(null); }
          }}>Kopyala</MenuItem>
          {/* Önce panoya YAZ, ancak başarılıysa sil. */}
          <MenuItem onClick={async () => {
            try {
              if (await writeClipboard()) clearRange(norm(sel), true);
              else setNotice(CLIPBOARD_WRITE_HINT);
            } finally { setMenu(null); }
          }}>Kes</MenuItem>
          <MenuItem onClick={async () => {
            try {
              const t = await navigator.clipboard.readText();
              if (t) pasteText(t);
            } catch {
              /* Firefox readText'i web içeriğine hiç açmaz; Chrome'da izin
                 reddedilebilir. Çalışan onPaste yolunu söyle. */
              setNotice("Tarayıcı panoya erişemedi — yapıştırmak için ⌘V / Ctrl+V kullanın.");
            } finally { setMenu(null); }
          }}>Yapıştır</MenuItem>
          {/* SATIR ve SÜTUN bölümleri SEÇİMİN TAMAMINA uygulanır (Excel gibi).
              Sütun başlığı menüsünde satır işlemleri, satır başlığı menüsünde
              sütun işlemleri çıkmaz: bütün sütun seçiliyken "satırı sil" her
              satırı kapsardı. */}
          {(() => {
            const allRows = selN.r1 === 0 && selN.r2 === sheet.rows - 1 && sheet.rows > 1;
            const allCols = selN.c1 === 0 && selN.c2 === sheet.cols - 1 && sheet.cols > 1;
            const showRows = menu.kind === "row" || (menu.kind === "cell" && !allRows);
            const showCols = menu.kind === "col" || (menu.kind === "cell" && !allCols);
            const nR = selRows(selN).length;
            const nC = selN.c2 - selN.c1 + 1;
            return (
              <>
                {showRows && nR > 0 && (
                  <>
                    <MenuSep />
                    <MenuItem onClick={() => { doInsertRows(selN.r1, nR); setMenu(null); }}>{nR > 1 ? `Üste ${nR} satır ekle` : "Üste satır ekle"}</MenuItem>
                    <MenuItem onClick={() => { doInsertRows(selN.r2 + 1, nR); setMenu(null); }}>{nR > 1 ? `Alta ${nR} satır ekle` : "Alta satır ekle"}</MenuItem>
                    {/* HANGİ satır/sütun olduğu YAZILIR. "Satırı sil" derken kullanıcı
                        hangisinin gideceğini kestirmek zorunda kalıyordu — kocaman bir
                        görselin altında seçim iyice belirsizleşiyor (Sıraç, 2026-09-06). */}
                    <MenuItem onClick={() => { doDeleteRows(selN); setMenu(null); }} danger>
                      {nR > 1 ? `${nR} satırı sil (${selN.r1 + 1}–${selN.r2 + 1})` : `${selRows(selN)[0] + 1}. satırı sil`}
                    </MenuItem>
                  </>
                )}
                {showCols && (
                  <>
                    <MenuSep />
                    <MenuItem onClick={() => { doInsertCols(selN.c1, nC); setMenu(null); }}>{nC > 1 ? `Sola ${nC} sütun ekle` : "Sola sütun ekle"}</MenuItem>
                    <MenuItem onClick={() => { doInsertCols(selN.c2 + 1, nC); setMenu(null); }}>{nC > 1 ? `Sağa ${nC} sütun ekle` : "Sağa sütun ekle"}</MenuItem>
                    <MenuItem onClick={() => { doDeleteCols(selN); setMenu(null); }} danger>
                      {nC > 1 ? `${nC} sütunu sil (${colName(selN.c1)}–${colName(selN.c2)})` : `${colName(selN.c1)} sütununu sil`}
                    </MenuItem>
                  </>
                )}
                {menu.kind !== "row" && (
                  <>
                    <MenuSep />
                    <MenuItem onClick={() => { sortBy(menu.c, 1); setMenu(null); }}>{colName(menu.c)} sütununa göre sırala: A → Z</MenuItem>
                    <MenuItem onClick={() => { sortBy(menu.c, -1); setMenu(null); }}>{colName(menu.c)} sütununa göre sırala: Z → A</MenuItem>
                    <MenuItem onClick={() => { const m = menu; setMenu(null); openFilter(m.c, m.x, m.y); }}>{colName(menu.c)} sütununu süz…</MenuItem>
                    {filter && hidden && <MenuItem onClick={() => { setFilter(null); setMenu(null); }}>Süzgeci kaldır</MenuItem>}
                  </>
                )}
              </>
            );
          })()}
          <MenuSep />
          <MenuItem onClick={() => { toggleMerge(); setMenu(null); }}>Hücreleri birleştir / çöz</MenuItem>
          <MenuSep />
          <MenuItem onClick={() => { setPickerOpen(true); setMenu(null); }}>Görsel ekle…</MenuItem>
          {/* Üçü de GÖRSEL VARKEN çıkar. "Görseli kaldır" koşulun DIŞINDA
              kalmıştı: görseli olmayan bir hücrede de listede duruyor,
              basılınca hiçbir şey olmuyordu. Araç çubuğundaki karşılığı
              zaten doğru şekilde gizleniyor. */}
          {getCell(sheet, active.r, active.c)?.img && (
            <>
              <MenuItem onClick={() => { resizeImage(1); setMenu(null); }}>Görseli büyüt</MenuItem>
              <MenuItem onClick={() => { resizeImage(-1); setMenu(null); }}>Görseli küçült</MenuItem>
              <MenuItem onClick={() => { clearImages(); setMenu(null); }}>Görseli kaldır</MenuItem>
            </>
          )}
          <MenuSep />
          <MenuItem onClick={() => { clearRange(norm(sel), true); setMenu(null); }} danger>İçeriği ve biçimi temizle</MenuItem>
        </div>
      )}
      {filterPanel && (() => {
        const data = filterValues(sheet, filterPanel.c);
        if (!data) return null;
        return (
          <FilterPanel
            key={`${sheet.id}:${filterPanel.c}`}
            x={filterPanel.x}
            y={filterPanel.y}
            title={`${colName(filterPanel.c)} sütunu`}
            values={data.values}
            initiallyHidden={filter && hidden && filter.c === filterPanel.c ? hidden : null}
            onApply={(rows) => applyFilter(filterPanel.c, rows)}
            onClose={() => setFilterPanel(null)}
          />
        );
      })()}
      {/* Drive görsel seçici — hücreye kimlik yazar, bayt değil. */}
      <ImagePicker
        open={pickerOpen}
        onClose={() => { setPickerOpen(false); requestAnimationFrame(() => scrollRef.current?.focus({ preventScroll: true })); }}
        onPick={putImage}
        onPickMany={putImages}
      />
      {dialog}
    </div>
  );
}

function Palette({ colors, onPick }: { colors: string[]; onPick: (_c: string) => void }) {
  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      role="group"
      aria-label="Renk"
      className="anim-fade-down absolute left-0 top-full z-50 mt-1 grid w-[184px] grid-cols-5 gap-1 rounded-card border border-hairline bg-surface p-2 shadow-pop"
    >
      {colors.map((c) => (
        <button
          key={c || "none"}
          type="button"
          onClick={() => onPick(c)}
          title={c || "Yok"}
          aria-label={c ? `Renk ${c}` : "Rengi kaldır"}
          className="tap-target grid h-6 w-6 place-items-center rounded-[4px] ring-1 ring-line transition-[box-shadow] duration-150 hover:ring-2 hover:ring-line-strong"
          style={{ background: c || "transparent" }}
        >
          {!c && <X size={11} className="text-subtle" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

function MenuItem({ onClick, danger, children }: { onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="menuitem"
      /* preventDefault: odak IZGARADA kalsın. Menüden bir iş yapıldıktan
         sonra odak silinen düğmeyle birlikte kayboluyor, ⌘Z ve ok tuşları
         ızgaraya tıklanana kadar çalışmıyordu. */
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "block w-full px-3 py-1.5 text-left text-[13.5px] transition-colors duration-150",
        danger ? "text-danger hover:bg-danger/10" : "text-ink hover:bg-surface-muted",
      )}
    >
      {children}
    </button>
  );
}

const MenuSep = () => <span className="my-1 block h-px bg-hairline" />;

/**
 * SÜZGEÇ PENCERESİ — sütundaki farklı değerler; işaretli olanlar görünür.
 * Yalnız görünümü değiştirir (bkz. `filter` durumu).
 */
function FilterPanel({
  x, y, title, values, initiallyHidden, onApply, onClose,
}: {
  x: number;
  y: number;
  title: string;
  values: { text: string; rows: number[] }[];
  initiallyHidden: Set<number> | null;
  onApply: (_hiddenRows: number[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [off, setOff] = useState<Set<string>>(
    () => new Set(initiallyHidden ? values.filter((v) => v.rows.every((r) => initiallyHidden.has(r))).map((v) => v.text) : []),
  );
  const q = query.trim().toLocaleLowerCase("tr-TR");
  const shown = q ? values.filter((v) => v.text.toLocaleLowerCase("tr-TR").includes(q)) : values;
  const setAll = (on: boolean) => setOff((prev) => {
    const next = new Set(prev);
    for (const v of shown) { if (on) next.delete(v.text); else next.add(v.text); }
    return next;
  });
  const link = "rounded-control px-1.5 py-1 text-[12.5px] font-medium text-muted transition-colors hover:bg-surface-hover hover:text-ink";
  return (
    <div
      role="dialog"
      aria-label={`${title} süzgeci`}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      className="anim-fade fixed z-[70] flex w-64 flex-col gap-2 rounded-card border border-hairline bg-surface p-2.5 shadow-pop"
      style={{
        left: Math.max(8, Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 9999) - 272)),
        top: Math.max(8, Math.min(y, (typeof window !== "undefined" ? window.innerHeight : 9999) - 420)),
      }}
    >
      <input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={title}
        aria-label="Değer ara"
        className="h-9 w-full rounded-control border border-line bg-surface px-2.5 text-[13.5px] text-ink placeholder:text-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring/40"
      />
      <div className="flex items-center justify-between">
        <button type="button" className={link} onClick={() => setAll(true)}>Tümünü seç</button>
        <button type="button" className={link} onClick={() => setAll(false)}>Hiçbiri</button>
      </div>
      <ul className="max-h-60 overflow-y-auto rounded-control border border-hairline py-1">
        {shown.map((v) => (
          <li key={v.text}>
            <label className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-[13.5px] text-ink hover:bg-surface-hover">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-[var(--color-brand)]"
                checked={!off.has(v.text)}
                onChange={(e) => setOff((prev) => {
                  const next = new Set(prev);
                  if (e.target.checked) next.delete(v.text); else next.add(v.text);
                  return next;
                })}
              />
              <span className={cn("min-w-0 flex-1 truncate", v.text === "" && "text-muted")}>{v.text === "" ? "(Boş)" : v.text}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-subtle">{v.rows.length}</span>
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="px-2.5 py-2 text-[13px] text-muted">Eşleşen değer yok</li>}
      </ul>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-8 rounded-control px-3 text-[13px] font-medium text-muted transition-colors hover:bg-surface-hover hover:text-ink pointer-coarse:h-10">Vazgeç</button>
        <button
          type="button"
          onClick={() => onApply(values.filter((v) => off.has(v.text)).flatMap((v) => v.rows))}
          className="h-8 rounded-control bg-ink px-3.5 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 pointer-coarse:h-10"
        >
          Uygula
        </button>
      </div>
    </div>
  );
}

function TBtn({
  onClick, title, active, stop, children,
}: { onClick: () => void; title: string; active?: boolean; stop?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      /* preventDefault: düğme odağı ızgaradan ALMASIN — kalın yapıp yazmaya
         devam edilebilsin (yoksa sonraki tuşlar boşa gidiyordu). */
      onMouseDown={(e) => { e.preventDefault(); if (stop) e.stopPropagation(); }}
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={cn(
        /* Eşit kare (32px) — araç çubuğunda ikonlar bir hizada dursun;
           `tap-target` telefonda görünmez 40px hedef verir. */
        "tap-target inline-flex h-8 min-w-8 items-center justify-center rounded-control px-1.5 transition-colors duration-150 active:scale-[0.97]",
        active ? "bg-brand-soft text-brand-strong" : "text-muted hover:bg-surface-muted hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-0.5 h-5 w-px shrink-0 bg-line" />;
