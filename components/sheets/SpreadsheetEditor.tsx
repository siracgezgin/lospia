"use client";

/**
 * Hesap tablosu düzenleyici — Excel'in kendisi gibi.
 *
 * Aslı Hanım (2026-08-24): "Sheets kısmını tamamen Excel gibi yapalım."
 * Sıraç (2026-12-26): "Excel formatının birebir aynısı, ekranı tamamen büyük,
 * kusursuz."
 *
 * NEDEN KÜTÜPHANE DEĞİL: panelin hızı yeni düzeltilmişti; sırf bu ekran için
 * ~1MB'lık bir paket taşımak mantıksızdı (kullanıcı kararı).
 *
 * MİMARİ
 *  • Tek doğruluk kaynağı `wb` (çok sayfalı kitap, lib/sheets/model). Olay
 *    işleyicileri `wbRef` / `selRef` / `editingRef` okur: ikisi HER YAZMADA
 *    birlikte güncellenir, arka arkaya iki komut eski hâli görmez.
 *  • Etkin sayfa her değiştiğinde bir kez hesaplanır (lib/sheets/formula).
 *  • ÇİZİM DÖRT BÖLGE: gövde + dondurulmuş satırlar + dondurulmuş sütunlar +
 *    köşe. Dördü aynı koordinatı kullanır; dondurulanlar sıfır boyutlu
 *    yapışkan çapalara asılıdır. Bölgeler (`GridLayers.Region`) yalnız içerik
 *    ya da görünen aralık değişince çizilir; seçim, çerçeveler ve düzenleme
 *    kutusu üstlerinde ayrı katmandır.
 *  • FARE → HÜCRE koordinattan hesaplanır (`cellAt`), DOM'dan değil: boş
 *    hücrenin kutusu yoktur.
 *  • Yakınlaştırma CSS `zoom`'dur; mantıksal ölçüler değişmez, yalnız kaydırma
 *    ve fare değerleri `z`ye bölünür.
 *  • Geri al/ileri al: kitap anlık görüntüsü + seçim yığını.
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronUp, ListFilter, Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useKeyLabel } from "@/lib/utils/use-key-label";
import { useConfirm } from "@/components/ui/useConfirm";
import { Overlay } from "@/components/ui/Overlay";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { OfficeStatusBar, OfficeZoom } from "@/components/office/Office";
import { signSheetImages } from "@/lib/actions/sheet-images";
import {
  MAX_COLS, MAX_ROWS,
  activeSheet, colIndex, colName, colWidth, dataBlock, deleteCols, deleteRows, emptySheet, emptyWorkbook, getCell,
  insertCols, insertRows, key, mergeIndex, mergeKey, mergesOf, newSheetId, paddingOf, parseA1, reorderRows, roomy, rowHeight, setCell, styleIn,
  toA1, uniqueSheetName, usedExtent, withCells, withSheet, withoutPadding,
  type BorderSide, type Cell, type CellStyle, type MergeRect, type NumberFormat, type Sheet, type WorkbookSnapshot,
} from "@/lib/sheets/model";
import { evaluateSheet, isError, parseNumber, shiftFormula, type Scalar } from "@/lib/sheets/formula";
import { formatValue } from "@/lib/sheets/format";
import { DEFAULT_FONT, DEFAULT_PT, SIZE_CHOICES, linePx } from "@/lib/sheets/fonts";
import { CELL_PAD, fitColWidth, fitRowHeights, fontsEpoch, fontsEpochOnServer, subscribeFontsReady, textWidth } from "@/lib/sheets/autofit";
import { canPoint, cycleAbsolute, functionAt, rangeText, refsOf, suggest, wordAt } from "@/lib/sheets/refs";
import { readInput } from "@/lib/sheets/input";
import { gridToHtml, parseClipboardGrid, stylesFromHtml } from "@/lib/sheets/clipboard";
import { isImageFile, uploadSheetImage } from "@/lib/sheets/upload-image";
import { ImagePicker } from "./ImagePicker";
import { FilterPanel } from "./FilterPanel";
import { Region, textCss } from "./GridLayers";
import { MItem, MSep, Pop } from "./RibbonMenu";
import { SheetRibbon, type BorderKind, type ClearKind, type MergeKind, type PasteMode, type Pen, type RibbonTab, type SheetCommands, type SumKind } from "./SheetRibbon";
import { SheetTabs, type TabCommands } from "./SheetTabs";

export interface SheetEditorApi {
  getSnapshot: () => WorkbookSnapshot;
}

interface Props {
  initialSnapshot: WorkbookSnapshot | null;
  readOnly?: boolean;
  onReady: (_api: SheetEditorApi) => void;
  onDirty?: () => void;
}

/** r1/c1 = çıpa (etkin hücre), r2/c2 = seçimin ucu. */
type Sel = { r1: number; c1: number; r2: number; c2: number };
/** `quick`: düzenleme YAZARAK başladı (çift tık/F2 değil) — Excel'deki gibi ok
 *  tuşları imleci değil hücreyi yürütür. `from`: yazının yapıldığı yer. */
type EditState = { r: number; c: number; draft: string; quick?: boolean; from: "cell" | "fx" };
type FilterState = {
  sheetId: string; rows: number;
  /** Okların durduğu başlık satırı ve süzülen aralık. */
  head: number; r1: number; r2: number; c1: number; c2: number;
  /** Sütun → gizlenen değerler. */
  off: Record<number, string[]>;
  hidden: Set<number>;
};
type Clip = {
  text: string; sheetId: string; rows: number[]; cols: number[]; cut: boolean;
  cells: (Cell | undefined)[][]; values: Scalar[][]; merges: MergeRect[];
};

const HEAD_H = 24;
const GUTTER_W = 46;
const GREEN = "#107c41";
const REF_COLORS = ["#2f6fd6", "#c8342b", "#7a3bed", "#0f8a5f", "#c4570d", "#b0247a", "#0b7285"];
/** Görünen alanın dışında hazır tutulan pay (px) — kaydırırken boşluk görünmesin. */
const OVER = 260;
/** Bundan geniş bir seçimde (⌘A gibi) biçim yalnız DOLU hücrelere yazılır. */
const WIDE_SELECTION = 20_000;
const DBL_MS = 600;
const FILTER_BLOCKS = "Filtre açıkken yapılamaz — önce filtreyi kaldırın";
const LETTER: Record<BorderSide, BorderSide> = { t: "b", b: "t", l: "r", r: "l" };

const norm = (s: Sel): Sel => ({
  r1: Math.min(s.r1, s.r2), c1: Math.min(s.c1, s.c2), r2: Math.max(s.r1, s.r2), c2: Math.max(s.c1, s.c2),
});
/** Seçim bir birleşmeye değiyorsa birleşmenin tamamını kapsar. */
function expand(n: Sel, merges: MergeRect[]): Sel {
  let out = n;
  for (let again = true; again;) {
    again = false;
    for (const m of merges) {
      if (m.r2 < out.r1 || m.r1 > out.r2 || m.c2 < out.c1 || m.c1 > out.c2) continue;
      const next = { r1: Math.min(out.r1, m.r1), c1: Math.min(out.c1, m.c1), r2: Math.max(out.r2, m.r2), c2: Math.max(out.c2, m.c2) };
      if (next.r1 !== out.r1 || next.c1 !== out.c1 || next.r2 !== out.r2 || next.c2 !== out.c2) { out = next; again = true; }
    }
  }
  return out;
}
/** `pos[i] <= v < pos[i+1]` — sıfır boylu (gizli) satır/sütun hiç dönmez. */
function indexAt(pos: number[], v: number): number {
  let lo = 0, hi = pos.length - 2, out = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pos[mid] <= v) { out = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return out;
}
const hasContent = (cell: Cell | undefined) => !!cell && ((cell.v ?? "") !== "" || (cell.f ?? "") !== "");
const isUrl = (t: string) => /^(https?:\/\/|www\.)\S+$/i.test(t.trim());

/** Her çizimde yenilenen işlevleri DEĞİŞMEYEN bir nesne olarak verir: şerit ve
 *  sekmeler kaydırmada, yazarken yeniden çizilmesin. */
function useStable<T extends object>(impl: T): T {
  const ref = useRef(impl);
  useLayoutEffect(() => { ref.current = impl; });
  const call = useCallback((k: string, a: unknown[]) => (ref.current as Record<string, (..._a: unknown[]) => unknown>)[k](...a), []);
  const names = Object.keys(impl).join(",");
  return useMemo(() => Object.fromEntries(names.split(",").map((k) => [k, (...a: unknown[]) => call(k, a)])) as T, [names, call]);
}

const ZOOM_KEY = "af.sheet.zoom";
const readZoom = () => {
  try { const n = Number(window.localStorage.getItem(ZOOM_KEY)); return n >= 50 && n <= 200 ? n : 100; } catch { return 100; }
};
const noSub = () => () => {};

const RibbonM = memo(SheetRibbon);
const TabsM = memo(SheetTabs);

const ANTS_CSS = `
@keyframes af-ants{to{background-position:8px 0,-8px 100%,0 -8px,100% 8px}}
.af-ants{background-image:linear-gradient(90deg,${GREEN} 50%,#fff 50%),linear-gradient(90deg,${GREEN} 50%,#fff 50%),linear-gradient(0deg,${GREEN} 50%,#fff 50%),linear-gradient(0deg,${GREEN} 50%,#fff 50%);background-size:8px 2px,8px 2px,2px 8px,2px 8px;background-position:0 0,0 100%,0 0,100% 0;background-repeat:repeat-x,repeat-x,repeat-y,repeat-y;animation:af-ants .55s linear infinite}`;

export function SpreadsheetEditor({ initialSnapshot, readOnly = false, onReady, onDirty }: Props) {
  const { ask, dialog } = useConfirm();
  const keyLabel = useKeyLabel();

  // ── Durum ─────────────────────────────────────────────────────────────────
  const [opened] = useState(() => {
    const from = initialSnapshot ?? emptyWorkbook(), wide = roomy(from);
    return { wb: wide, pad: paddingOf(from, wide) };
  });
  const [wb, setWbState] = useState<WorkbookSnapshot>(opened.wb);
  const wbRef = useRef(wb);
  const putWb = useCallback((next: WorkbookSnapshot) => { wbRef.current = next; setWbState(next); }, []);
  const sheet = activeSheet(wb);
  const cur = () => activeSheet(wbRef.current);

  const [sel, setSelState] = useState<Sel>({ r1: 0, c1: 0, r2: 0, c2: 0 });
  const selRef = useRef(sel);
  /** Son tık — kendi çift tık sayacımız. Seçim başka yoldan değişince sıfırlanır. */
  const lastClick = useRef<{ r: number; c: number; t: number } | null>(null);
  const select = useCallback((next: Sel) => { selRef.current = next; lastClick.current = null; setSelState(next); }, []);

  const [editing, setEditingState] = useState<EditState | null>(null);
  const editingRef = useRef<EditState | null>(null);
  const setEditing = useCallback((next: EditState | null) => { editingRef.current = next; setEditingState(next); }, []);
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  /** Formüle son TIKLANARAK eklenen başvuru — yeniden tıklayınca yenilenir. */
  const pointRef = useRef<{ start: number; end: number; r: number; c: number; r2: number; c2: number } | null>(null);

  const [tab, setTab] = useState<RibbonTab>("giris");
  const [heads, setHeads] = useState(true);
  const [fx, setFx] = useState(true);
  const [fxTall, setFxTall] = useState(false);
  const [formulas, setFormulas] = useState(false);
  const [pen, setPen] = useState<Pen>({ line: "thin", color: "#000000" });
  const [painting, setPainting] = useState(false);
  const painterRef = useRef<(CellStyle | undefined)[][] | null>(null);
  const [mark, setMark] = useState<{ sheetId: string; range: Sel } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; kind: "cell" | "row" | "col" } | null>(null);
  const [filterPanel, setFilterPanel] = useState<{ c: number; x: number; y: number } | null>(null);
  const [fillTo, setFillTo] = useState<{ r: number; c: number } | null>(null);
  const [sizeTip, setSizeTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [link, setLink] = useState<{ url: string; text: string } | null>(null);
  const [nameBox, setNameBox] = useState<string | null>(null);
  const [hist, setHist] = useState({ undo: false, redo: false });

  const storedZoom = useSyncExternalStore(noSub, readZoom, () => 100);
  const [zoomNow, setZoomNow] = useState<number | null>(null);
  const zoom = zoomNow ?? storedZoom;
  const z = zoom / 100;

  /** Kısa bilgi (durum çubuğunda). */
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const fxRef = useRef<HTMLTextAreaElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const focusGrid = useCallback(() => { requestAnimationFrame(() => scrollRef.current?.focus({ preventScroll: true })); }, []);
  useEffect(() => { scrollRef.current?.focus({ preventScroll: true }); }, []);

  const onReadyRef = useRef(onReady);
  useEffect(() => { onReadyRef.current = onReady; }, [onReady]);
  useEffect(() => { onReadyRef.current({ getSnapshot: () => withoutPadding(wbRef.current, opened.pad) }); }, [opened]);

  // ── Süzgeç ────────────────────────────────────────────────────────────────
  /* Yalnız GÖRÜNÜM. Gizlenen satırlar kaydedilmez, tabloya yazılmaz. Satır
     sayısı değişince ya da başka sayfaya geçilince numaralar kayacağı için
     süzgeç KALKAR. */
  const [filter, setFilterState] = useState<FilterState | null>(null);
  const filterRef = useRef<FilterState | null>(null);
  const setFilter = useCallback((next: FilterState | null) => { filterRef.current = next; setFilterState(next); }, []);
  const liveFilter = filter && filter.sheetId === sheet.id && filter.rows === sheet.rows ? filter : null;
  const hidden = liveFilter && liveFilter.hidden.size > 0 ? liveFilter.hidden : null;
  const hiddenNow = () => {
    const f = filterRef.current, g = cur();
    return f && f.sheetId === g.id && f.rows === g.rows && f.hidden.size > 0 ? f.hidden : null;
  };

  // ── Hesap ve ölçü ─────────────────────────────────────────────────────────
  /* Hesaplama render sırasında çalışıyor: burada atılan bir istisna tüm ekranı
     beyaza çevirirdi. */
  const evaluated = useMemo(() => {
    try { return { values: evaluateSheet(wb, sheet), failed: false }; } catch { return { values: new Map<string, Scalar>(), failed: true }; }
  }, [wb, sheet]);
  const values = evaluated.values;
  const valuesRef = useRef(values);
  useLayoutEffect(() => { valuesRef.current = values; }, [values]);

  const epoch = useSyncExternalStore(subscribeFontsReady, fontsEpoch, fontsEpochOnServer);
  const shownText = useCallback((r: number, c: number, cell: Cell) => formatValue(values.get(key(r, c)) ?? "", styleIn(sheet, cell.s)), [values, sheet]);
  /* SATIR İÇERİĞE GÖRE UZAR (bkz. lib/sheets/autofit.ts). `epoch` bağımlılığı
     bilerek: yazı tipi inince ölçü yenilenir. */
  const fitted = useMemo(
    () => (epoch > 0 ? fitRowHeights(sheet, shownText) : new Map<number, number>()),
    [epoch, sheet, shownText],
  );

  const merges = sheet.merges;
  const { mergeList, mergeMap } = useMemo(() => {
    const g = { merges, rows: sheet.rows, cols: sheet.cols } as Sheet;
    return { mergeList: mergesOf(g), mergeMap: mergeIndex(g) };
  }, [merges, sheet.rows, sheet.cols]);

  const [view, setView] = useState({ w: 1200, h: 700 });
  const [scroll, setScroll] = useState({ top: 0, left: 0 });

  const geo = useMemo(() => {
    const tops = new Array<number>(sheet.rows + 1), lefts = new Array<number>(sheet.cols + 1);
    let y = 0;
    for (let r = 0; r < sheet.rows; r++) {
      tops[r] = y;
      const base = rowHeight(sheet, r);
      y += hidden?.has(r) || base === 0 ? 0 : Math.max(base, fitted.get(r) ?? 0);
    }
    tops[sheet.rows] = y;
    let x = 0;
    for (let c = 0; c < sheet.cols; c++) { lefts[c] = x; x += colWidth(sheet, c); }
    lefts[sheet.cols] = x;
    return { tops, lefts, totalH: y, totalW: x };
  }, [sheet, fitted, hidden]);
  const { tops, lefts, totalH, totalW } = geo;
  const headH = heads ? HEAD_H : 0, gutW = heads ? GUTTER_W : 0;

  /* DONDURMA. Dondurulan kısım ekranın %60'ını geçerse yok sayılır — yoksa
     veri hiç görünmez (küçük telefonda 7 satırlık başlık). */
  const fr = (() => { const n = Math.min(sheet.frozen ?? 0, sheet.rows); return n > 0 && tops[n] <= (view.h / z) * 0.6 ? n : 0; })();
  const fc = (() => { const n = Math.min(sheet.frozenC ?? 0, sheet.cols); return n > 0 && lefts[n] <= (view.w / z) * 0.6 ? n : 0; })();
  const frozenH = tops[fr], frozenW = lefts[fc];

  const live = useRef({ tops, lefts, fr, fc, frozenH, frozenW, headH, gutW, z, mergeList, mergeMap });
  useLayoutEffect(() => { live.current = { tops, lefts, fr, fc, frozenH, frozenW, headH, gutW, z, mergeList, mergeMap }; });

  const range = useMemo(() => expand(norm(sel), mergeList), [sel, mergeList]);
  const rangeNow = useCallback(() => expand(norm(selRef.current), live.current.mergeList), []);
  const active = { r: sel.r1, c: sel.c1 };

  // ── Kaydırma ve pencere ───────────────────────────────────────────────────
  const rafRef = useRef<number | null>(null);
  const logical = useRef({ top: 0, left: 0 });
  const onScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const el = scrollRef.current;
      if (!el) return;
      const k = live.current.z;
      logical.current = { top: el.scrollTop / k, left: el.scrollLeft / k };
      setScroll((p) => (p.top === el.scrollTop && p.left === el.scrollLeft ? p : { top: el.scrollTop, left: el.scrollLeft }));
      /* SAYFA BİTMEZ: sona yaklaşınca satır ve sütun eklenir (Excel gibi).
         Yalnız sayı büyür; geri al yığınına girmez, kayıt tetiklemez. */
      const g = activeSheet(wbRef.current);
      const moreR = el.scrollTop + el.clientHeight > el.scrollHeight - 300 && el.scrollTop > 0 && g.rows < MAX_ROWS && !filterRef.current;
      const moreC = el.scrollLeft + el.clientWidth > el.scrollWidth - 200 && el.scrollLeft > 0 && g.cols < MAX_COLS;
      if (moreR || moreC) {
        putWb(withSheet(wbRef.current, wbRef.current.active, {
          ...g, rows: moreR ? Math.min(MAX_ROWS, g.rows + 100) : g.rows, cols: moreC ? Math.min(MAX_COLS, g.cols + 10) : g.cols,
        }));
      }
    });
  }, [putWb]);
  useEffect(() => () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); }, []);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setView((p) => (p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  const setZoom = useCallback((v: number) => {
    const n = Math.min(200, Math.max(50, Math.round(v)));
    setZoomNow(n);
    try { window.localStorage.setItem(ZOOM_KEY, String(n)); } catch { /* tercih yalnız bu oturumda yaşar */ }
  }, []);
  /* Yakınlaşınca aynı hücreler ekranda kalsın. */
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = logical.current.top * z;
    el.scrollLeft = logical.current.left * z;
  }, [z]);
  /* Dokunmatik yüzeyde sıkıştırma ve Ctrl + tekerlek. Tarayıcının kendi
     yakınlaştırması bütün ekranı büyütürdü; dinleyici `passive: false` ister. */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(live.current.z * 100 - e.deltaY * (Math.abs(e.deltaY) < 10 ? 1.5 : 0.2));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setZoom]);

  const vh = view.h / z - headH, vw = view.w / z - gutW;
  const sTop = scroll.top / z, sLeft = scroll.left / z;
  /* Dörderli basamak: küçük kaydırmada bölge hiç yeniden çizilmez. */
  const r1 = Math.max(fr, Math.floor(indexAt(tops, sTop + frozenH - OVER) / 4) * 4);
  const r2 = Math.min(sheet.rows - 1, Math.ceil((indexAt(tops, sTop + vh + OVER) + 1) / 4) * 4);
  /* Soldan taşan uzun metin için geriye birkaç sütun. */
  const c1 = Math.max(fc, indexAt(lefts, sLeft + frozenW - OVER) - 8);
  const c2 = Math.min(sheet.cols - 1, indexAt(lefts, sLeft + vw + OVER) + 1);

  /** Hücreyi görünür alana kaydırır (seçime dokunmaz). */
  const reveal = useCallback((r: number, c: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const g = live.current;
    const m = g.mergeMap.get(key(r, c));
    const top = g.tops[r], bottom = g.tops[(m ? Math.min(m.r2, r + 3) : r) + 1], left = g.lefts[c], right = g.lefts[(m ? Math.min(m.c2, c + 3) : c) + 1];
    const viewH = el.clientHeight / g.z - g.headH, viewW = el.clientWidth / g.z - g.gutW;
    let t = el.scrollTop / g.z, l = el.scrollLeft / g.z;
    if (r >= g.fr) {
      if (top < t + g.frozenH) t = top - g.frozenH;
      else if (bottom > t + viewH) t = Math.min(top - g.frozenH, bottom - viewH);
    }
    if (c >= g.fc) {
      if (left < l + g.frozenW) l = left - g.frozenW;
      else if (right > l + viewW) l = Math.min(left - g.frozenW, right - viewW);
    }
    if (Math.abs(t * g.z - el.scrollTop) > 0.5) el.scrollTop = t * g.z;
    if (Math.abs(l * g.z - el.scrollLeft) > 0.5) el.scrollLeft = l * g.z;
  }, []);

  /** Ekran noktası → hücre. `clamp`: dışarıdaysa en yakın hücre (sürüklerken). */
  const cellAt = useCallback((x: number, y: number, clamp = false): { r: number; c: number } | null => {
    const el = scrollRef.current;
    if (!el) return null;
    const g = live.current;
    const b = el.getBoundingClientRect();
    let vx = x - b.left, vy = y - b.top;
    if (!clamp && (vx < g.gutW * g.z || vy < g.headH * g.z || vx >= el.clientWidth || vy >= el.clientHeight)) return null;
    vx = Math.max(g.gutW * g.z, Math.min(el.clientWidth - 1, vx)) / g.z - g.gutW;
    vy = Math.max(g.headH * g.z, Math.min(el.clientHeight - 1, vy)) / g.z - g.headH;
    const px = vx < g.frozenW ? vx : vx + el.scrollLeft / g.z;
    const py = vy < g.frozenH ? vy : vy + el.scrollTop / g.z;
    return { r: indexAt(g.tops, Math.min(py, g.tops[g.tops.length - 1] - 1)), c: indexAt(g.lefts, Math.min(px, g.lefts[g.lefts.length - 1] - 1)) };
  }, []);

  // ── Geri al ───────────────────────────────────────────────────────────────
  /** KES'TEN VAZGEÇMEK (Esc ya da araya giren bir düzenleme): sonraki
   *  yapıştırma kopya olur, kaynak artık boşaltılmaz (Excel). */
  const dropCut = () => { if (clipRef.current?.cut) clipRef.current = { ...clipRef.current, cut: false }; };
  type Step = { wb: WorkbookSnapshot; sel: Sel };
  const undoStack = useRef<Step[]>([]);
  const redoStack = useRef<Step[]>([]);
  const syncHist = () => setHist({ undo: undoStack.current.length > 0, redo: redoStack.current.length > 0 });
  const commitWb = (next: WorkbookSnapshot) => {
    if (readOnly) return;
    undoStack.current.push({ wb: wbRef.current, sel: selRef.current });
    if (undoStack.current.length > 100) undoStack.current.shift();
    redoStack.current = [];
    putWb(next);
    dropCut();
    setMark(null);
    syncHist();
    onDirty?.();
  };
  const commit = (next: Sheet) => { if (next !== cur()) commitWb(withSheet(wbRef.current, wbRef.current.active, next)); };
  const travel = (from: React.RefObject<Step[]>, to: React.RefObject<Step[]>) => {
    const s = from.current.pop();
    if (!s || readOnly) return;
    to.current.push({ wb: wbRef.current, sel: selRef.current });
    putWb(s.wb);
    select(s.sel);
    dropCut();
    setMark(null);
    syncHist();
    onDirty?.();
    requestAnimationFrame(() => reveal(s.sel.r1, s.sel.c1));
  };

  // ── Hücre yazma ───────────────────────────────────────────────────────────
  const writeCell = (g: Sheet, r: number, c: number, raw: string): Sheet => {
    const prev = getCell(g, r, c);
    const t = raw.trim();
    const isFormula = t.startsWith("=") && t.length > 1;
    /* Kesme işareti (') Excel'de "bu metindir" demektir: '0532 → 0532. */
    const forced = raw.startsWith("'");
    const asText = forced || prev?.s?.n === "text";
    const typed = isFormula || asText ? { v: forced ? raw.slice(1) : raw } : readInput(raw);
    let s = prev?.s;
    if (forced) s = { ...(s ?? {}), n: "text", nf: undefined };
    else if ("s" in typed && typed.s && (!s?.n || s.n === "auto")) s = { ...(s ?? {}), ...typed.s };
    let v = typed.v;
    /* Yüzde biçimli hücreye 20 yazmak %20'dir (0,2 de %20'dir). */
    if (s?.n === "percent" && !isFormula && v === raw) {
      const n = parseNumber(raw);
      if (n !== null && Math.abs(n) >= 1) v = String(Number((n / 100).toFixed(10)));
    }
    const href = isUrl(raw) ? (/^www\./i.test(t) ? `https://${t}` : t) : raw !== "" ? prev?.href : undefined;
    return setCell(g, r, c, {
      ...(s ? { s } : {}),
      ...(prev?.img ? { img: prev.img } : {}),
      ...(href ? { href } : {}),
      ...(isFormula ? { f: t } : v !== "" ? { v } : {}),
    });
  };

  // ── Gezinme ───────────────────────────────────────────────────────────────
  /** Tab'la sağa giderken Enter başlanan sütuna döner (Excel). */
  const tabCol = useRef<number | null>(null);
  const goTo = (r: number, c: number) => {
    const m = live.current.mergeMap.get(key(r, c));
    const at = m ? { r: m.r1, c: m.c1 } : { r, c };
    select({ r1: at.r, c1: at.c, r2: at.r, c2: at.c });
    reveal(at.r, at.c);
  };
  /** Bir yöndeki sonraki GÖRÜNEN hücre; birleşmenin tamamını atlar. */
  const stepFrom = (r: number, c: number, dr: number, dc: number) => {
    const g = live.current;
    const m = g.mergeMap.get(key(r, c));
    let rr = dr > 0 ? (m ? m.r2 : r) + 1 : dr < 0 ? (m ? m.r1 : r) - 1 : r;
    let cc = dc > 0 ? (m ? m.c2 : c) + 1 : dc < 0 ? (m ? m.c1 : c) - 1 : c;
    const rows = g.tops.length - 1, cols = g.lefts.length - 1;
    while (dr && rr >= 0 && rr < rows && g.tops[rr + 1] === g.tops[rr]) rr += dr;
    while (dc && cc >= 0 && cc < cols && g.lefts[cc + 1] === g.lefts[cc]) cc += dc;
    if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) return { r, c };
    return { r: rr, c: cc };
  };
  const extendTo = (r: number, c: number) => {
    select({ ...selRef.current, r2: r, c2: c });
    reveal(r, c);
  };

  const startEdit = (r0: number, c0: number, initial?: string, from: EditState["from"] = "cell") => {
    if (readOnly) return;
    /* Birleşik hücrenin gizli parçası düzenlenemez: düzenleme ÇAPADA açılır. */
    const m = live.current.mergeMap.get(key(r0, c0));
    const r = m ? m.r1 : r0, c = m ? m.c1 : c0;
    const cell = getCell(cur(), r, c);
    if (selRef.current.r1 !== r || selRef.current.c1 !== c) select({ r1: r, c1: c, r2: r, c2: c });
    reveal(r, c);
    const draft = initial ?? cell?.f ?? cell?.v ?? "";
    pointRef.current = null;
    setPick(0);
    setCaret(draft.length);
    setEditing({ r, c, draft, quick: initial !== undefined && initial.length <= 1, from });
  };

  /* Kutu AÇILDIĞINDA odaklanır ve imleç SONA gider; sonraki tuşlarda imlece
     dokunulmaz (metnin ortasında düzeltme yapılabilsin). */
  const editKey = editing ? key(editing.r, editing.c) : null;
  useEffect(() => {
    if (!editKey || document.activeElement === fxRef.current) return;
    const el = editRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editKey]);

  /**
   * Düzenlemeyi kapatır. `refocus`: KLAVYEYLE kapandıysa odak ızgaraya döner —
   * yoksa odak <body>'ye düşüyor ve sonraki her tuş boşa gidiyordu ("Excel
   * rahatlığında çalışamıyoruz"un asıl nedeni buydu).
   */
  const stopEdit = (save: boolean, move?: "down" | "right" | "up" | "left", refocus = false) => {
    const e = editingRef.current;
    if (!e) return;
    setEditing(null);
    pointRef.current = null;
    if (refocus) scrollRef.current?.focus({ preventScroll: true });
    /* DEĞİŞMEDİYSE yazma: fx çubuğuna tıklayıp başka yere geçmek de buradan
       geçiyor; geri-al yığınına boş adım, kayda boş istek düşmesin. */
    const g = cur();
    const old = getCell(g, e.r, e.c);
    if (save && e.draft !== (old?.f ?? old?.v ?? "")) {
      /* "=TOPLA(A1:A5" — kapanmamış parantezi Excel de kendisi kapatır. */
      let draft = e.draft;
      if (draft.startsWith("=")) {
        const bare = draft.replace(/"[^"]*"/g, "");
        const open = (bare.match(/\(/g)?.length ?? 0) - (bare.match(/\)/g)?.length ?? 0);
        if (open > 0) draft += ")".repeat(open);
      }
      commit(writeCell(g, e.r, e.c, draft));
    }
    if (!move) return;
    if (move === "right" || move === "left") {
      if (move === "right") tabCol.current ??= e.c;
      const n = stepFrom(e.r, e.c, 0, move === "right" ? 1 : -1);
      goTo(n.r, n.c);
      return;
    }
    const n = stepFrom(e.r, e.c, move === "down" ? 1 : -1, 0);
    goTo(n.r, move === "down" && tabCol.current !== null ? tabCol.current : n.c);
    tabCol.current = null;
  };

  /* Kutunun boyu metne göre — çok satırlı hücre tek satıra sıkışmasın. */
  const editDraft = editing?.draft;
  useLayoutEffect(() => {
    const el = editRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [editDraft, editKey]);

  // ── Formül yazarken: tıkla ekle, öneri ────────────────────────────────────
  const editorEl = () => (document.activeElement === fxRef.current ? fxRef.current : editRef.current);
  const setDraft = (draft: string, at: number) => {
    const e = editingRef.current;
    if (!e) return;
    setEditing({ ...e, draft });
    setCaret(at);
    requestAnimationFrame(() => { const el = editorEl(); el?.focus({ preventScroll: true }); el?.setSelectionRange(at, at); });
  };
  const insertText = (t: string, back = 0) => {
    const e = editingRef.current, el = editorEl();
    if (!e || !el) return;
    const a = el.selectionStart, b = el.selectionEnd;
    pointRef.current = null;
    setDraft(e.draft.slice(0, a) + t + e.draft.slice(b), a + t.length - back);
  };
  const mayPoint = () => {
    const e = editingRef.current;
    if (!e || !e.draft.startsWith("=")) return false;
    return !!pointRef.current || canPoint(e.draft, editorEl()?.selectionStart ?? e.draft.length);
  };
  const pointAt = (r: number, c: number, r2 = r, c2 = c) => {
    const e = editingRef.current;
    if (!e) return;
    const at = editorEl()?.selectionStart ?? e.draft.length;
    const p = pointRef.current ?? { start: at, end: editorEl()?.selectionEnd ?? at };
    const t = rangeText(r, c, r2, c2);
    pointRef.current = { start: p.start, end: p.start + t.length, r, c, r2, c2 };
    setDraft(e.draft.slice(0, p.start) + t + e.draft.slice(p.end), p.start + t.length);
  };
  const word = editing && !pointRef.current ? wordAt(editing.draft, caret) : null;
  const options = word ? suggest(word.word).filter((f) => f.name !== word.word.toLocaleUpperCase("tr")) : [];
  const hintFn = editing && options.length === 0 ? functionAt(editing.draft, caret) : null;
  const acceptOption = (i: number) => {
    const e = editingRef.current, f = options[i];
    if (!e || !f || !word) return;
    const closed = f.sample.endsWith("()");
    const t = closed ? f.sample : `${f.name}(`;
    setPick(0);
    setDraft(e.draft.slice(0, word.start) + t + e.draft.slice(caret), word.start + t.length);
  };

  /** Hücre kutusu ve formül çubuğunun ortak tuşları. */
  const onEditKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const st = editingRef.current;
    if (!st) return;
    const el = e.currentTarget;
    if (options.length > 0 && (e.key === "Tab" || e.key === "ArrowDown" || e.key === "ArrowUp" || (e.key === "Enter" && pick > 0))) {
      e.preventDefault();
      if (e.key === "Tab" || e.key === "Enter") acceptOption(pick);
      else setPick((p) => (p + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
      return;
    }
    if (e.key === "Enter" && (e.altKey || e.metaKey || e.ctrlKey)) { e.preventDefault(); insertText("\n"); return; }
    if (e.key === "Enter") { e.preventDefault(); stopEdit(true, e.shiftKey ? "up" : "down", true); return; }
    if (e.key === "Tab") { e.preventDefault(); stopEdit(true, e.shiftKey ? "left" : "right", true); return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopEdit(false, undefined, true); return; }
    if (e.key === "F4") {
      const next = cycleAbsolute(st.draft, el.selectionStart);
      if (next) { e.preventDefault(); setDraft(next.draft, next.caret); }
      return;
    }
    if (e.key.startsWith("Arrow") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key as "ArrowUp"] as [number, number];
      /* Formülde işleçten sonra ok tuşu hücre SEÇER ("=" sonra yukarı → A1). */
      if (st.quick && mayPoint()) {
        e.preventDefault();
        const p = pointRef.current;
        if (p && e.shiftKey) { const n = stepFrom(p.r2, p.c2, d[0], d[1]); pointAt(p.r, p.c, n.r, n.c); reveal(n.r, n.c); }
        else { const n = stepFrom(p?.r2 ?? st.r, p?.c2 ?? st.c, d[0], d[1]); pointAt(n.r, n.c); reveal(n.r, n.c); }
        return;
      }
      if (st.quick && !st.draft.startsWith("=") && st.from === "cell") {
        e.preventDefault();
        stopEdit(true, ({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" } as const)[e.key as "ArrowUp"], true);
        tabCol.current = null;
      }
    }
  };
  const onEditChange = (e: React.ChangeEvent<HTMLTextAreaElement>, from: EditState["from"]) => {
    const st = editingRef.current;
    pointRef.current = null;
    setPick(0);
    setCaret(e.target.selectionStart);
    if (st) setEditing({ ...st, draft: e.target.value, from });
    else setEditing({ r: selRef.current.r1, c: selRef.current.c1, draft: e.target.value, from });
  };
  const onEditBlur = (e: React.FocusEvent) => {
    /* Hücre kutusu ↔ formül çubuğu arasında geçiş düzenlemeyi bitirmez. */
    if (e.relatedTarget === fxRef.current || e.relatedTarget === editRef.current) return;
    stopEdit(true);
  };

  // ── Biçim ─────────────────────────────────────────────────────────────────
  /** Aralıktaki hücreleri dönüştürür; çok geniş seçimde yalnız dolu olanları. */
  const mapCells = (g: Sheet, n: Sel, fn: (_cell: Cell | undefined, _r: number, _c: number) => Cell | undefined): Sheet =>
    withCells(g, (put) => {
      const hid = hiddenNow();
      const wide = (n.r2 - n.r1 + 1) * (n.c2 - n.c1 + 1) > WIDE_SELECTION;
      if (wide) {
        for (const k of Object.keys(g.cells)) {
          const sep = k.indexOf(":");
          const r = Number(k.slice(0, sep)), c = Number(k.slice(sep + 1));
          if (r < n.r1 || r > n.r2 || c < n.c1 || c > n.c2 || hid?.has(r)) continue;
          put(r, c, fn(g.cells[k], r, c));
        }
        return;
      }
      for (let r = n.r1; r <= n.r2; r++) {
        if (hid?.has(r)) continue;
        for (let c = n.c1; c <= n.c2; c++) put(r, c, fn(getCell(g, r, c), r, c));
      }
    });
  const cleanStyle = (g: Sheet, s: CellStyle): CellStyle | undefined => {
    const out = { ...s };
    for (const k of Object.keys(out) as (keyof CellStyle)[]) if (out[k] === undefined || out[k] === false || out[k] === "") delete out[k];
    if (out.ind === 0) delete out.ind;
    if (out.ff === (g.ff ?? DEFAULT_FONT)) delete out.ff;
    if (out.fs === (g.fs ?? DEFAULT_PT)) delete out.fs;
    if (out.n === "auto") delete out.n;
    return Object.keys(out).length ? out : undefined;
  };
  const withStyle = (g: Sheet, cell: Cell | undefined, s: CellStyle): Cell => {
    const next: Cell = { ...(cell ?? {}) };
    const c = cleanStyle(g, s);
    if (c) next.s = c; else delete next.s;
    return next;
  };
  const applyStyle = (patch: Partial<CellStyle>) => {
    if (readOnly) return;
    const g = cur();
    commit(mapCells(g, rangeNow(), (cell) => withStyle(g, cell, { ...(cell?.s ?? {}), ...patch })));
  };
  const activeStyle = useMemo(() => styleIn(sheet, getCell(sheet, sel.r1, sel.c1)?.s) ?? {}, [sheet, sel.r1, sel.c1]);

  const stepSize = (dir: 1 | -1) => {
    const now = styleIn(cur(), getCell(cur(), selRef.current.r1, selRef.current.c1)?.s)?.fs ?? DEFAULT_PT;
    const next = dir > 0 ? SIZE_CHOICES.find((x) => x > now) : [...SIZE_CHOICES].reverse().find((x) => x < now);
    if (next) applyStyle({ fs: next });
  };

  /** Kenarlık — seçimin tamamına; ortak kenar komşudan da silinir. */
  const border = (kind: BorderKind) => {
    if (readOnly) return;
    const g = cur(), n = rangeNow();
    const spec = kind === "thick" ? `medium ${pen.color}` : kind === "double" ? `double ${pen.color}` : `${pen.line} ${pen.color}`;
    const sidesFor = (r: number, c: number): BorderSide[] => {
      const edge: Record<BorderSide, boolean> = { t: r === n.r1, b: r === n.r2, l: c === n.c1, r: c === n.c2 };
      const all: BorderSide[] = ["t", "l", "b", "r"];
      switch (kind) {
        case "all": return all;
        case "out": case "thick": return all.filter((x) => edge[x]);
        case "double": return edge.b ? ["b"] : [];
        case "tb": return (["t", "b"] as BorderSide[]).filter((x) => edge[x]);
        case "none": return [];
        default: return edge[kind] ? [kind] : [];
      }
    };
    const set = (cell: Cell | undefined, add: BorderSide[], drop: BorderSide[]): Cell => {
      const s = cell?.s ?? {};
      const bs = { ...(s.bs ?? {}) };
      let bd = [...(s.bd ?? "")].filter((x) => !drop.includes(x as BorderSide));
      drop.forEach((x) => delete bs[x]);
      add.forEach((x) => { bs[x] = spec; if (!bd.includes(x)) bd = [...bd, x]; });
      return withStyle(g, cell, { ...s, bd: bd.join(""), bs: Object.keys(bs).length ? bs : undefined });
    };
    let next = mapCells(g, n, (cell, r, c) => {
      /* Birleşik alanda çerçeveyi çapa taşır. */
      const m = live.current.mergeMap.get(key(r, c));
      if (m && (m.r1 !== r || m.c1 !== c)) return cell;
      const add = m ? [...new Set([...sidesFor(m.r1, m.c1), ...sidesFor(m.r2, m.c2)])] : sidesFor(r, c);
      return set(cell, add, kind === "none" ? ["t", "l", "b", "r"] : []);
    });
    if (kind === "none") {
      const ring: [number, number, BorderSide][] = [];
      for (let r = n.r1; r <= n.r2; r++) ring.push([r, n.c1 - 1, LETTER.l], [r, n.c2 + 1, LETTER.r]);
      for (let c = n.c1; c <= n.c2; c++) ring.push([n.r1 - 1, c, LETTER.t], [n.r2 + 1, c, LETTER.b]);
      next = withCells(next, (put) => {
        for (const [r, c, side] of ring) {
          const cell = getCell(next, r, c);
          if (r >= 0 && c >= 0 && cell?.s?.bd?.includes(side)) put(r, c, set(cell, [], [side]));
        }
      });
    }
    commit(next);
  };

  const merge = (kind: MergeKind) => {
    if (readOnly) return;
    if (hiddenNow()) { setNotice(FILTER_BLOCKS); return; }
    const g = cur(), n = rangeNow();
    const touching = mergesOf(g).filter((m) => !(m.r2 < n.r1 || m.r1 > n.r2 || m.c2 < n.c1 || m.c1 > n.c2));
    const kept = (g.merges ?? []).filter((k) => !touching.some((m) => mergeKey(m) === k));
    if (kind === "split") { if (touching.length) commit({ ...g, merges: kept }); return; }
    if (n.r1 === n.r2 && n.c1 === n.c2) return;                     // tek hücre birleşmez
    const rects = kind === "across"
      ? (n.c1 === n.c2 ? [] : Array.from({ length: n.r2 - n.r1 + 1 }, (_, i) => ({ r1: n.r1 + i, c1: n.c1, r2: n.r1 + i, c2: n.c2 })))
      : [n];
    if (!rects.length) return;
    /* Kapsanan değerler SİLİNMEZ: hücreler çözülünce yerlerinde dururlar. */
    let next: Sheet = { ...g, merges: [...kept, ...rects.map(mergeKey)] };
    if (kind === "center") next = setCell(next, n.r1, n.c1, withStyle(g, getCell(next, n.r1, n.c1), { ...(getCell(next, n.r1, n.c1)?.s ?? {}), a: "c" }));
    commit(next);
    select({ r1: n.r1, c1: n.c1, r2: n.r1, c2: n.c1 });
  };

  const format = (n: NumberFormat, nf?: string) => {
    if (readOnly) return;
    const g = cur();
    const patch: Partial<CellStyle> = { n, nf, d: nf || n === "auto" || n === "date" || n === "text" ? undefined : n === "percent" ? 0 : 2 };
    commit(mapCells(g, rangeNow(), (cell) => {
      const next = withStyle(g, cell, { ...(cell?.s ?? {}), ...patch });
      /* Metin olarak durmuş "1.250,50" sayı biçimi istenince sayıya döner. */
      if (cell?.v && !cell.f && (n === "number" || n === "money" || n === "percent") && parseNumber(cell.v) === null) {
        const t = readInput(cell.v);
        if (t.s) next.v = t.v;
      }
      return next;
    }));
  };
  const decimals = (dir: 1 | -1) => {
    if (readOnly) return;
    const g = cur(), { r1: r, c1: c } = selRef.current;
    const st = styleIn(g, getCell(g, r, c)?.s);
    const shown = formatValue(valuesRef.current.get(key(r, c)) ?? "", st);
    const now = st?.d ?? /,(\d+)/.exec(shown)?.[1].length ?? 0;
    const step = (nf: string) => nf.split(";").map((sec) => {
      let done = false;
      return sec.replace(/("[^"]*"|\[[^\]]*\]|\\.)|([0#?][0#?,]*)(\.[0#?]+)?/g, (all, lit: string | undefined, int: string | undefined, dec: string | undefined) => {
        if (lit || done || !int) return all;
        done = true;
        const n = Math.max(0, Math.min(10, (dec ? dec.length - 1 : 0) + dir));
        return int + (n ? `.${"0".repeat(n)}` : "");
      });
    }).join(";");
    commit(mapCells(g, rangeNow(), (cell) => {
      const s = cell?.s ?? {};
      if (s.nf) return withStyle(g, cell, { ...s, nf: step(s.nf) });
      return withStyle(g, cell, { ...s, n: s.n && s.n !== "auto" ? s.n : "number", d: Math.max(0, Math.min(10, now + dir)) });
    }));
  };

  // ── Temizle ───────────────────────────────────────────────────────────────
  const clear = (kind: ClearKind) => {
    if (readOnly) return;
    const g = cur(), n = rangeNow();
    commit(withCells(g, (put) => {
      for (const k of Object.keys(g.cells)) {
        const sep = k.indexOf(":");
        const r = Number(k.slice(0, sep)), c = Number(k.slice(sep + 1));
        if (r < n.r1 || r > n.r2 || c < n.c1 || c > n.c2 || hiddenNow()?.has(r)) continue;
        const cell = g.cells[k];
        const next: Cell = { ...cell };
        if (kind === "all") { put(r, c, undefined); continue; }
        if (kind === "formats") delete next.s;
        if (kind === "links") delete next.href;
        if (kind === "images") delete next.img;
        /* Excel'de Delete yalnız içeriği siler; biçim ve üstte duran görsel
           kalır. Metni olmayan görsel hücresinde görselin kendisi silinir. */
        if (kind === "contents") {
          if (!hasContent(cell) && cell.img) delete next.img;
          delete next.v; delete next.f; delete next.href;
        }
        put(r, c, next);
      }
    }));
  };

  // ── Biçim boyacısı ────────────────────────────────────────────────────────
  const painter = () => {
    if (painterRef.current) { painterRef.current = null; setPainting(false); return; }
    const g = cur(), n = rangeNow();
    if ((n.r2 - n.r1 + 1) * (n.c2 - n.c1 + 1) > WIDE_SELECTION) return;
    painterRef.current = Array.from({ length: n.r2 - n.r1 + 1 }, (_, i) =>
      Array.from({ length: n.c2 - n.c1 + 1 }, (_x, j) => getCell(g, n.r1 + i, n.c1 + j)?.s));
    setPainting(true);
    setMark({ sheetId: g.id, range: n });
  };
  const paint = () => {
    const p = painterRef.current;
    if (!p) return;
    painterRef.current = null;
    setPainting(false);
    const g = cur();
    let n = rangeNow();
    /* Tek hücreye boyarken örneğin boyu kadar (Excel). */
    if (n.r1 === n.r2 && n.c1 === n.c2) n = { ...n, r2: Math.min(g.rows - 1, n.r1 + p.length - 1), c2: Math.min(g.cols - 1, n.c1 + p[0].length - 1) };
    commit(mapCells(g, n, (cell, r, c) => withStyle(g, cell, { ...(p[(r - n.r1) % p.length][(c - n.c1) % p[0].length] ?? {}) })));
    select(n);
  };

  // ── Pano ──────────────────────────────────────────────────────────────────
  const clipRef = useRef<Clip | null>(null);
  const buildClip = (cut: boolean): { text: string; html: string } => {
    const g = cur(), n = rangeNow(), hid = hiddenNow(), vals = valuesRef.current;
    /* Bütün sütun seçiliyken binlerce boş satır kopyalanmaz. */
    const used = usedExtent(g);
    const lastR = Math.max(n.r1, Math.min(n.r2, used.rows - 1)), lastC = Math.max(n.c1, Math.min(n.c2, used.cols - 1));
    const rows: number[] = [], cols: number[] = [];
    for (let r = n.r1; r <= lastR; r++) if (!hid?.has(r)) rows.push(r);
    for (let c = n.c1; c <= lastC; c++) cols.push(c);
    /* Satır sonu / sekme / baştaki tırnak içeren hücre Excel kuralıyla
       tırnağa alınır — yoksa çok satırlı hücre satırlara dağılır. */
    const quote = (t: string) => (/[\t\n]/.test(t) || t.startsWith('"') ? `"${t.replace(/"/g, '""')}"` : t);
    const shown = (r: number, c: number) => formatValue(vals.get(key(r, c)) ?? "", styleIn(g, getCell(g, r, c)?.s));
    const text = rows.map((r) => cols.map((c) => quote(shown(r, c))).join("\t")).join("\n");
    clipRef.current = {
      text, sheetId: g.id, rows, cols, cut,
      cells: rows.map((r) => cols.map((c) => getCell(g, r, c))),
      values: rows.map((r) => cols.map((c) => vals.get(key(r, c)) ?? "")),
      merges: hid ? [] : mergesOf(g).filter((m) => m.r1 >= n.r1 && m.r2 <= lastR && m.c1 >= n.c1 && m.c2 <= lastC),
    };
    setMark({ sheetId: g.id, range: { ...n, r2: lastR, c2: lastC } });
    return { text, html: rows.length * cols.length <= 20_000 ? gridToHtml(wbRef.current, g, rows, cols, vals) : "" };
  };
  /* SAHİPSİZ PROMISE YOK: yazma izin verilmediğinde REDDEDİLİR. */
  const writeClipboard = async (cut: boolean) => {
    const { text, html } = buildClip(cut);
    try {
      if (html && typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
      } else await navigator.clipboard.writeText(text);
    } catch {
      setMark(null);
      clipRef.current = null;
      setNotice(`Tarayıcı panoya yazamadı. ${keyLabel(cut ? "X" : "C")} kullanın.`);
    }
  };
  const onCopyCut = (e: React.ClipboardEvent, cut: boolean) => {
    if (editingRef.current || (cut && readOnly)) return;
    e.preventDefault();
    const { text, html } = buildClip(cut);
    e.clipboardData.setData("text/plain", text);
    if (html) e.clipboardData.setData("text/html", html);
  };

  const sameText = (a: string, b: string) => {
    const f = (t: string) => t.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    return f(a) === f(b);
  };

  /**
   * Yapıştırır. Panelin kendi kopyasıysa biçim, görsel, birleşme ve kayan
   * formüller gelir; dışarıdan gelen HTML tablosunun biçimi okunur; düz metin
   * hücrelere dağılır. Seçim kaynağın katıysa Excel gibi tekrarlanır.
   */
  const pasteText = (text: string, mode: PasteMode, html = "") => {
    if (readOnly) return;
    const own = clipRef.current && sameText(clipRef.current.text, text) ? clipRef.current : null;
    const styled = !own && html && mode !== "values" ? stylesFromHtml(html) : null;
    const grid = own ? own.cells.map((row) => row.map(() => "")) : parseClipboardGrid(text);
    const h = grid.length, w = Math.max(0, ...grid.map((r) => r.length));
    if (!h || !w) return;
    const n = rangeNow(), hid = hiddenNow();
    let g = cur();
    const selH = n.r2 - n.r1 + 1, selW = n.c2 - n.c1 + 1;
    const whole = selH >= g.rows || selW >= g.cols;
    const repR = !hid && !whole && selH > h && selH % h === 0 ? selH / h : 1, repC = !whole && selW > w && selW % w === 0 ? selW / w : 1;
    /* SÜZGEÇ AÇIKKEN yalnız GÖRÜNEN satırlara yazılır: bitişik yazmak gizli
       satırların üstüne sessizce yazardı. */
    const targets: number[] = [];
    if (hid) { for (let r = n.r1; targets.length < h && r < g.rows; r++) if (!hid.has(r)) targets.push(r); }
    else for (let i = 0; i < h * repR; i++) targets.push(n.r1 + i);
    const needR = (targets[targets.length - 1] ?? n.r1) + 1, needC = n.c1 + w * repC;
    if (needR > g.rows || needC > g.cols) g = { ...g, rows: Math.min(MAX_ROWS, Math.max(g.rows, needR)), cols: Math.min(MAX_COLS, Math.max(g.cols, needC)) };
    const base = g;
    /* KES + YAPIŞTIR = TAŞI. Kaynak ancak yapıştırınca boşalır; vazgeçen
       hiçbir şey kaybetmez. Formüller kaymaz (Excel). */
    const moving = own?.cut && mode === "all" ? own : null;
    const emptySource = (s: Sheet) => (moving ? withCells(s, (put) => moving.rows.forEach((r) => moving.cols.forEach((c) => put(r, c, undefined)))) : s);
    if (moving && moving.sheetId === base.id) {
      const gone = new Set(moving.merges.map(mergeKey));
      g = { ...emptySource(g), merges: (g.merges ?? []).filter((k) => !gone.has(k)) };
    }
    g = withCells(g, (put) => targets.forEach((r, i) => {
      if (r >= base.rows) return;
      for (let j = 0; j < w * repC; j++) {
        const c = n.c1 + j;
        if (c >= base.cols) return;
        const si = i % h, sj = j % w;
        const prev = getCell(base, r, c);
        if (own) {
          const src = own.cells[si][sj];
          if (mode === "formats") { put(r, c, withStyle(base, prev, { ...(src?.s ?? {}) })); continue; }
          if (mode === "values") {
            const v = own.values[si][sj];
            put(r, c, { ...(prev?.s ? { s: prev.s } : {}), ...(prev?.img ? { img: prev.img } : {}), ...(v !== "" ? { v: String(v) } : {}) });
            continue;
          }
          const f = src?.f ? (moving ? src.f : shiftFormula(src.f, r - own.rows[si], c - own.cols[sj])) : undefined;
          if (mode === "formulas") { put(r, c, { ...(prev?.s ? { s: prev.s } : {}), ...(f ? { f } : src?.v ? { v: src.v } : {}) }); continue; }
          put(r, c, src ? { ...src, ...(f ? { f } : {}) } : undefined);
          continue;
        }
        const raw = grid[si][sj] ?? "";
        const look = styled?.cells[si]?.[sj];
        if (mode === "formats") { if (styled) put(r, c, withStyle(base, prev, { ...(look?.s ?? {}) })); continue; }
        /* Çok satırlı metin "metni kaydır" ile gelir; yoksa tek satıra sıkışır. */
        const seed = setCell(base, r, c, { ...(styled ? (look?.s ? { s: look.s } : {}) : prev?.s ? { s: prev.s } : {}), ...(prev?.img ? { img: prev.img } : {}) });
        const cell = getCell(writeCell(seed, r, c, raw), r, c);
        put(r, c, cell ? { ...cell, ...(look?.href ? { href: look.href } : {}), ...(raw.includes("\n") ? { s: { ...(cell.s ?? {}), w: true } } : {}) } : undefined);
      }
    }));
    const rects = mode === "all" || mode === "formats" ? (own ? own.merges.map((m) => ({ r1: m.r1 - own.rows[0], c1: m.c1 - own.cols[0], r2: m.r2 - own.rows[0], c2: m.c2 - own.cols[0] })) : styled?.merges ?? []) : [];
    if (rects.length && !hid) {
      const add: string[] = [];
      for (let a = 0; a < repR; a++) for (let b = 0; b < repC; b++) for (const m of rects) {
        add.push(mergeKey({ r1: n.r1 + a * h + m.r1, c1: n.c1 + b * w + m.c1, r2: Math.min(g.rows - 1, n.r1 + a * h + m.r2), c2: Math.min(g.cols - 1, n.c1 + b * w + m.c2) }));
      }
      const area = { r1: n.r1, c1: n.c1, r2: needR - 1, c2: needC - 1 };
      const kept = mergesOf(g).filter((m) => m.r2 < area.r1 || m.r1 > area.r2 || m.c2 < area.c1 || m.c1 > area.c2).map(mergeKey);
      g = { ...g, merges: [...kept, ...add] };
    }
    let next = withSheet(wbRef.current, wbRef.current.active, g);
    if (moving && moving.sheetId !== base.id) next = { ...next, sheets: next.sheets.map((s) => (s.id === moving.sheetId ? emptySource(s) : s)) };
    commitWb(next);
    if (moving) clipRef.current = null;
    if (hid && targets.length < h) setNotice(`Filtre açık: ${h} satırın ${targets.length} tanesi yapıştırıldı`);
    select({ r1: n.r1, c1: n.c1, r2: Math.min(g.rows, needR) - 1, c2: Math.min(g.cols, needC) - 1 });
  };
  const paste = async (mode: PasteMode) => {
    try {
      let html = "";
      let text = "";
      if (navigator.clipboard.read) {
        for (const item of await navigator.clipboard.read()) {
          if (item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
          if (item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
          if (!text) {
            const type = item.types.find((t) => t.startsWith("image/"));
            if (type) { void uploadImages([new File([await item.getType(type)], `pano.${type.slice(6)}`, { type })]); return; }
          }
        }
      } else text = await navigator.clipboard.readText();
      if (text) pasteText(text, mode, html);
    } catch {
      /* Pano okunamıyor ama az önce panelde kopyalandıysa o yapıştırılır. */
      if (clipRef.current) pasteText(clipRef.current.text, mode);
      else setNotice(`Tarayıcı panoya erişemedi. Yapıştırmak için ${keyLabel("V")} kullanın.`);
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (editingRef.current || readOnly) return;
    const text = e.clipboardData.getData("text/plain");
    e.preventDefault();
    if (text) { pasteText(text, "all", e.clipboardData.getData("text/html")); return; }
    /* Metin yoksa panodaki GÖRSEL yapıştırılır. Metin varsa o önceliklidir:
       Excel hücre kopyalarken panoya hücrelerin RESMİNİ de koyar. */
    const files = [...e.clipboardData.files].filter(isImageFile);
    if (files.length) void uploadImages(files);
  };

  // ── Görseller ─────────────────────────────────────────────────────────────
  /* Elle eklenen görsel kısa satırda 3×N hücreye yayılır (tek hücrede küçücük
     kalıyordu — Sıraç, 2026-09-06); satır zaten yüksekse hücrenin içine oturur. */
  const putImages = (images: { id: string; name: string }[], at?: { r: number; c: number }) => {
    if (readOnly || !images.length) return;
    const g = cur();
    const r0 = at?.r ?? selRef.current.r1, c0 = at?.c ?? selRef.current.c1;
    const geoNow = live.current;
    if (images.length === 1) {
      const inCell = geoNow.tops[r0 + 1] - geoNow.tops[r0] >= 80;
      let cs = 1, rs = 1;
      if (!inCell) {
        const w = () => geoNow.lefts[Math.min(g.cols, c0 + cs)] - geoNow.lefts[c0], h = () => geoNow.tops[Math.min(g.rows, r0 + rs)] - geoNow.tops[r0];
        while (w() < 190 && c0 + cs < g.cols && cs < 20) cs++;
        while (h() < 190 && r0 + rs < g.rows && rs < 40) rs++;
      }
      commit(setCell(g, r0, c0, { ...(getCell(g, r0, c0) ?? {}), img: { id: images[0].id, name: images[0].name, cs, rs } }));
      return;
    }
    /* Birden çok görsel aynı sütunda aşağı doğru, her satıra bir tane; süzgeç
       açıkken yalnız GÖRÜNEN satırlara. */
    const hid = hiddenNow();
    const targets: number[] = [];
    for (let r = r0; targets.length < images.length && r < MAX_ROWS; r++) if (!hid?.has(r)) targets.push(r);
    const rows = hid ? g.rows : Math.min(MAX_ROWS, Math.max(g.rows, r0 + images.length));
    const rowH = { ...(g.rowH ?? {}) };
    targets.forEach((r) => { if (r < rows && rowHeight(g, r) < 120) rowH[r] = 120; });
    commit(withCells({ ...g, rows, rowH }, (put) => images.forEach((im, i) => {
      const r = targets[i];
      if (r !== undefined && r < rows) put(r, c0, { ...(getCell(g, r, c0) ?? {}), img: { id: im.id, name: im.name, cs: 1, rs: 1 } });
    })));
  };
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const uploadImages = async (files: File[], at?: { r: number; c: number }) => {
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
  };
  const imageSize = (delta: 1 | -1) => {
    const g = cur(), { r1: r, c1: c } = selRef.current, prev = getCell(g, r, c);
    if (readOnly || !prev?.img) return;
    commit(setCell(g, r, c, { ...prev, img: { ...prev.img, cs: Math.max(1, Math.min(20, (prev.img.cs ?? 1) + delta)), rs: Math.max(1, Math.min(40, (prev.img.rs ?? 1) + delta * (rowHeight(g, r) < 40 ? 3 : 1))) } }));
  };

  /* GÖRSEL ADRESLERİ YALNIZ GÖRÜNENLER İÇİN ÜRETİLİR (AFCOM'da 990 ürün
     fotoğrafı var; hepsini açılışta imzalamak ekranı donduruyordu). İstenen
     kimlik İSTEK anında işaretlenir; cevap hangi anda gelirse gelsin eklenir.
     İmza bir saatlik, tablo ise bütün gün açık kalabilir: eskiyen adres ekrana
     yeniden gelince (ya da fotoğraf açılamayınca) tazelenir. */
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const requestedRef = useRef<Map<string, number>>(new Map());
  const signFails = useRef(0);
  const [signRound, setSignRound] = useState(0);
  const visibleImages = useMemo(() => {
    const ids = new Set<string>();
    const scan = (a: number, b: number) => {
      for (let r = Math.max(0, a); r <= b; r++) for (let c = 0; c < sheet.cols; c++) { const id = sheet.cells[key(r, c)]?.img?.id; if (id) ids.add(id); }
    };
    scan(0, fr - 1);
    scan(r1, r2);
    return [...ids].sort().join(",");
  }, [sheet.cells, sheet.cols, fr, r1, r2]);
  useEffect(() => {
    const now = Date.now();
    const need = visibleImages ? visibleImages.split(",").filter((id) => now - (requestedRef.current.get(id) ?? 0) > 50 * 60_000) : [];
    if (need.length === 0) return;
    need.forEach((id) => requestedRef.current.set(id, now));
    (async () => {
      const res = await signSheetImages(need).catch(() => null);
      /* Başarısız istek İŞARETTEN DÜŞER ve birkaç kez yeniden denenir: geçici
         ağ hatası fotoğrafı oturum boyunca boş bırakmasın. */
      if (!res || "error" in res) {
        need.forEach((id) => requestedRef.current.delete(id));
        if (signFails.current++ < 6) window.setTimeout(() => setSignRound((n) => n + 1), 4000);
        return;
      }
      signFails.current = 0;
      setImageUrls((prev) => ({ ...prev, ...res.urls }));
    })();
  }, [visibleImages, signRound]);
  const onImageError = useCallback((e: React.SyntheticEvent) => {
    const id = (e.target as HTMLElement).dataset?.img;
    if (!id || Date.now() - (requestedRef.current.get(id) ?? 0) < 60_000) return;   // yeni imza da açılmıyorsa dosya yoktur
    requestedRef.current.delete(id);
    setSignRound((n) => n + 1);
  }, []);

  // ── Toplam · işlev · tarih · bağlantı ─────────────────────────────────────
  const sum = (kind: SumKind) => {
    if (readOnly) return;
    const g = cur(), n = rangeNow(), vals = valuesRef.current;
    const num = (r: number, c: number) => typeof vals.get(key(r, c)) === "number";
    if (n.r1 === n.r2 && n.c1 === n.c2) {
      /* Excel gibi: üstteki (yoksa soldaki) bitişik sayılar önerilir, Enter'la
         onaylanır. */
      let a = n.r1 - 1;
      while (a >= 0 && num(a, n.c1)) a--;
      let b = n.c1 - 1;
      while (b >= 0 && num(n.r1, b)) b--;
      const ref = a < n.r1 - 1 ? rangeText(a + 1, n.c1, n.r1 - 1, n.c1) : b < n.c1 - 1 ? rangeText(n.r1, b + 1, n.r1, n.c1 - 1) : "";
      startEdit(n.r1, n.c1, `=${kind}(${ref}`);
      return;
    }
    if (n.r2 > n.r1) {
      /* Çok satırlı seçim: her sütunun toplamı altına. Son satır boşsa oraya. */
      const lastEmpty = Array.from({ length: n.c2 - n.c1 + 1 }, (_, i) => n.c1 + i).every((c) => !hasContent(getCell(g, n.r2, c)));
      const row = lastEmpty ? n.r2 : n.r2 + 1, to = lastEmpty ? n.r2 - 1 : n.r2;
      let next = row >= g.rows ? { ...g, rows: Math.min(MAX_ROWS, row + 1) } : g;
      for (let c = n.c1; c <= n.c2; c++) next = writeCell(next, row, c, `=${kind}(${rangeText(n.r1, c, to, c)})`);
      commit(next);
      select({ r1: row, c1: n.c1, r2: row, c2: n.c2 });
      reveal(row, n.c1);
      return;
    }
    const col = Math.min(MAX_COLS - 1, n.c2 + 1);
    commit(writeCell(col >= g.cols ? { ...g, cols: col + 1 } : g, n.r1, col, `=${kind}(${rangeText(n.r1, n.c1, n.r1, n.c2)})`));
    goTo(n.r1, col);
  };
  const fn = (name: string) => {
    if (readOnly) return;
    const empty = name === "BUGÜN" || name === "ŞİMDİ";
    const t = `${name}(${empty ? ")" : ""}`;
    if (editingRef.current) { insertText(editingRef.current.draft === "" ? `=${t}` : t); return; }
    startEdit(selRef.current.r1, selRef.current.c1, `=${t}`);
  };
  const today = () => {
    if (readOnly) return;
    const t = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
    if (editingRef.current) { insertText(t); return; }
    commit(writeCell(cur(), selRef.current.r1, selRef.current.c1, t));
  };
  const text = (t: string) => {
    if (readOnly) return;
    if (editingRef.current) { insertText(t); return; }
    const cell = getCell(cur(), selRef.current.r1, selRef.current.c1);
    startEdit(selRef.current.r1, selRef.current.c1, (cell?.f ?? cell?.v ?? "") + t);
  };
  const linkAt = (r: number, c: number) => {
    const cell = getCell(cur(), r, c);
    const v = String(valuesRef.current.get(key(r, c)) ?? "").trim();
    return cell?.href ?? (isUrl(v) ? (/^www\./i.test(v) ? `https://${v}` : v) : null);
  };
  const openLink = (url: string) => { if (/^(https?:|mailto:)/i.test(url)) window.open(url, "_blank", "noopener,noreferrer"); };
  const editLink = () => {
    if (readOnly) return;
    const { r1: r, c1: c } = selRef.current, cell = getCell(cur(), r, c);
    setLink({ url: linkAt(r, c) ?? "", text: cell?.f ? "" : cell?.v ?? "" });
  };
  const saveLink = () => {
    if (!link) return;
    const { r1: r, c1: c } = selRef.current, g = cur(), cell = getCell(g, r, c);
    let url = link.url.trim();
    if (url && !/^(https?:|mailto:)/i.test(url)) url = /^\S+@\S+\.\S+$/.test(url) ? `mailto:${url}` : `https://${url}`;
    const next: Cell = { ...(cell ?? {}) };
    if (url) next.href = url; else delete next.href;
    if (!cell?.f) { const t = link.text.trim() || url.replace(/^(https?:\/\/|mailto:)/i, ""); if (t) next.v = t; }
    commit(setCell(g, r, c, next));
    setLink(null);
    focusGrid();
  };

  // ── Satır / sütun ─────────────────────────────────────────────────────────
  /* SEÇİLİ BÜTÜN satırlar/sütunlar birlikte eklenir, silinir (Excel gibi).
     Süzgeç açıkken gizli satırlar SAYILMAZ ve silinmez. */
  const selRows = (n: Sel) => {
    const hid = hiddenNow(), out: number[] = [];
    for (let r = n.r1; r <= n.r2; r++) if (!hid?.has(r)) out.push(r);
    return out;
  };
  const removeRowList = (rows: number[]) => {
    let g = cur();
    /* Alttan yukarı, bitişik öbekler hâlinde: üstteki indeksler kaymaz. */
    for (let i = rows.length - 1; i >= 0;) {
      let j = i;
      while (j > 0 && rows[j - 1] === rows[j] - 1) j--;
      g = deleteRows(g, rows[j], i - j + 1);
      i = j - 1;
    }
    return g;
  };
  const insert = (what: "above" | "below" | "left" | "right" | "sheet") => {
    if (readOnly) return;
    if (what === "sheet") { tabCmd.add(); return; }
    const n = rangeNow(), g = cur();
    if (what === "above" || what === "below") {
      const count = Math.min(selRows(n).length, 500);
      commit(insertRows(g, what === "above" ? n.r1 : n.r2 + 1, count));
    } else {
      setFilter(null);
      commit(insertCols(g, what === "left" ? n.c1 : n.c2 + 1, Math.min(n.c2 - n.c1 + 1, 26)));
    }
  };
  const remove = (what: "rows" | "cols" | "sheet") => {
    if (readOnly) return;
    if (what === "sheet") { void tabCmd.remove(wbRef.current.active); return; }
    const n = rangeNow(), g = cur();
    if (what === "rows") {
      const rows = selRows(n);
      if (!rows.length) return;
      const next = removeRowList(rows);
      commit(roomy({ engine: "wb", sheets: [next], active: 0 }).sheets[0]);
      const r = Math.min(n.r1, next.rows - 1);
      select({ r1: r, c1: n.c1, r2: r, c2: n.c1 });
    } else {
      setFilter(null);
      const next = deleteCols(g, n.c1, n.c2 - n.c1 + 1);
      commit(roomy({ engine: "wb", sheets: [next], active: 0 }).sheets[0]);
      const c = Math.min(n.c1, next.cols - 1);
      select({ r1: n.r1, c1: c, r2: n.r1, c2: c });
    }
  };
  const sizes = (axis: "row" | "col", fnc: (_i: number, _all: Record<number, number>) => void) => {
    if (readOnly) return;
    const g = cur(), n = rangeNow();
    const all = { ...((axis === "row" ? g.rowH : g.colW) ?? {}) };
    if (axis === "row") selRows(n).forEach((r) => fnc(r, all));
    else for (let c = n.c1; c <= n.c2; c++) fnc(c, all);
    commit(axis === "row" ? { ...g, rowH: all } : { ...g, colW: all });
  };
  const size = (axis: "row" | "col", units: number) => {
    const px = axis === "row" ? Math.min(546, Math.max(4, Math.round(units * 4 / 3))) : Math.min(1790, Math.max(8, Math.round(units * 7 + 5)));
    sizes(axis, (i, all) => { all[i] = px; });
  };
  const fit = (axis: "row" | "col") => {
    const g = cur();
    const show = (r: number, c: number, cell: Cell) => formatValue(valuesRef.current.get(key(r, c)) ?? "", styleIn(g, cell.s));
    sizes(axis, (i, all) => {
      if (axis === "row") delete all[i];
      else { const w = fitColWidth(g, i, show); if (w) all[i] = w; }
    });
  };
  const hide = (axis: "row" | "col", on: boolean) => sizes(axis, (i, all) => { if (on) all[i] = 0; else if (all[i] === 0) delete all[i]; });
  const unhideAll = (axis: "row" | "col") => {
    const g = cur(), n = rangeNow();
    const src = (axis === "row" ? g.rowH : g.colW) ?? {};
    /* Seçimin içinde gizli varsa onlar, yoksa sayfadaki hepsi açılır. */
    const zero = Object.keys(src).map(Number).filter((i) => src[i] === 0);
    if (!zero.length) { setNotice(axis === "row" ? "Gizli satır yok" : "Gizli sütun yok"); return; }
    const inside = zero.filter((i) => (axis === "row" ? i >= n.r1 && i <= n.r2 : i >= n.c1 && i <= n.c2));
    const open = new Set(inside.length ? inside : zero);
    const all = Object.fromEntries(Object.entries(src).filter(([i]) => !open.has(Number(i))));
    commit(axis === "row" ? { ...g, rowH: all } : { ...g, colW: all });
  };
  const freeze = (kind: "cell" | "row" | "col" | "none") => {
    if (readOnly) return;
    const g = cur(), { r1: r, c1: c } = selRef.current;
    const next = kind === "none" ? {} : kind === "row" ? { frozen: 1 } : kind === "col" ? { frozenC: 1 } : { frozen: r || undefined, frozenC: c || undefined };
    if (kind === "cell" && r === 0 && c === 0) { setNotice("Dondurulacak satırların altındaki hücreyi seçin"); return; }
    commit({ ...g, frozen: undefined, frozenC: undefined, ...next });
  };

  // ── Sırala · süz · yinelenen · bul ────────────────────────────────────────
  /** Başlık sayılan üst satırlar: dondurulmuşsa onlar; değilse ilk satırın dolu
   *  hücrelerinin HEPSİ kalınsa o satır; o da değilse Excel'in tahmini — ilk
   *  satır tamamen METİN ve altında en az bir sütun SAYI. */
  const headRows = (g: Sheet): number => {
    if ((g.frozen ?? 0) > 0) return Math.min(g.frozen ?? 0, g.rows);
    const filledCols: number[] = [];
    for (let c = 0; c < g.cols; c++) if (hasContent(getCell(g, 0, c))) filledCols.push(c);
    if (!filledCols.length) return 0;
    if (filledCols.every((c) => getCell(g, 0, c)?.s?.b)) return 1;
    const isNum = (r: number, c: number) => { const v = getCell(g, r, c)?.v; return typeof v === "string" && v.trim() !== "" && parseNumber(v) !== null; };
    if (filledCols.some((c) => isNum(0, c) || (getCell(g, 0, c)?.f ?? "") !== "")) return 0;
    for (const c of filledCols) for (let r = 1; r < Math.min(g.rows, 6); r++) if (isNum(r, c)) return 1;
    return 0;
  };
  const dataRange = (g: Sheet, n: Sel): { r1: number; r2: number } | null => {
    if (n.r2 > n.r1 && !(n.r1 === 0 && n.r2 === g.rows - 1)) return { r1: n.r1, r2: n.r2 };
    return dataBlock(g, headRows(g));
  };
  const crossingMerge = (g: Sheet, a: number, b: number) => mergesOf(g).some((m) => m.r2 >= a && m.r1 <= b && (m.r1 !== m.r2 || m.r1 < a || m.r2 > b));

  const sort = (dir: 1 | -1, column?: number) => {
    if (readOnly) return;
    const g = cur(), c = column ?? selRef.current.c1, vals = valuesRef.current;
    const f = filterRef.current;
    const span = column !== undefined && f ? { r1: f.r1, r2: f.r2 } : dataRange(g, rangeNow());
    if (!span || span.r2 <= span.r1) { setNotice("Sıralanacak veri yok"); return; }
    if (crossingMerge(g, span.r1, span.r2)) { setNotice("Birleştirilmiş hücre varken sıralanamaz"); return; }
    /* Sayılar önce, sonra metin (Türkçe sıra), boşlar HER İKİ yönde en sonda.
       "12.03.2026" gibi yazılmış tarih, tarih gibi sıralanır. */
    const keyOf = (r: number): { rank: number; n: number; t: string } => {
      const v = vals.get(key(r, c)) ?? "";
      if (v === "") return { rank: 2, n: 0, t: "" };
      if (typeof v === "number") return { rank: 0, n: v, t: "" };
      if (typeof v === "boolean") return { rank: 1, n: 0, t: v ? "DOĞRU" : "YANLIŞ" };
      const d = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(v.trim());
      if (d) return { rank: 0, n: Date.UTC(Number(d[3].length === 2 ? `20${d[3]}` : d[3]), Number(d[2]) - 1, Number(d[1])) / 86400000 + 25569, t: "" };
      return { rank: 1, n: 0, t: v };
    };
    const rows = Array.from({ length: span.r2 - span.r1 + 1 }, (_, i) => span.r1 + i);
    const keys = new Map(rows.map((r) => [r, keyOf(r)]));
    const order = [...rows].sort((a, b) => {
      const ka = keys.get(a)!, kb = keys.get(b)!;
      if (ka.rank === 2 || kb.rank === 2) return ka.rank === kb.rank ? a - b : ka.rank - kb.rank;
      if (ka.rank !== kb.rank) return (ka.rank - kb.rank) * dir;
      const d = ka.rank === 0 ? ka.n - kb.n : ka.t.localeCompare(kb.t, "tr", { numeric: true, sensitivity: "base" });
      return d !== 0 ? d * dir : a - b;
    });
    /* Süzgeç açıksa oklar durur, gizlenenler yeniden hesaplanır. */
    if (!order.every((r, i) => r === rows[i])) commit(reorderRows(g, span.r1, span.r2, order));
    if (f) setFilter({ ...f, off: {}, hidden: new Set() });
  };

  const textAt = (r: number, c: number) => formatValue(valuesRef.current.get(key(r, c)) ?? "", styleIn(cur(), getCell(cur(), r, c)?.s)).trim();
  const toggleFilter = (openAt?: { c: number; x: number; y: number }) => {
    const g = cur();
    if (filterRef.current && !openAt) { setFilter(null); return; }
    if (!filterRef.current) {
      const head = headRows(g);
      const block = dataBlock(g, head);
      if (!block) { setNotice("Süzülecek veri yok"); return; }
      const at = head > 0 ? head - 1 : block.r1;
      const from = head > 0 ? block.r1 : block.r1 + 1;
      if (from > block.r2) { setNotice("Süzülecek veri yok"); return; }
      if (crossingMerge(g, from, block.r2)) { setNotice("Birleştirilmiş hücre varken süzülemez"); return; }
      /* Oklar BİTİŞİK sütunlara konur (Excel'in "geçerli bölge"si): etkin
         sütunun durduğu öbek, o boşsa ilk öbek. Kenardaki notlar karışmaz. */
      const any = (c: number) => {
        if (hasContent(getCell(g, at, c))) return true;
        for (let r = from; r <= block.r2; r++) if (hasContent(getCell(g, r, c)) || getCell(g, r, c)?.img) return true;
        return false;
      };
      let a = openAt?.c ?? selRef.current.c1;
      if (!any(a)) { a = 0; while (a < g.cols && !any(a)) a++; }
      if (a >= g.cols) return;
      let b = a;
      while (a > 0 && any(a - 1)) a--;
      while (b < g.cols - 1 && any(b + 1)) b++;
      setFilter({ sheetId: g.id, rows: g.rows, head: at, r1: from, r2: block.r2, c1: a, c2: b, off: {}, hidden: new Set() });
    }
    if (openAt) setFilterPanel(openAt);
  };
  const applyFilter = (c: number, off: string[]) => {
    const f = filterRef.current;
    setFilterPanel(null);
    focusGrid();
    if (!f) return;
    const all = { ...f.off };
    if (off.length) all[c] = off; else delete all[c];
    const cols = Object.entries(all).map(([k, v]) => [Number(k), new Set(v)] as const);
    const hide = new Set<number>();
    for (let r = f.r1; r <= f.r2; r++) if (cols.some(([k, v]) => v.has(textAt(r, k)))) hide.add(r);
    setFilter({ ...f, off: all, hidden: hide });
    /* Seçim gizlenen satırda kalmasın. */
    if (hide.has(selRef.current.r1)) { let r = f.r1; while (r < f.r2 && hide.has(r)) r++; select({ r1: r, c1: c, r2: r, c2: c }); }
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };
  const filterValues = (c: number) => {
    const f = filterRef.current;
    if (!f) return [];
    /* Öteki sütunların gizledikleri listede sayılmaz (Excel). */
    const others = Object.entries(f.off).filter(([k]) => Number(k) !== c).map(([k, v]) => [Number(k), new Set(v)] as const);
    const by = new Map<string, number>();
    for (let r = f.r1; r <= f.r2; r++) {
      if (others.some(([k, v]) => v.has(textAt(r, k)))) continue;
      const t = textAt(r, c);
      by.set(t, (by.get(t) ?? 0) + 1);
    }
    return [...by.entries()].map(([t, count]) => ({ text: t, count }))
      .sort((a, b) => (a.text === "" ? 1 : b.text === "" ? -1 : a.text.localeCompare(b.text, "tr", { numeric: true, sensitivity: "base" })));
  };

  const dedupe = async () => {
    if (readOnly) return;
    const g = cur(), span = dataRange(g, rangeNow());
    if (!span) { setNotice("Veri yok"); return; }
    if (hiddenNow()) { setNotice(FILTER_BLOCKS); return; }
    if (crossingMerge(g, span.r1, span.r2)) { setNotice("Birleştirilmiş hücre varken yapılamaz"); return; }
    const used = usedExtent(g).cols, seen = new Set<string>(), twice: number[] = [];
    for (let r = span.r1; r <= span.r2; r++) {
      const sig = Array.from({ length: used }, (_, c) => `${textAt(r, c)}\u0001${getCell(g, r, c)?.img?.id ?? ""}`).join("\u0002");
      if (seen.has(sig)) twice.push(r); else seen.add(sig);
    }
    if (!twice.length) { setNotice("Yinelenen satır yok"); return; }
    if (!(await ask({ title: `${twice.length} yinelenen satır silinsin mi?`, message: "Bütün sütunları aynı olan satırların ilki kalır. Geri al ile geri gelir.", confirmLabel: "Sil" }))) return;
    commit(roomy({ engine: "wb", sheets: [removeRowList(twice)], active: 0 }).sheets[0]);
    setNotice(`${twice.length} yinelenen satır silindi`);
    focusGrid();
  };

  /* BUL (⌘F). Izgara sanallaştırılmış: tarayıcının kendi araması ekranda
     ÇİZİLMEYEN satırları görmez. */
  const [find, setFind] = useState<{ query: string; index: number } | null>(null);
  const openFind = () => {
    setFind((f) => f ?? { query: "", index: 0 });
    requestAnimationFrame(() => { findRef.current?.focus(); findRef.current?.select(); });
  };
  const closeFind = () => { setFind(null); focusGrid(); };
  const findQuery = find?.query ?? "";
  const matchesOf = useCallback((query: string) => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    if (!q) return [];
    const out: { r: number; c: number }[] = [];
    for (const [k, cell] of Object.entries(sheet.cells)) {
      const sep = k.indexOf(":");
      const r = Number(k.slice(0, sep)), c = Number(k.slice(sep + 1));
      if (hidden?.has(r)) continue;
      if (shownText(r, c, cell).toLocaleLowerCase("tr-TR").includes(q) || String(cell.f ?? cell.v ?? "").toLocaleLowerCase("tr-TR").includes(q)) out.push({ r, c });
    }
    return out.sort((a, b) => a.r - b.r || a.c - b.c);
  }, [sheet.cells, hidden, shownText]);
  const matches = useMemo(() => matchesOf(findQuery), [matchesOf, findQuery]);
  const found = useMemo(() => (findQuery.trim() ? new Set(matches.map((m) => key(m.r, m.c))) : null), [matches, findQuery]);
  const gotoMatch = (list: { r: number; c: number }[], index: number) => {
    if (!list.length) return;
    const i = ((index % list.length) + list.length) % list.length;
    setFind((f) => (f ? { ...f, index: i } : f));
    goTo(list[i].r, list[i].c);
  };

  // ── Doldurma tutamağı ─────────────────────────────────────────────────────
  /** Seçimi hedefe kadar doldurur: formüller kayar, sayı dizisi sürer. */
  const doFill = (from: Sel, to: { r: number; c: number }) => {
    if (readOnly) return;
    if (hiddenNow()) { setNotice(FILTER_BLOCKS); return; }
    const n = norm(from), g0 = cur();
    const down = to.r > n.r2, right = to.c > n.c2;
    if (!down && !right) return;
    const srcH = n.r2 - n.r1 + 1, srcW = n.c2 - n.c1 + 1;
    const stepOf = (vals: (number | null)[]): number | null => {
      if (vals.length < 2 || vals.some((v) => v === null)) return null;
      const d = (vals[1] as number) - (vals[0] as number);
      for (let i = 2; i < vals.length; i++) if (Math.abs((vals[i] as number) - (vals[i - 1] as number) - d) > 1e-9) return null;
      return d;
    };
    /* "Ocak, Şubat" ve "Pzt, Sal" dizileri de sürer. */
    const LISTS = [
      ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"],
      ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"],
      ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"],
      ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"],
    ];
    const seriesOf = (cells: (Cell | undefined)[]): ((_i: number) => string) | null => {
      const raw = cells.map((x) => (x?.f ? null : x?.v ?? null));
      const nums = raw.map((v) => (v === null || v.trim() === "" ? null : parseNumber(v)));
      const step = stepOf(nums);
      if (step !== null) return (i) => String(Number(((nums[nums.length - 1] as number) + step * i).toFixed(10)));
      const last = raw[raw.length - 1];
      if (last === null) return null;
      for (const list of LISTS) {
        const at = raw.map((v) => list.findIndex((x) => x.toLocaleLowerCase("tr") === (v ?? "").trim().toLocaleLowerCase("tr")));
        if (at.some((x) => x < 0)) continue;
        const d = at.length > 1 ? at[1] - at[0] : 1;
        return (i) => list[(((at[at.length - 1] + d * i) % list.length) + list.length) % list.length];
      }
      const date = raw.map((v) => /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec((v ?? "").trim()));
      if (date.every(Boolean)) {
        const ms = date.map((m) => Date.UTC(Number(m![3]), Number(m![2]) - 1, Number(m![1])) / 86400000);
        const d = ms.length > 1 ? stepOf(ms) : 1;
        if (d === null) return null;
        return (i) => { const x = new Date((ms[ms.length - 1] + d * i) * 86400000); return `${String(x.getUTCDate()).padStart(2, "0")}.${String(x.getUTCMonth() + 1).padStart(2, "0")}.${x.getUTCFullYear()}`; };
      }
      /* "Ürün 1" → "Ürün 2". Tek hücreden de sürer (Excel). */
      const tail = raw.map((v) => /^(.*\D)(\d+)$/.exec(v ?? ""));
      if (tail.every((m) => m && m[1] === tail[0]![1])) {
        const ns = tail.map((m) => Number(m![2])), d = ns.length > 1 ? stepOf(ns) : 1, w = tail[0]![2].length;
        if (d !== null) return (i) => tail[0]![1] + String(ns[ns.length - 1] + d * i).padStart(tail[0]![2].startsWith("0") ? w : 0, "0");
      }
      return null;
    };
    const rows = down ? to.r : n.r2, cols = right ? to.c : n.c2;
    const base = rows >= g0.rows || cols >= g0.cols ? { ...g0, rows: Math.max(g0.rows, rows + 1), cols: Math.max(g0.cols, cols + 1) } : g0;
    commit(withCells(base, (put) => {
      /* Köşe de dolsun: önce sağa, sonra genişlemiş satırlardan aşağı. */
      const wide = new Map<string, Cell | undefined>();
      const read = (r: number, c: number) => (wide.has(key(r, c)) ? wide.get(key(r, c)) : getCell(base, r, c));
      const write = (r: number, c: number, cell: Cell | undefined) => { wide.set(key(r, c), cell); put(r, c, cell); };
      const copy = (src: Cell | undefined, v: string | null, dr: number, dc: number): Cell | undefined =>
        v !== null ? { ...(src?.s ? { s: src.s } : {}), v } : src?.f ? { ...src, f: shiftFormula(src.f, dr, dc) } : src ? { ...src } : undefined;
      if (right) {
        for (let r = n.r1; r <= n.r2; r++) {
          const series = seriesOf(Array.from({ length: srcW }, (_, i) => getCell(base, r, n.c1 + i)));
          for (let c = n.c2 + 1; c <= to.c; c++) { const sc = n.c1 + ((c - n.c1) % srcW); write(r, c, copy(getCell(base, r, sc), series ? series(c - n.c2) : null, 0, c - sc)); }
        }
      }
      if (down) {
        for (let c = n.c1; c <= cols; c++) {
          const series = seriesOf(Array.from({ length: srcH }, (_, i) => read(n.r1 + i, c)));
          for (let r = n.r2 + 1; r <= to.r; r++) { const sr = n.r1 + ((r - n.r1) % srcH); write(r, c, copy(read(sr, c), series ? series(r - n.r2) : null, r - sr, 0)); }
        }
      }
    }));
    select({ r1: n.r1, c1: n.c1, r2: rows, c2: cols });
  };
  /** Tutamağa çift tık: yandaki sütunun dolu olduğu yere kadar (Excel). */
  const fillDownAuto = () => {
    const g = cur(), n = rangeNow();
    for (const c of [n.c1 - 1, n.c2 + 1]) {
      if (c < 0 || !hasContent(getCell(g, n.r2 + 1, c))) continue;
      let r = n.r2 + 1;
      while (hasContent(getCell(g, r + 1, c))) r++;
      doFill(n, { r, c: n.c2 });
      return;
    }
  };

  // ── Sayfa sekmeleri ───────────────────────────────────────────────────────
  const showSheet = (index: number) => {
    stopEdit(true);
    if (index === wbRef.current.active) return;
    putWb({ ...wbRef.current, active: index });
    select({ r1: 0, c1: 0, r2: 0, c2: 0 });
    setFilter(null);
    requestAnimationFrame(() => { if (scrollRef.current) { scrollRef.current.scrollTop = 0; scrollRef.current.scrollLeft = 0; } });
    focusGrid();
    /* Etkin sayfa KAYDEDİLEN anlık görüntünün parçası; yoksa bir dahaki
       açılışta yine ilk sayfa gelirdi. */
    if (!readOnly) onDirty?.();
  };
  const freshId = () => {
    const used = new Set(wbRef.current.sheets.map((x) => x.id));
    let id = newSheetId();
    while (used.has(id)) id = newSheetId();
    return id;
  };
  const tabCmd: TabCommands = {
    select: showSheet,
    add: () => {
      stopEdit(true);
      const w = wbRef.current;
      commitWb({ engine: "wb", sheets: [...w.sheets, { ...emptySheet(uniqueSheetName(w, `Sayfa${w.sheets.length + 1}`)), id: freshId() }], active: w.sheets.length });
      select({ r1: 0, c1: 0, r2: 0, c2: 0 });
      focusGrid();
    },
    rename: (i, name) => {
      const w = wbRef.current;
      if (!w.sheets[i]) return;
      const clean = uniqueSheetName(w, name.trim() || w.sheets[i].name, i);
      if (clean !== w.sheets[i].name) commitWb({ ...w, sheets: w.sheets.map((s, k) => (k === i ? { ...s, name: clean } : s)) });
      focusGrid();
    },
    remove: async (i) => {
      const w = wbRef.current;
      if (w.sheets.length <= 1) { setNotice("Son sayfa silinemez"); return; }
      const s = w.sheets[i];
      if (Object.keys(s.cells).length > 0 && !(await ask({ title: "Sayfa silinsin mi?", message: `"${s.name}" sayfası ve içindeki veriler silinir.`, confirmLabel: "Sil", tone: "danger" }))) return;
      const now = wbRef.current, at = now.sheets.findIndex((x) => x.id === s.id);
      if (at < 0) return;
      commitWb({ engine: "wb", sheets: now.sheets.filter((_, k) => k !== at), active: Math.max(0, at - 1) });
      select({ r1: 0, c1: 0, r2: 0, c2: 0 });
      focusGrid();
    },
    duplicate: (i) => {
      const w = wbRef.current, s = w.sheets[i];
      commitWb({ engine: "wb", sheets: [...w.sheets.slice(0, i + 1), { ...s, id: freshId(), name: uniqueSheetName(w, s.name) }, ...w.sheets.slice(i + 1)], active: i + 1 });
    },
    move: (i, dir) => {
      const w = wbRef.current, to = i + dir;
      if (to < 0 || to >= w.sheets.length) return;
      const sheets = [...w.sheets];
      [sheets[i], sheets[to]] = [sheets[to], sheets[i]];
      commitWb({ engine: "wb", sheets, active: w.active === i ? to : w.active === to ? i : w.active });
    },
    color: (i, hex) => {
      const w = wbRef.current;
      commitWb({ ...w, sheets: w.sheets.map((s, k) => { if (k !== i) return s; const next = { ...s }; if (hex) next.tab = hex; else delete next.tab; return next; }) });
    },
  };

  // ── Klavye ────────────────────────────────────────────────────────────────
  const onKeyDown = (e: React.KeyboardEvent) => {
    /* Kutunun içinden kabarcıklanan tuş İKİNCİ kez işlenmesin: Enter kutuyu
       kapatıp bir satır iniyor, aynı olay burada bir satır daha indiriyordu. */
    if (editingRef.current || e.defaultPrevented) return;
    /* Araya tuş girdiyse sonraki tık ÇİFT TIK değildir (yapıştırıp aynı
       hücreden sürüklemeye başlayınca düzenleme açılıyordu). */
    lastClick.current = null;
    const meta = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), s = selRef.current, g = cur();
    const at = { r: s.r1, c: s.c1 };
    const hit = (fnc: () => void) => { e.preventDefault(); fnc(); };
    if (meta && !e.altKey) {
      if (k === "z") return hit(() => (e.shiftKey ? travel(redoStack, undoStack) : travel(undoStack, redoStack)));
      if (k === "y") return hit(() => travel(redoStack, undoStack));
      if (k === "a") return hit(() => select({ r1: 0, c1: 0, r2: g.rows - 1, c2: g.cols - 1 }));
      if (k === "f") return hit(openFind);
      if (k === "k") return hit(editLink);
      if (k === "d" && !e.shiftKey) {
        /* ⌘D: üstteki hücreyi aşağı doldur. */
        return hit(() => {
          const n = rangeNow();
          if (n.r2 > n.r1) doFill({ r1: n.r1, c1: n.c1, r2: n.r1, c2: n.c2 }, { r: n.r2, c: n.c2 });
          else if (n.r1 > 0) { doFill({ r1: n.r1 - 1, c1: n.c1, r2: n.r1 - 1, c2: n.c2 }, { r: n.r1, c: n.c2 }); select(n); }
        });
      }
      if (k === ";" || (e.shiftKey && k === ",")) return hit(today);
      if (k === "x" && e.shiftKey) return hit(() => applyStyle({ x: !getCell(g, at.r, at.c)?.s?.x }));
      if ((k === "b" || k === "i" || k === "u") && !e.shiftKey) return hit(() => applyStyle({ [k]: !getCell(g, at.r, at.c)?.s?.[k] }));
      if (k === "home") return hit(() => goTo(live.current.fr, live.current.fc));
      if (k === "end") return hit(() => { const u = usedExtent(g); goTo(Math.max(0, u.rows - 1), Math.max(0, u.cols - 1)); });
    }
    if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      tabCol.current = null;
      const [dr, dc] = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key as "ArrowUp"] as [number, number];
      const from = e.shiftKey ? { r: s.r2, c: s.c2 } : at;
      let to = stepFrom(from.r, from.c, dr, dc);
      /* ⌘/Ctrl + ok = blok atlaması: sonraki hücre DOLUYSA bloğun sonuna, BOŞSA
         ilk dolu hücreye; hiç yoksa verinin / sayfanın ucuna. */
      if (meta) {
        const full = (r: number, c: number) => hasContent(getCell(g, r, c));
        const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < g.rows && c < g.cols;
        let { r, c } = to;
        if (full(from.r, from.c) && full(r, c)) while (inside(r + dr, c + dc) && full(r + dr, c + dc)) { r += dr; c += dc; }
        else while (inside(r + dr, c + dc) && !full(r, c)) { r += dr; c += dc; }
        to = { r, c };
      }
      if (e.shiftKey) extendTo(to.r, to.c); else goTo(to.r, to.c);
      return;
    }
    switch (e.key) {
      case "Tab": return hit(() => {
        if (!e.shiftKey) tabCol.current ??= at.c;
        const n = stepFrom(at.r, at.c, 0, e.shiftKey ? -1 : 1);
        goTo(n.r, n.c);
      });
      /* ENTER AŞAĞI İNER (Excel); düzenlemek için çift tık, F2 ya da yazmak. */
      case "Enter": return hit(() => {
        const n = stepFrom(at.r, at.c, e.shiftKey ? -1 : 1, 0);
        goTo(n.r, !e.shiftKey && tabCol.current !== null ? tabCol.current : n.c);
        tabCol.current = null;
      });
      case "F2": return hit(() => startEdit(at.r, at.c));
      case "Home": return hit(() => (e.shiftKey ? extendTo(s.r2, 0) : goTo(at.r, 0)));
      case "End": return hit(() => { const c = Math.max(0, usedExtent(g).cols - 1); if (e.shiftKey) extendTo(s.r2, c); else goTo(at.r, c); });
      case "PageDown": case "PageUp": return hit(() => {
        const d = e.key === "PageDown" ? 1 : -1, page = Math.max(3, Math.floor((view.h / z) / (sheet.dh ?? 30)) - 2);
        const from = e.shiftKey ? s.r2 : at.r;
        const r = Math.max(0, Math.min(g.rows - 1, from + d * page));
        if (e.shiftKey) extendTo(r, s.c2); else goTo(r, at.c);
      });
      case "Delete": case "Backspace": return hit(() => { if (!readOnly) clear("contents"); });
      case "Escape": return hit(() => { dropCut(); setMark(null); if (painterRef.current) { painterRef.current = null; setPainting(false); } });
      case " ":
        if (e.shiftKey) return hit(() => select({ r1: s.r1, c1: 0, r2: s.r2, c2: g.cols - 1 }));
        if (e.ctrlKey) return hit(() => select({ r1: 0, c1: s.c1, r2: g.rows - 1, c2: s.c2 }));
    }
    if (!meta && !e.altKey && e.key.length === 1) hit(() => startEdit(at.r, at.c, e.key));
    /* Türkçe Q klavyede AltGr/Option ile yazılanlar (@ € #) da hücreye girer. */
    else if (e.altKey && !e.metaKey && !e.ctrlKey && e.key.length === 1 && !/[a-z0-9]/i.test(e.key)) hit(() => startEdit(at.r, at.c, e.key));
  };

  // ── Fare ──────────────────────────────────────────────────────────────────
  type Drag = { mode: "cells" | "row" | "col" | "point" | "fill"; from: Sel; to?: { r: number; c: number } };
  const dragRef = useRef<Drag | null>(null);
  const tickRef = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const resizeRef = useRef<{ kind: "row" | "col"; i: number; start: number; size: number; before: WorkbookSnapshot; moved: boolean } | null>(null);

  const dragTo = () => {
    const d = dragRef.current;
    const hit = cellAt(pointer.current.x, pointer.current.y, true);
    if (!d || !hit) return;
    const s = selRef.current;
    if (d.mode === "cells") { if (s.r2 !== hit.r || s.c2 !== hit.c) select({ ...s, r2: hit.r, c2: hit.c }); }
    else if (d.mode === "row") { if (s.r2 !== hit.r) select({ ...s, r2: hit.r }); }
    else if (d.mode === "col") { if (s.c2 !== hit.c) select({ ...s, c2: hit.c }); }
    else if (d.mode === "point") pointAt(d.from.r1, d.from.c1, hit.r, hit.c);
    else {
      /* Doldurma TEK yöne: hangi yöne daha çok çekildiyse o. */
      const n = d.from, down = Math.max(0, hit.r - n.r2), right = Math.max(0, hit.c - n.c2);
      const g = live.current;
      const byRow = (g.tops[hit.r + 1] - g.tops[n.r2 + 1]) >= (g.lefts[hit.c + 1] - g.lefts[n.c2 + 1]);
      d.to = down === 0 && right === 0 ? undefined : byRow ? { r: n.r2 + down, c: n.c2 } : { r: n.r2, c: n.c2 + right };
      setFillTo(d.to ?? null);
    }
  };
  const startDrag = (d: Drag) => {
    dragRef.current = d;
    if (!tickRef.current) tickRef.current = window.setInterval(() => handlers.tick(), 30);
  };
  const endDrag = () => {
    const d = dragRef.current;
    dragRef.current = null;
    window.clearInterval(tickRef.current);
    tickRef.current = 0;
    if (d?.mode === "fill") { setFillTo(null); if (d.to) doFill(d.from, d.to); }
    if (d && d.mode !== "point" && d.mode !== "fill") paint();
    const rz = resizeRef.current;
    resizeRef.current = null;
    setSizeTip(null);
    if (rz?.moved) {
      /* Seçili başlıklardan biri çekildiyse hepsi aynı ölçüyü alır. */
      const g = cur(), n = rangeNow();
      const whole = rz.kind === "col" ? n.r1 === 0 && n.r2 === g.rows - 1 && rz.i >= n.c1 && rz.i <= n.c2 : n.c1 === 0 && n.c2 === g.cols - 1 && rz.i >= n.r1 && rz.i <= n.r2;
      const px = rz.kind === "col" ? colWidth(g, rz.i) : rowHeight(g, rz.i);
      let next = g;
      if (whole) {
        const all = { ...((rz.kind === "col" ? g.colW : g.rowH) ?? {}) };
        if (rz.kind === "col") for (let c = n.c1; c <= n.c2; c++) all[c] = px; else for (let r = n.r1; r <= n.r2; r++) all[r] = px;
        next = rz.kind === "col" ? { ...g, colW: all } : { ...g, rowH: all };
      }
      const final = withSheet(wbRef.current, wbRef.current.active, next);
      wbRef.current = rz.before;       // geri al, çekmeden ÖNCEKİ hâle dönsün
      commitWb(final);
    }
  };
  const handlers = useStable({
    move: (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      const rz = resizeRef.current;
      if (rz) {
        const d = (rz.kind === "col" ? e.clientX : e.clientY) - rz.start;
        const px = Math.round(rz.kind === "col" ? Math.max(12, Math.min(1790, rz.size + d / live.current.z)) : Math.max(6, Math.min(546, rz.size + d / live.current.z)));
        rz.moved = true;
        const g = cur();
        putWb(withSheet(wbRef.current, wbRef.current.active, rz.kind === "col" ? { ...g, colW: { ...(g.colW ?? {}), [rz.i]: px } } : { ...g, rowH: { ...(g.rowH ?? {}), [rz.i]: px } }));
        const units = rz.kind === "col" ? Math.max(0, (px - 5) / 7) : px * 0.75;
        setSizeTip({ x: e.clientX + 12, y: e.clientY - 34, text: `${rz.kind === "col" ? "Genişlik" : "Yükseklik"}: ${units.toFixed(2).replace(".", ",")} (${px} piksel)` });
        return;
      }
      if (dragRef.current) dragTo();
    },
    up: () => endDrag(),
    /* Seçim sürüklenirken kenara gelince ızgara kayar. */
    tick: () => {
      const el = scrollRef.current;
      if (!el || !dragRef.current) return;
      const b = el.getBoundingClientRect(), g = live.current, p = pointer.current;
      const over = (v: number, lo: number, hi: number) => (v < lo ? Math.max(-40, (v - lo) / 2) : v > hi ? Math.min(40, (v - hi) / 2) : 0);
      const dx = dragRef.current.mode === "row" ? 0 : over(p.x, b.left + (g.gutW + g.frozenW) * g.z, b.left + el.clientWidth - 4);
      const dy = dragRef.current.mode === "col" ? 0 : over(p.y, b.top + (g.headH + g.frozenH) * g.z, b.top + el.clientHeight - 4);
      if (dx || dy) { el.scrollBy(dx, dy); dragTo(); }
    },
  });
  /* SÜRÜKLEME PENCEREDE BİTER: fare araç çubuğunun ya da pencerenin dışında
     bırakılınca da durur. */
  useEffect(() => {
    const move = (e: PointerEvent) => handlers.move(e), up = () => handlers.up();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.clearInterval(tickRef.current);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [handlers]);

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button === 2 || (e.target as HTMLElement).closest("[data-own]")) return;
    const hit = cellAt(e.clientX, e.clientY);
    if (!hit) return;
    pointer.current = { x: e.clientX, y: e.clientY };
    if (mayPoint()) {
      e.preventDefault();
      lastClick.current = null;
      const p = pointRef.current;
      if (e.shiftKey && p) { pointAt(p.r, p.c, hit.r, hit.c); return; }
      startDrag({ mode: "point", from: { r1: hit.r, c1: hit.c, r2: hit.r, c2: hit.c } });
      pointAt(hit.r, hit.c);
      return;
    }
    const m = live.current.mergeMap.get(key(hit.r, hit.c));
    const at = m ? { r: m.r1, c: m.c1 } : hit;
    if (editingRef.current) { stopEdit(true); lastClick.current = null; }
    tabCol.current = null;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey) {
      const url = linkAt(at.r, at.c);
      if (url) { e.preventDefault(); openLink(url); return; }
    }
    /* ÇİFT TIK KENDİ SAYACIMIZLA DA okunur: tarayıcının sayacı iki tık arası
       uzayınca sıfırlanıyor ve düzenleme hiç açılmıyordu (Sıraç, 2026-09-16). */
    const now = e.timeStamp, prev = lastClick.current;
    const twice = e.detail === 2 || (prev !== null && prev.r === at.r && prev.c === at.c && now - prev.t < DBL_MS);
    if (twice && !e.shiftKey) { e.preventDefault(); lastClick.current = null; startEdit(at.r, at.c); return; }
    if (e.shiftKey) { e.preventDefault(); select({ ...selRef.current, r2: hit.r, c2: hit.c }); }
    else { select({ r1: at.r, c1: at.c, r2: at.r, c2: at.c }); lastClick.current = { ...at, t: now }; }
    startDrag({ mode: "cells", from: selRef.current });
    scrollRef.current?.focus({ preventScroll: true });
  };
  const headDown = (e: React.MouseEvent, kind: "row" | "col", i: number) => {
    if (e.button === 2) return;
    e.preventDefault();
    const g = cur();
    if (mayPoint()) {
      const from = kind === "col" ? { r1: 0, c1: i, r2: Math.max(0, usedExtent(g).rows - 1), c2: i } : { r1: i, c1: 0, r2: i, c2: Math.max(0, usedExtent(g).cols - 1) };
      pointAt(from.r1, from.c1, from.r2, from.c2);
      return;
    }
    stopEdit(true);
    const s = selRef.current;
    if (kind === "col") select({ r1: 0, c1: e.shiftKey ? s.c1 : i, r2: g.rows - 1, c2: i });
    else select({ r1: e.shiftKey ? s.r1 : i, c1: 0, r2: i, c2: g.cols - 1 });
    pointer.current = { x: e.clientX, y: e.clientY };
    startDrag({ mode: kind, from: selRef.current });
    scrollRef.current?.focus({ preventScroll: true });
  };
  const openMenu = (e: React.MouseEvent, kind: "cell" | "row" | "col", i = 0) => {
    e.preventDefault();
    if (readOnly) return;
    const g = cur(), n = rangeNow();
    if (kind === "cell") {
      const hit = cellAt(e.clientX, e.clientY);
      if (!hit) return;
      if (hit.r < n.r1 || hit.r > n.r2 || hit.c < n.c1 || hit.c > n.c2) goTo(hit.r, hit.c);
    } else if (kind === "col") {
      if (!(n.r1 === 0 && n.r2 === g.rows - 1 && i >= n.c1 && i <= n.c2)) select({ r1: 0, c1: i, r2: g.rows - 1, c2: i });
    } else if (!(n.c1 === 0 && n.c2 === g.cols - 1 && i >= n.r1 && i <= n.r2)) select({ r1: i, c1: 0, r2: i, c2: g.cols - 1 });
    setMenu({ x: e.clientX, y: e.clientY, kind });
  };
  const startResize = (e: React.PointerEvent, kind: "row" | "col", i: number) => {
    e.preventDefault();
    e.stopPropagation();
    const g = live.current;
    resizeRef.current = { kind, i, start: kind === "col" ? e.clientX : e.clientY, size: kind === "col" ? g.lefts[i + 1] - g.lefts[i] : g.tops[i + 1] - g.tops[i], before: wbRef.current, moved: false };
  };
  const autoFit = (kind: "row" | "col", i: number) => {
    const g = cur(), n = rangeNow();
    const many = kind === "col" ? n.r1 === 0 && n.r2 === g.rows - 1 && i >= n.c1 && i <= n.c2 : n.c1 === 0 && n.c2 === g.cols - 1 && i >= n.r1 && i <= n.r2;
    if (!many) select(kind === "col" ? { r1: 0, c1: i, r2: g.rows - 1, c2: i } : { r1: i, c1: 0, r2: i, c2: g.cols - 1 });
    fit(kind);
  };

  // ── Şerit komutları ───────────────────────────────────────────────────────
  /** Şeritten çalışan iş bitince odak ızgaraya döner; düzenleme sürüyorsa kutuda kalır. */
  const back = () => { if (!editingRef.current) focusGrid(); };
  const cmd = useStable<SheetCommands>({
    undo: () => { travel(undoStack, redoStack); back(); },
    redo: () => { travel(redoStack, undoStack); back(); },
    paste: (m) => { void paste(m).then(back); },
    copy: () => { void writeClipboard(false).then(back); },
    cut: () => { if (!readOnly) void writeClipboard(true).then(back); },
    painter: () => { painter(); back(); },
    style: (p) => { applyStyle(p); back(); },
    stepSize: (d) => { stepSize(d); back(); },
    border: (k) => { border(k); back(); },
    pen: (p) => setPen((x) => ({ ...x, ...p })),
    merge: (k) => { merge(k); back(); },
    format: (n, nf) => { format(n, nf); back(); },
    decimals: (d) => { decimals(d); back(); },
    insert: (w) => { insert(w); back(); },
    remove: (w) => { remove(w); back(); },
    size: (a, v) => { size(a, v); back(); },
    fit: (a) => { fit(a); back(); },
    hide: (a, on) => { if (on) hide(a, true); else unhideAll(a); back(); },
    sum,
    clear: (k) => { clear(k); back(); },
    sort: (d) => { sort(d); back(); },
    filter: () => { toggleFilter(); back(); },
    clearFilter: () => { const f = filterRef.current; if (f) setFilter({ ...f, off: {}, hidden: new Set() }); back(); },
    dedupe: () => { void dedupe(); },
    find: () => { if (find) closeFind(); else openFind(); },
    image: () => { stopEdit(true); setPickerOpen(true); },
    imageSize: (d) => { imageSize(d); back(); },
    link: editLink,
    text,
    today: () => { today(); back(); },
    fn,
    freeze: (k) => { freeze(k); back(); },
    zoom: (v) => { setZoom(v); back(); },
  });
  const tabs = useStable<TabCommands>(tabCmd);
  const setViewFlag = useStable({
    set: (k: "grid" | "heads" | "fx" | "formulas", on: boolean) => {
      if (k === "grid") { const g = cur(); const next = { ...g }; if (on) delete next.noGrid; else next.noGrid = true; if (readOnly) putWb(withSheet(wbRef.current, wbRef.current.active, next)); else commit(next); }
      if (k === "heads") setHeads(on);
      if (k === "fx") setFx(on);
      if (k === "formulas") setFormulas(on);
      back();
    },
  });
  const viewFlags = useMemo(() => ({ grid: !sheet.noGrid, heads, fx, formulas, set: setViewFlag.set }), [sheet.noGrid, heads, fx, formulas, setViewFlag]);

  // ── Çizim hazırlığı ───────────────────────────────────────────────────────
  const activeCell = getCell(sheet, active.r, active.c);
  const activeMerge = mergeMap.get(key(active.r, active.c));
  const selLabel = nameBox ?? rangeText(range.r1, range.c1, activeMerge && range.r2 === activeMerge.r2 && range.c2 === activeMerge.c2 ? range.r1 : range.r2, activeMerge && range.r2 === activeMerge.r2 && range.c2 === activeMerge.c2 ? range.c1 : range.c2);
  const va = activeStyle.va ?? sheet.va ?? (activeStyle.w ? "t" : "m");

  /* Formülleri göster: hesaplanan değerin yerine formülün kendisi çizilir. */
  const drawValues = useMemo(() => {
    if (!formulas) return values;
    const out = new Map(values);
    for (const [k, cell] of Object.entries(sheet.cells)) if (cell.f) out.set(k, cell.f);
    return out;
  }, [formulas, values, sheet.cells]);

  const stats = useMemo(() => {
    const n = range;
    if (n.r1 === n.r2 && n.c1 === n.c2) return null;
    let filledCount = 0, count = 0, total = 0;
    const take = (v: Scalar | undefined) => {
      if (v === undefined || v === "" || isError(v)) return;
      filledCount++;
      if (typeof v === "number") { count++; total += v; }
    };
    if ((n.r2 - n.r1 + 1) * (n.c2 - n.c1 + 1) > 50_000) {
      for (const [k, v] of values) {
        const sep = k.indexOf(":"), r = Number(k.slice(0, sep)), c = Number(k.slice(sep + 1));
        if (r >= n.r1 && r <= n.r2 && c >= n.c1 && c <= n.c2 && !hidden?.has(r)) take(v);
      }
    } else for (let r = n.r1; r <= n.r2; r++) { if (hidden?.has(r)) continue; for (let c = n.c1; c <= n.c2; c++) take(values.get(key(r, c))); }
    return filledCount ? { filledCount, count, total } : null;
  }, [range, values, hidden]);
  const fmt = (x: number) => x.toLocaleString("tr-TR", { maximumFractionDigits: 2 });

  const refs = editing?.draft.startsWith("=") ? refsOf(editing.draft).filter((x) => !x.sheet || x.sheet.toLocaleLowerCase("tr") === sheet.name.toLocaleLowerCase("tr")) : [];

  type Zone = "body" | "rows" | "cols" | "corner";
  const zoneOf = (r: number, c: number): Zone => (r < fr ? (c < fc ? "corner" : "rows") : c < fc ? "cols" : "body");
  /** Dikdörtgen bu bölgeye değiyor mu? (dondurulanlar yalnız kendi payını çizer) */
  const touches = (zone: Zone, n: Sel) =>
    zone === "body" ? n.r2 >= fr && n.c2 >= fc : zone === "rows" ? n.r1 < fr && n.c2 >= fc : zone === "cols" ? n.c1 < fc && n.r2 >= fr : n.r1 < fr && n.c1 < fc;
  const rect = (n: Sel) => {
    const x = lefts[Math.min(n.c1, sheet.cols)], y = tops[Math.min(n.r1, sheet.rows)];
    return { x, y, w: lefts[Math.min(n.c2 + 1, sheet.cols)] - x, h: tops[Math.min(n.r2 + 1, sheet.rows)] - y };
  };
  const frame = (n: Sel, pad = 0): React.CSSProperties => {
    const b = rect(n);
    const left = Math.max(0, b.x - 1 - pad), top = Math.max(0, b.y - 1 - pad);
    return { position: "absolute", left, top, width: b.x + b.w + pad - left, height: b.y + b.h + pad - top, pointerEvents: "none", boxSizing: "border-box" };
  };

  /** Seçim, formül çerçeveleri, kopyalama çizgisi, doldurma ve süzgeç okları. */
  const marks = (zone: Zone) => {
    const one = activeMerge ? { r1: activeMerge.r1, c1: activeMerge.c1, r2: activeMerge.r2, c2: activeMerge.c2 } : { r1: active.r, c1: active.c, r2: active.r, c2: active.c };
    const b = rect(range), a = rect(one);
    const multi = b.w !== a.w || b.h !== a.h;
    /* Görselli hücrede çerçeve GÖRSELİN kendisine çizilir: küçük çapa hücresi
       hangi satırın seçili olduğunu söylemiyordu (Sıraç, 2026-09-06). */
    const img = !multi && activeCell?.img ? { ...one, r2: Math.min(sheet.rows - 1, active.r + (activeCell.img.rs ?? 1) - 1), c2: Math.min(sheet.cols - 1, active.c + (activeCell.img.cs ?? 1) - 1) } : null;
    const target = fillTo ? { r1: range.r1, c1: range.c1, r2: Math.max(range.r2, fillTo.r), c2: Math.max(range.c2, fillTo.c) } : null;
    return (
      <>
        {touches(zone, range) && b.w > 0 && b.h > 0 && (
          <>
            {multi && (
              <div
                style={{
                  position: "absolute", left: b.x, top: b.y, width: b.w, height: b.h, pointerEvents: "none", background: "rgba(16,124,65,.11)",
                  clipPath: `path(evenodd,"M0 0H${b.w}V${b.h}H0ZM${a.x - b.x} ${a.y - b.y}h${a.w}v${a.h}h${-a.w}Z")`,
                }}
              />
            )}
            {!editing && <div style={{ ...frame(img ?? range, 1), border: `2px solid ${GREEN}` }} />}
          </>
        )}
        {mark && mark.sheetId === sheet.id && touches(zone, mark.range) && <div className="af-ants" style={frame(mark.range, 1)} />}
        {target && touches(zone, target) && <div style={{ ...frame(target, 1), border: "1px dashed #5b6872" }} />}
        {refs.map((x, i) => touches(zone, x) && (
          <div key={`${x.start}`} style={{ ...frame(x, 0), border: `2px solid ${REF_COLORS[i % REF_COLORS.length]}`, background: `${REF_COLORS[i % REF_COLORS.length]}14` }} />
        ))}
        {!readOnly && !editing && zoneOf(range.r2, range.c2) === zone && b.w > 0 && b.h > 0 && (
          <span
            data-own
            onPointerDown={(e) => {
              if (e.button === 2) return;
              e.stopPropagation();
              e.preventDefault();
              pointer.current = { x: e.clientX, y: e.clientY };
              startDrag({ mode: "fill", from: range });
            }}
            onDoubleClick={(e) => { e.preventDefault(); fillDownAuto(); }}
            title="Doldurma tutamacı — aşağı ya da sağa çekin"
            /* touch-action: none — parmakla çekince ızgara kaymasın. */
            style={{ touchAction: "none", left: b.x + b.w - 4, top: b.y + b.h - 4, background: GREEN }}
            className="tap-target absolute! z-[2] size-[7px] cursor-crosshair ring-1 ring-white"
          />
        )}
        {liveFilter && (zone === "rows" || zone === "corner" ? liveFilter.head < fr : liveFilter.head >= fr) && Array.from({ length: liveFilter.c2 - liveFilter.c1 + 1 }, (_, i) => liveFilter.c1 + i)
          .filter((c) => lefts[c + 1] > lefts[c] && (zone === "cols" || zone === "corner" ? c < fc : c >= Math.max(fc, c1) && c <= c2))
          .map((c) => {
            const on = !!liveFilter.off[c];
            return (
              <button
                key={`f${c}`}
                type="button"
                data-own
                aria-label={`${colName(c)} sütununu filtrele`}
                title="Filtrele"
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onClick={(e) => { const q = e.currentTarget.getBoundingClientRect(); setFilterPanel({ c, x: q.left, y: q.bottom + 4 }); }}
                className={cn("tap-target absolute! grid size-[17px] place-items-center rounded-[3px] border shadow-control", on ? "border-[var(--office)] bg-[var(--office)] text-white" : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink")}
                style={{ left: lefts[c + 1] - 20, top: tops[liveFilter.head + 1] - 20 }}
              >
                {on ? <ListFilter size={11} strokeWidth={2.6} aria-hidden /> : <ChevronDown size={12} strokeWidth={2.4} aria-hidden />}
              </button>
            );
          })}
      </>
    );
  };

  /** Hücre içi düzenleme kutusu — hücrenin kendi yazısıyla, metne göre büyür. */
  const editor = () => {
    if (!editing) return null;
    const m = mergeMap.get(key(editing.r, editing.c));
    const b = rect(m ?? { r1: editing.r, c1: editing.c, r2: editing.r, c2: editing.c });
    const st = styleIn(sheet, getCell(sheet, editing.r, editing.c)?.s);
    const longest = editing.draft.split("\n").reduce((x, t) => Math.max(x, epoch > 0 ? textWidth(t, st) : 0), 0);
    const room = Math.max(b.w, (editing.c < fc ? b.x + vw : sLeft + vw) - b.x - 6);
    const w = st?.w ? b.w : Math.min(room, Math.max(b.w, longest + CELL_PAD * 2 + 10));
    const line = linePx(st), rows = editing.draft.split("\n").length;
    const where = st?.va ?? sheet.va ?? (st?.w ? "t" : "m");
    const free = Math.max(0, b.h - rows * line - 1);
    /* Öneri listesi hücrenin altında; ekranın dibindeyse üstünde. */
    const bottom = (editing.r < fr ? b.y : b.y - sTop) + b.h;
    const up = bottom + 250 > vh;
    return (
      <div data-own style={{ position: "absolute", left: gutW + b.x, top: headH + b.y }}>
        <textarea
          ref={editRef}
          rows={1}
          value={editing.draft}
          onChange={(e) => onEditChange(e, "cell")}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onBlur={onEditBlur}
          onKeyDown={onEditKeyDown}
          spellCheck={false}
          aria-label={`${toA1(editing.r, editing.c)} hücresi`}
          className="block resize-none overflow-hidden break-words focus-visible:outline-none!"
          style={{
            ...textCss(st), background: st?.bg ?? "#fff", width: w + 1, minHeight: b.h + 1, marginLeft: -1, marginTop: -1,
            padding: `${where === "b" ? free : where === "m" ? free / 2 : 0}px ${CELL_PAD}px 0`,
            textAlign: st?.a === "c" ? "center" : st?.a === "r" ? "right" : "left", whiteSpace: "pre-wrap",
            boxShadow: `0 0 0 2px ${GREEN}, 0 4px 14px rgba(16,23,28,.18)`,
          }}
        />
        {editing.from === "cell" && helper(up ? { bottom: "100%", marginBottom: 6 } : { top: "100%", marginTop: 6 })}
      </div>
    );
  };
  /** İşlev önerileri ya da yazılan işlevin örneği. */
  const helper = (style: React.CSSProperties) => {
    if (options.length > 0) {
      return (
        <ul role="listbox" aria-label="İşlev önerileri" className="absolute left-0 z-[3] w-72 overflow-hidden rounded-[8px] border border-hairline bg-surface py-1 text-[13px] shadow-pop" style={style}>
          {options.map((f, i) => (
            <li key={f.group + f.name} role="option" aria-selected={i === pick}>
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); acceptOption(i); }}
                className={cn("flex w-full items-baseline gap-2 px-3 py-1.5 text-left", i === pick ? "bg-[var(--office-soft)]" : "hover:bg-[var(--office-faint)]")}
              >
                <span className="font-semibold text-ink">{f.name}</span>
                <span className="min-w-0 truncate text-[12px] text-subtle">{f.sample.slice(f.name.length)}</span>
              </button>
            </li>
          ))}
        </ul>
      );
    }
    if (!hintFn) return null;
    return <p className="absolute left-0 z-[3] w-max max-w-[420px] rounded-[6px] border border-hairline bg-surface px-2.5 py-1.5 text-[12.5px] text-muted shadow-pop" style={style}>{hintFn.sample}</p>;
  };

  const regionProps = { sheet, values: drawValues, tops, lefts, merges: mergeMap, mergeList, imageUrls, found, editKey, epoch };
  const headCls = (on: boolean, full: boolean) => cn(
    "absolute! grid select-none place-items-center text-[12.5px] tabular-nums",
    full ? "bg-[var(--office)] font-semibold text-white" : on ? "bg-[var(--office-soft)] font-semibold text-[var(--office-dark)]" : "bg-[#f3f5f6] text-muted hover:bg-[#e6eaec]",
  );
  const fullCols = range.r1 === 0 && range.r2 === sheet.rows - 1, fullRows = range.c1 === 0 && range.c2 === sheet.cols - 1;
  const colHead = (c: number) => lefts[c + 1] > lefts[c] && (
    <div
      key={c}
      data-own
      onMouseDown={(e) => headDown(e, "col", c)}
      onContextMenu={(e) => openMenu(e, "col", c)}
      title={`${colName(c)} sütunu`}
      className={cn(headCls(c >= range.c1 && c <= range.c2, fullCols && c >= range.c1 && c <= range.c2), "cursor-pointer")}
      style={{ left: gutW + lefts[c], top: 0, width: lefts[c + 1] - lefts[c], height: headH, borderRight: "1px solid #cfd6da", borderBottom: c >= range.c1 && c <= range.c2 ? `2px solid ${GREEN}` : "1px solid #bcc5ca" }}
    >
      {colName(c)}
      {/* Gizli sütunun yeri: iki çizgi. */}
      {c > 0 && lefts[c] === lefts[c - 1] && <span aria-hidden className="absolute inset-y-1 left-[2px] w-[2px] bg-subtle" />}
      {!readOnly && (
        <span
          data-own
          onPointerDown={(e) => startResize(e, "col", c)}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onDoubleClick={() => autoFit("col", c)}
          title="Genişliği ayarla — çift tık: içeriğe sığdır"
          style={{ touchAction: "none" }}
          className="absolute -right-[4px] top-0 z-[1] h-full w-[8px] cursor-col-resize pointer-coarse:-right-[8px] pointer-coarse:w-[16px]"
        />
      )}
    </div>
  );
  const rowHead = (r: number) => tops[r + 1] > tops[r] && (
    <div
      key={r}
      data-own
      onMouseDown={(e) => headDown(e, "row", r)}
      onContextMenu={(e) => openMenu(e, "row", r)}
      className={cn(headCls(r >= range.r1 && r <= range.r2, fullRows && r >= range.r1 && r <= range.r2), "cursor-pointer overflow-hidden")}
      style={{ left: 0, top: headH + tops[r], width: gutW, height: tops[r + 1] - tops[r], borderBottom: "1px solid #cfd6da", borderRight: r >= range.r1 && r <= range.r2 ? `2px solid ${GREEN}` : "1px solid #bcc5ca" }}
    >
      {r + 1}
      {r > 0 && tops[r] === tops[r - 1] && <span aria-hidden className="absolute inset-x-1.5 top-[2px] h-[2px] bg-subtle" />}
      {!readOnly && (
        <span
          data-own
          onPointerDown={(e) => startResize(e, "row", r)}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onDoubleClick={() => autoFit("row", r)}
          title="Yüksekliği ayarla — çift tık: içeriğe sığdır"
          style={{ touchAction: "none" }}
          className="absolute bottom-0 left-0 z-[1] h-[5px] w-full cursor-row-resize pointer-coarse:h-[12px]"
        />
      )}
    </div>
  );
  const span = (a: number, b: number) => (b >= a ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : []);
  /** Sıfır boyutlu yapışkan çapa: kaydırınca yerinde kalan katman. */
  const anchor = (cls: string, children: React.ReactNode) => <div className={cn("sticky", cls)} style={{ width: 0, height: 0 }}>{children}</div>;
  const box = (w: number, h: number): React.CSSProperties => ({ position: "absolute", left: gutW, top: headH, width: w, height: h, overflow: "clip", background: "#fff" });
  const editZone = editing ? zoneOf(editing.r, editing.c) : null;

  const imgCell = !!activeCell?.img;
  const modeText = painting ? "Biçimi uygulamak için hücre seçin" : editing ? (editing.quick ? "Giriş" : "Düzenle") : mark ? `Hedefi seçip ${keyLabel("V")} ile yapıştırın` : "Hazır";
  const flagUndo = hist.undo, flagRedo = hist.redo;
  const can = useMemo(() => ({ undo: flagUndo, redo: flagRedo }), [flagUndo, flagRedo]);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-surface">
      <style dangerouslySetInnerHTML={{ __html: ANTS_CSS }} />

      <RibbonM
        tab={tab} onTab={setTab} readOnly={readOnly} s={activeStyle} va={va} cmd={cmd} view={viewFlags} can={can} painting={painting}
        merged={!!activeMerge} frozen={!!(sheet.frozen || sheet.frozenC)} filtering={!!liveFilter} filtered={!!hidden} finding={!!find}
        hasImage={imgCell} pen={pen} rowPt={rowHeight(sheet, active.r) * 0.75} colCh={Math.max(0, (colWidth(sheet, active.c) - 5) / 7)}
      />

      {/* ── Formül çubuğu ────────────────────────────────────────────────── */}
      {fx && (
        <div className="relative z-[2] flex shrink-0 items-stretch gap-1.5 border-y border-line bg-[#f0f2f3] px-1.5 py-1 sm:px-2">
          <input
            value={selLabel}
            onFocus={(e) => { setNameBox(selLabel); requestAnimationFrame(() => e.target.select()); }}
            onChange={(e) => setNameBox(e.target.value)}
            onBlur={() => setNameBox(null)}
            onKeyDown={(e) => {
              if (e.key === "Escape") { setNameBox(null); focusGrid(); }
              if (e.key !== "Enter") return;
              /* "D14", "A1:C5" ya da "D:D" yazıp Enter: oraya gider. */
              const [a, b] = (nameBox ?? "").trim().split(":");
              const p = parseA1(a ?? ""), q = b ? parseA1(b) : p, g = cur();
              const col = !p && /^[a-z]{1,3}$/i.test(a ?? "") ? colIndex(a) : -1;
              if (p && q && p.r < MAX_ROWS && p.c < MAX_COLS) {
                if (Math.max(p.r, q.r) >= g.rows || Math.max(p.c, q.c) >= g.cols) putWb(withSheet(wbRef.current, wbRef.current.active, { ...g, rows: Math.min(MAX_ROWS, Math.max(g.rows, p.r + 50, q.r + 1)), cols: Math.min(MAX_COLS, Math.max(g.cols, p.c + 5, q.c + 1)) }));
                select({ r1: p.r, c1: p.c, r2: Math.min(MAX_ROWS - 1, q.r), c2: Math.min(MAX_COLS - 1, q.c) });
                requestAnimationFrame(() => reveal(p.r, p.c));
              } else if (col >= 0 && col < g.cols) { select({ r1: 0, c1: col, r2: g.rows - 1, c2: col }); reveal(0, col); }
              setNameBox(null);
              focusGrid();
            }}
            aria-label="Ad kutusu — hücreye git"
            title="Ad kutusu — D14 yazıp Enter'a basın"
            spellCheck={false}
            className="h-[26px] w-[92px] shrink-0 rounded-[4px] border border-line bg-surface px-2 text-[13px] tabular-nums text-ink focus:border-[var(--office)] focus-visible:outline-none! pointer-coarse:h-9 max-sm:w-[64px]"
          />
          <span className="flex shrink-0 items-center gap-0.5 rounded-[4px] border border-line bg-surface px-1">
            <button type="button" aria-label="Vazgeç" title="Vazgeç (Esc)" disabled={!editing} onMouseDown={(e) => e.preventDefault()} onClick={() => stopEdit(false, undefined, true)} className="grid size-6 place-items-center rounded-[4px] text-danger transition-colors duration-100 enabled:hover:bg-danger-soft disabled:text-line-strong pointer-coarse:size-8"><X size={14} strokeWidth={2.4} aria-hidden /></button>
            <button type="button" aria-label="Onayla" title="Onayla (Enter)" disabled={!editing} onMouseDown={(e) => e.preventDefault()} onClick={() => stopEdit(true, undefined, true)} className="grid size-6 place-items-center rounded-[4px] text-[15px] font-semibold text-[var(--office)] transition-colors duration-100 enabled:hover:bg-[var(--office-soft)] disabled:text-line-strong pointer-coarse:size-8">✓</button>
            <button type="button" aria-label="İşlev ekle" title="İşlev ekle — Formüller sekmesi" disabled={readOnly} onMouseDown={(e) => e.preventDefault()} onClick={() => setTab("formuller")} className="grid size-6 place-items-center rounded-[4px] font-serif text-[14px] italic text-ink transition-colors duration-100 enabled:hover:bg-[#e9edef] disabled:text-line-strong pointer-coarse:size-8">fx</button>
          </span>
          <div className="relative min-w-0 flex-1">
            <textarea
              ref={fxRef}
              rows={1}
              value={editing ? editing.draft : (activeCell?.f ?? activeCell?.v ?? "")}
              readOnly={readOnly}
              onFocus={() => { if (!editingRef.current && !readOnly) startEdit(active.r, active.c, undefined, "fx"); }}
              onChange={(e) => onEditChange(e, "fx")}
              onSelect={(e) => { if (editing) setCaret(e.currentTarget.selectionStart); }}
              onBlur={onEditBlur}
              onKeyDown={onEditKeyDown}
              spellCheck={false}
              aria-label="Formül çubuğu"
              className={cn(
                "block w-full resize-none rounded-[4px] border border-line bg-surface py-[3px] pl-2.5 pr-8 text-[13.5px] leading-[18px] text-ink focus:border-[var(--office)] focus-visible:outline-none! max-md:pointer-coarse:text-[16px]",
                fxTall ? "h-[92px] overflow-y-auto" : "h-[26px] overflow-hidden whitespace-pre pointer-coarse:h-9 pointer-coarse:py-2",
              )}
            />
            <button
              type="button" aria-label={fxTall ? "Formül çubuğunu daralt" : "Formül çubuğunu genişlet"} title={fxTall ? "Daralt" : "Genişlet"}
              onMouseDown={(e) => e.preventDefault()} onClick={() => setFxTall((v) => !v)}
              className="absolute right-0.5 top-0.5 grid size-[22px] place-items-center rounded-[4px] text-subtle transition-colors duration-100 hover:bg-[#e9edef] hover:text-ink pointer-coarse:size-8"
            >
              {fxTall ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
            </button>
            {editing?.from === "fx" && helper({ top: "100%", marginTop: 4 })}
          </div>
        </div>
      )}

      {/* ── Bul ──────────────────────────────────────────────────────────── */}
      {find && (
        <div role="search" className="flex shrink-0 items-center gap-1.5 border-b border-line bg-surface px-2 py-1.5">
          <Search size={15} className="ml-1 shrink-0 text-subtle" aria-hidden />
          <input
            ref={findRef}
            value={find.query}
            onChange={(e) => {
              const query = e.target.value;
              setFind({ query, index: 0 });
              const first = matchesOf(query)[0];
              if (first) goTo(first.r, first.c);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); gotoMatch(matches, find.index + (e.shiftKey ? -1 : 1)); }
              else if (e.key === "Escape") { e.preventDefault(); closeFind(); }
              else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") { e.preventDefault(); e.currentTarget.select(); }
            }}
            placeholder="Tabloda bul"
            aria-label="Tabloda bul"
            className="h-8 min-w-0 flex-1 rounded-[5px] border border-line bg-surface px-2.5 text-[13.5px] text-ink placeholder:text-subtle focus:border-[var(--office)] focus-visible:outline-none! sm:max-w-xs max-md:pointer-coarse:text-[16px] pointer-coarse:h-10"
          />
          <span className="min-w-[3.5rem] shrink-0 text-center text-[12.5px] tabular-nums text-muted" aria-live="polite">
            {find.query.trim() ? (matches.length ? `${Math.min(find.index, matches.length - 1) + 1}/${matches.length}` : "Yok") : ""}
          </span>
          {([[-1, ChevronUp, "Önceki (⇧Enter)"], [1, ChevronDown, "Sonraki (Enter)"]] as const).map(([d, Icon, t]) => (
            <button key={t} type="button" title={t} aria-label={t} disabled={!matches.length} onMouseDown={(e) => e.preventDefault()} onClick={() => gotoMatch(matches, find.index + d)} className="grid size-8 place-items-center rounded-[5px] text-muted transition-colors duration-100 hover:bg-[#e9edef] hover:text-ink disabled:opacity-40 pointer-coarse:size-10"><Icon size={16} aria-hidden /></button>
          ))}
          <button type="button" title="Kapat (Esc)" aria-label="Aramayı kapat" onClick={closeFind} className="grid size-8 place-items-center rounded-[5px] text-muted transition-colors duration-100 hover:bg-[#e9edef] hover:text-ink pointer-coarse:size-10"><X size={16} aria-hidden /></button>
        </div>
      )}

      {/* ── Izgara ───────────────────────────────────────────────────────── */}
      <div
        ref={scrollRef}
        tabIndex={0}
        role="grid"
        aria-label={`${sheet.name} sayfası`}
        aria-readonly={readOnly || undefined}
        aria-rowcount={sheet.rows}
        aria-colcount={sheet.cols}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        onMouseDown={onMouseDown}
        onContextMenu={(e) => { if (!(e.target as HTMLElement).closest("[data-own]")) openMenu(e, "cell"); }}
        onCopy={(e) => onCopyCut(e, false)}
        onCut={(e) => onCopyCut(e, true)}
        onPaste={onPaste}
        onErrorCapture={onImageError}
        onDragOver={(e) => { if (!readOnly && e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
        onDrop={(e) => {
          if (readOnly || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          const files = [...e.dataTransfer.files].filter(isImageFile);
          if (!files.length) return;
          const hit = cellAt(e.clientX, e.clientY) ?? undefined;
          if (hit) goTo(hit.r, hit.c);
          void uploadImages(files, hit);
        }}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-white focus-visible:outline-none!"
        style={{ cursor: painting ? "copy" : "cell" }}
      >
        <div style={{ position: "relative", zoom: z, width: gutW + totalW + 24, height: headH + totalH + 24 }}>
          {heads && anchor("left-0 top-0 z-[8]", (
            <button
              type="button"
              data-own
              aria-label="Tümünü seç"
              title={`Tümünü seç (${keyLabel("A")})`}
              tabIndex={-1}
              onMouseDown={(e) => { e.preventDefault(); stopEdit(true); select({ r1: 0, c1: 0, r2: sheet.rows - 1, c2: sheet.cols - 1 }); scrollRef.current?.focus({ preventScroll: true }); }}
              className="absolute bg-[#f3f5f6] hover:bg-[#e6eaec]"
              style={{ left: 0, top: 0, width: gutW, height: headH, borderRight: "1px solid #bcc5ca", borderBottom: "1px solid #bcc5ca" }}
            >
              <span aria-hidden className="absolute bottom-[3px] right-[3px] border-[6px] border-transparent border-b-[#a9b4ba] border-r-[#a9b4ba]" />
            </button>
          ))}
          {heads && fc > 0 && anchor("left-0 top-0 z-[7]", span(0, fc - 1).map(colHead))}
          {heads && anchor("top-0 z-[6]", span(c1, c2).map(colHead))}
          {heads && fr > 0 && anchor("left-0 top-0 z-[7]", span(0, fr - 1).map(rowHead))}
          {heads && anchor("left-0 z-[5]", span(r1, r2).map(rowHead))}

          {fr > 0 && fc > 0 && anchor("left-0 top-0 z-[4]", <div style={box(frozenW, frozenH)}><Region {...regionProps} r1={0} r2={fr - 1} c1={0} c2={fc - 1} />{marks("corner")}</div>)}
          {fr > 0 && anchor("top-0 z-[3]", (
            <>
              <div style={box(totalW, frozenH)}><Region {...regionProps} r1={0} r2={fr - 1} c1={c1} c2={c2} />{marks("rows")}</div>
              <div aria-hidden style={{ position: "absolute", left: gutW, top: headH + frozenH - 1, width: totalW, borderTop: "1px solid #7f8b92" }} />
            </>
          ))}
          {fc > 0 && anchor("left-0 z-[2]", (
            <>
              <div style={box(frozenW, totalH)}><Region {...regionProps} r1={r1} r2={r2} c1={0} c2={fc - 1} />{marks("cols")}</div>
              <div aria-hidden style={{ position: "absolute", left: gutW + frozenW - 1, top: headH, height: totalH, borderLeft: "1px solid #7f8b92" }} />
            </>
          ))}
          {fr > 0 && fc > 0 && anchor("left-0 top-0 z-[4]", <div aria-hidden style={{ position: "absolute", left: gutW + frozenW - 1, top: headH, height: frozenH, borderLeft: "1px solid #7f8b92" }} />)}

          <div style={{ position: "absolute", left: gutW, top: headH, width: totalW, height: totalH, isolation: "isolate" }}>
            <Region {...regionProps} r1={r1} r2={r2} c1={c1} c2={c2} />
            {marks("body")}
          </div>

          {/* Düzenleme kutusu kendi katmanında: dondurulmuş bölgenin kırpması
              uzun metni kesmesin, kaydırınca da sökülmesin. */}
          {editZone === "body" && <div className="absolute left-0 top-0 z-[1]">{editor()}</div>}
          {editZone === "rows" && anchor("top-0 z-[4]", editor())}
          {editZone === "cols" && anchor("left-0 z-[4]", editor())}
          {editZone === "corner" && anchor("left-0 top-0 z-[4]", editor())}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{`${toA1(active.r, active.c)} ${activeCell ? shownText(active.r, active.c, activeCell) : "boş"}`}</p>

      <TabsM sheets={wb.sheets} active={wb.active} readOnly={readOnly} cmd={tabs} />

      <OfficeStatusBar
        right={
          <>
            {stats && (
              <span className="flex items-center gap-4 text-ink max-sm:gap-2.5">
                {stats.count > 0 && <span className="max-sm:hidden">Ortalama: {fmt(stats.total / stats.count)}</span>}
                <span>Say: {stats.filledCount.toLocaleString("tr-TR")}</span>
                {stats.count > 0 && <span>Toplam: {fmt(stats.total)}</span>}
              </span>
            )}
            <OfficeZoom value={zoom} onChange={setZoom} />
          </>
        }
      >
        {uploading ? (
          <span role="status" className="inline-flex items-center gap-1.5 font-medium text-ink"><Loader2 size={12} className="animate-spin" aria-hidden /> Görsel yükleniyor {uploading.done}/{uploading.total}</span>
        ) : notice ? (
          <span role="status" className="truncate font-medium text-ink" title={notice}>{notice}</span>
        ) : evaluated.failed ? (
          <span className="truncate font-medium text-danger">Tablo hesaplanamadı</span>
        ) : (
          <>
            <span className="truncate">{readOnly ? "Salt okunur" : modeText}</span>
            {hidden && liveFilter && <span className="truncate font-medium text-ink">{liveFilter.r2 - liveFilter.r1 + 1} kayıttan {liveFilter.r2 - liveFilter.r1 + 1 - liveFilter.hidden.size} tanesi bulundu</span>}
          </>
        )}
      </OfficeStatusBar>

      {sizeTip && <div role="status" className="pointer-events-none fixed z-[70] rounded-[4px] border border-line bg-surface px-2 py-1 text-[12px] tabular-nums text-ink shadow-pop" style={{ left: sizeTip.x, top: sizeTip.y }}>{sizeTip.text}</div>}

      {/* ── Sağ tık menüsü ───────────────────────────────────────────────── */}
      {menu && !readOnly && (() => {
        const close = () => { setMenu(null); };
        const go = (f: () => void) => () => { close(); f(); back(); };
        const allRows = range.r1 === 0 && range.r2 === sheet.rows - 1, allCols = range.c1 === 0 && range.c2 === sheet.cols - 1;
        const rowsN = selRows(range), nC = range.c2 - range.c1 + 1;
        const url = linkAt(active.r, active.c);
        return (
          <Pop x={menu.x} y={menu.y} label="Hücre işlemleri" onClose={close} className="w-64">
            <MItem hint={keyLabel("X")} onClick={go(() => void writeClipboard(true))}>Kes</MItem>
            <MItem hint={keyLabel("C")} onClick={go(() => void writeClipboard(false))}>Kopyala</MItem>
            <MItem hint={keyLabel("V")} onClick={go(() => void paste("all"))}>Yapıştır</MItem>
            <MItem onClick={go(() => void paste("values"))}>Değerleri yapıştır</MItem>
            {(menu.kind === "row" || (menu.kind === "cell" && !allRows)) && rowsN.length > 0 && (
              <>
                <MSep />
                <MItem onClick={go(() => insert("above"))}>{rowsN.length > 1 ? `Üste ${rowsN.length} satır ekle` : "Üste satır ekle"}</MItem>
                <MItem onClick={go(() => insert("below"))}>{rowsN.length > 1 ? `Alta ${rowsN.length} satır ekle` : "Alta satır ekle"}</MItem>
                {/* HANGİ satır olduğu YAZILIR: kocaman bir görselin altında
                    seçim belirsizleşiyordu (Sıraç, 2026-09-06). */}
                <MItem danger onClick={go(() => remove("rows"))}>{rowsN.length > 1 ? `${rowsN.length} satırı sil (${range.r1 + 1}–${range.r2 + 1})` : `${rowsN[0] + 1}. satırı sil`}</MItem>
              </>
            )}
            {(menu.kind === "col" || (menu.kind === "cell" && !allCols)) && (
              <>
                <MSep />
                <MItem onClick={go(() => insert("left"))}>{nC > 1 ? `Sola ${nC} sütun ekle` : "Sola sütun ekle"}</MItem>
                <MItem onClick={go(() => insert("right"))}>{nC > 1 ? `Sağa ${nC} sütun ekle` : "Sağa sütun ekle"}</MItem>
                <MItem danger onClick={go(() => remove("cols"))}>{nC > 1 ? `${nC} sütunu sil (${colName(range.c1)}–${colName(range.c2)})` : `${colName(range.c1)} sütununu sil`}</MItem>
              </>
            )}
            {menu.kind !== "cell" && (
              <>
                <MSep />
                <MItem onClick={go(() => fit(menu.kind === "row" ? "row" : "col"))}>İçeriğe sığdır</MItem>
                <MItem onClick={go(() => hide(menu.kind === "row" ? "row" : "col", true))}>Gizle</MItem>
                <MItem onClick={go(() => unhideAll(menu.kind === "row" ? "row" : "col"))}>Gizlenenleri göster</MItem>
              </>
            )}
            {menu.kind !== "row" && (
              <>
                <MSep />
                <MItem onClick={go(() => sort(1))}>{colName(active.c)} sütununa göre A&apos;dan Z&apos;ye sırala</MItem>
                <MItem onClick={go(() => sort(-1))}>{colName(active.c)} sütununa göre Z&apos;den A&apos;ya sırala</MItem>
                <MItem onClick={() => { const at = { c: active.c, x: menu.x, y: menu.y }; close(); toggleFilter(at); }}>{colName(active.c)} sütununu filtrele</MItem>
              </>
            )}
            {menu.kind === "cell" && (
              <>
                <MSep />
                <MItem onClick={go(() => merge(activeMerge ? "split" : "merge"))} disabled={!activeMerge && range.r1 === range.r2 && range.c1 === range.c2}>{activeMerge ? "Hücreleri çöz" : "Hücreleri birleştir"}</MItem>
                <MItem onClick={() => { close(); setPickerOpen(true); }}>Resim ekle</MItem>
                {imgCell && (
                  <>
                    <MItem onClick={go(() => imageSize(1))}>Resmi büyüt</MItem>
                    <MItem onClick={go(() => imageSize(-1))}>Resmi küçült</MItem>
                    <MItem onClick={go(() => clear("images"))}>Resmi kaldır</MItem>
                  </>
                )}
                <MItem hint={keyLabel("K")} onClick={() => { close(); editLink(); }}>{activeCell?.href ? "Bağlantıyı düzenle" : "Bağlantı ekle"}</MItem>
                {url && <MItem hint={`${keyLabel("")} tık`} onClick={go(() => openLink(url))}>Bağlantıyı aç</MItem>}
              </>
            )}
            <MSep />
            <MItem hint="Delete" onClick={go(() => clear("contents"))}>İçeriği temizle</MItem>
            <MItem danger onClick={go(() => clear("all"))}>İçeriği ve biçimi temizle</MItem>
          </Pop>
        );
      })()}

      {filterPanel && liveFilter && (
        <FilterPanel
          key={filterPanel.c}
          x={filterPanel.x}
          y={filterPanel.y}
          title={shownText(liveFilter.head, filterPanel.c, getCell(sheet, liveFilter.head, filterPanel.c) ?? {}) || `${colName(filterPanel.c)} sütunu`}
          values={filterValues(filterPanel.c)}
          off={liveFilter.off[filterPanel.c] ?? []}
          readOnly={readOnly}
          onSort={(d) => { const c = filterPanel.c; setFilterPanel(null); sort(d, c); focusGrid(); }}
          onApply={(off) => applyFilter(filterPanel.c, off)}
          onClose={() => { setFilterPanel(null); focusGrid(); }}
        />
      )}

      <Overlay
        open={!!link}
        onClose={() => { setLink(null); focusGrid(); }}
        title="Bağlantı"
        size="sm"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button variant="secondary" onClick={() => { setLink(null); focusGrid(); }}>Vazgeç</Button>
            <Button onClick={saveLink}>Kaydet</Button>
          </div>
        }
      >
        <form onSubmit={(e) => { e.preventDefault(); saveLink(); }} className="flex flex-col gap-4">
          <Field label="Adres"><TextInput autoFocus value={link?.url ?? ""} onChange={(e) => setLink((l) => l && { ...l, url: e.target.value })} placeholder="https://" inputMode="url" /></Field>
          <Field label="Görünen metin"><TextInput value={link?.text ?? ""} onChange={(e) => setLink((l) => l && { ...l, text: e.target.value })} /></Field>
          <button type="submit" className="hidden" />
        </form>
      </Overlay>

      {/* Drive görsel seçici — hücreye kimlik yazar, bayt değil. */}
      <ImagePicker open={pickerOpen} onClose={() => { setPickerOpen(false); focusGrid(); }} onPick={(im) => putImages([im])} onPickMany={(list) => putImages(list)} />
      {dialog}
    </div>
  );
}
