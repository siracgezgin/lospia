import { CM } from "./setup";

/**
 * YAZININ SÖZLÜĞÜ ve DOM yardımcıları — Word'ün yazı tipi, punto, satır aralığı,
 * renk ve stil listeleri; seçimin biçimini okuyan ve düzelten saf işlevler.
 */

/* ── Yazı tipi ve punto ────────────────────────────────────────────────── */

/** Değerler temizleyicinin `font-family` kalıbına uyar. Calibri cihazda yoksa
 *  aynı ölçülerdeki Carlito gelir (bkz. word/fonts.ts) — satır ve sayfa
 *  sonları Word'dekiyle aynı yere düşer. */
export const FONTS: { label: string; value: string }[] = [
  { label: "Aptos", value: "Aptos, Calibri, Carlito, sans-serif" },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  { label: "Calibri", value: "Calibri, Carlito, sans-serif" },
  { label: "Calibri Light", value: "Calibri Light, Calibri, Carlito, sans-serif" },
  { label: "Cambria", value: "Cambria, Georgia, serif" },
  { label: "Consolas", value: "Consolas, Menlo, monospace" },
  { label: "Courier New", value: "Courier New, Courier, monospace" },
  { label: "Garamond", value: "Garamond, Georgia, serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Tahoma", value: "Tahoma, Verdana, sans-serif" },
  { label: "Times New Roman", value: "Times New Roman, Times, serif" },
  { label: "Trebuchet MS", value: "Trebuchet MS, sans-serif" },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
];

export const SIZES = ["8", "9", "10", "10.5", "11", "12", "14", "16", "18", "20", "22", "24", "26", "28", "36", "48", "72"];

/** "10.5" → "10,5" */
export const trNum = (v: string | number) => String(v).replace(".", ",");

/* ── Satır aralığı ─────────────────────────────────────────────────────── */

/** Word'ün "tek satır"ı yazı tipinin doğal yüksekliğidir (Calibri: 1,22 em);
 *  CSS'inki puntonun kendisi. Ekranda `line-height`, Word'de çarpan yazılır. */
export const SINGLE_LINE = 1.22;
export const LINE_SPACINGS = [1, 1.08, 1.15, 1.5, 2, 2.5, 3];
export const lineHeightOf = (word: number) => String(Math.round(word * SINGLE_LINE * 1000) / 1000);

/* ── Renk ──────────────────────────────────────────────────────────────── */

/** Office teması: üstte ana renkler, altında tonları. */
export const THEME_COLORS: string[][] = [
  ["#ffffff", "#000000", "#e7e6e6", "#44546a", "#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#5b9bd5", "#70ad47"],
  ["#f2f2f2", "#7f7f7f", "#d0cece", "#d6dce4", "#d9e2f3", "#fbe5d5", "#ededed", "#fff2cc", "#deebf6", "#e2efd9"],
  ["#d8d8d8", "#595959", "#aeabab", "#adb9ca", "#b4c6e7", "#f7cbac", "#dbdbdb", "#fee599", "#bdd7ee", "#c5e0b3"],
  ["#bfbfbf", "#3f3f3f", "#757070", "#8496b0", "#8eaadb", "#f4b183", "#c9c9c9", "#ffd965", "#9cc3e5", "#a8d08d"],
  ["#a5a5a5", "#262626", "#3a3838", "#323f4f", "#2f5496", "#c55a11", "#7b7b7b", "#bf9000", "#2e75b5", "#538135"],
  ["#7f7f7f", "#0c0c0c", "#171616", "#222a35", "#1f3864", "#833c0b", "#525252", "#7f6000", "#1e4e79", "#375623"],
];
export const STANDARD_COLORS = [
  "#c00000", "#ff0000", "#ffc000", "#ffff00", "#92d050", "#00b050", "#00b0f0", "#0070c0", "#002060", "#7030a0",
];
export const MARK_COLORS: { hex: string; label: string }[] = [
  { hex: "#ffff00", label: "Sarı" }, { hex: "#00ff00", label: "Parlak yeşil" }, { hex: "#00ffff", label: "Turkuaz" },
  { hex: "#ff00ff", label: "Pembe" }, { hex: "#0000ff", label: "Mavi" }, { hex: "#ff0000", label: "Kırmızı" },
  { hex: "#000080", label: "Koyu mavi" }, { hex: "#008080", label: "Deniz mavisi" }, { hex: "#008000", label: "Yeşil" },
  { hex: "#800080", label: "Mor" }, { hex: "#800000", label: "Koyu kırmızı" }, { hex: "#808000", label: "Koyu sarı" },
  { hex: "#808080", label: "Gri %50" }, { hex: "#c0c0c0", label: "Gri %25" }, { hex: "#000000", label: "Siyah" },
];

export function hexOf(css: string): string {
  const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:\s*[,/]\s*([\d.]+))?/.exec(css);
  if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) return "";
  return "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("");
}

/* ── Stiller ───────────────────────────────────────────────────────────── */

export type StyleKey = "normal" | "nospacing" | "h1" | "h2" | "h3" | "h4" | "title" | "subtitle" | "quote" | "code";

/** Galerideki sıra = Word'ün Stiller galerisi. `data`: etiketi olmayan paragraf
 *  stili `<p data-style>` olarak saklanır. */
export const STYLES: { key: StyleKey; label: string; tag: string; data?: string }[] = [
  { key: "normal", label: "Normal", tag: "p" },
  { key: "nospacing", label: "Aralık Yok", tag: "p", data: "nospacing" },
  { key: "h1", label: "Başlık 1", tag: "h1" },
  { key: "h2", label: "Başlık 2", tag: "h2" },
  { key: "h3", label: "Başlık 3", tag: "h3" },
  { key: "title", label: "Konu Başlığı", tag: "p", data: "title" },
  { key: "subtitle", label: "Alt Başlık", tag: "p", data: "subtitle" },
  { key: "quote", label: "Alıntı", tag: "blockquote" },
  { key: "h4", label: "Başlık 4", tag: "h4" },
  { key: "code", label: "Kod", tag: "pre" },
];

/* ── İmleçteki biçim ───────────────────────────────────────────────────── */

export interface Fmt {
  bold: boolean; italic: boolean; underline: boolean; strike: boolean; sub: boolean; sup: boolean;
  ul: boolean; ol: boolean;
  style: StyleKey | "";
  align: "left" | "center" | "right" | "justify" | "";
  /** Görünen ad ("Calibri"); listede yoksa tarayıcının verdiği ad. */
  font: string;
  /** Punto — yarım puntoya yuvarlanır. */
  size: string;
  /** Word'ün satır çarpanı (1,08). */
  spacing: number;
  /** Paragraf aralığı (nk) ve girinti (cm). */
  before: number; after: number; left: number; right: number;
  color: string; mark: string;
  link: boolean; inTable: boolean; headRow: boolean;
}

export const NO_FMT: Fmt = {
  bold: false, italic: false, underline: false, strike: false, sub: false, sup: false, ul: false, ol: false,
  style: "", align: "", font: "", size: "", spacing: 0, before: 0, after: 0, left: 0, right: 0,
  color: "", mark: "", link: false, inTable: false, headRow: false,
};

export const sameFmt = (a: Fmt, b: Fmt) => (Object.keys(a) as (keyof Fmt)[]).every((k) => a[k] === b[k]);

const elementOf = (n: Node): HTMLElement | null => (n.nodeType === 1 ? (n as HTMLElement) : n.parentElement);
const round = (n: number, step: number) => Math.round(n / step) * step;

function fontLabel(computed: string): string {
  const first = computed.split(",")[0]?.replace(/["']/g, "").trim() ?? "";
  if (!first || /^carlito/i.test(first)) return "Calibri";
  return FONTS.find((f) => f.label.toLowerCase() === first.toLowerCase())?.label ?? first;
}

function styleOf(block: HTMLElement | null, body: HTMLElement): StyleKey {
  for (let e = block; e && e !== body; e = e.parentElement) {
    const data = e.getAttribute("data-style");
    if (data) { const s = STYLES.find((x) => x.data === data); if (s) return s.key; }
    const s = STYLES.find((x) => !x.data && x.tag !== "p" && x.tag === e.tagName.toLowerCase());
    if (s) return s.key;
  }
  return "normal";
}

/** Seçimin bulunduğu yerdeki biçim; seçim yazının dışındaysa null. */
export function readFmt(body: HTMLElement): Fmt | null {
  const sel = window.getSelection();
  const node = sel?.rangeCount ? sel.anchorNode : null;
  if (!node || !body.contains(node)) return null;
  const q = (c: string) => { try { return document.queryCommandState(c); } catch { return false; } };
  /* Boş gövdede imleç gövdenin kendisindedir; biçim gövdeden okunur. */
  const at = elementOf(node) ?? body;
  const cs = getComputedStyle(at);
  const px = parseFloat(cs.fontSize) || 16;
  const lh = parseFloat(cs.lineHeight);
  const block = at.closest<HTMLElement>(BLOCK_SELECTOR);
  const b = block && body.contains(block) && block !== body ? block : null;
  const bs = b ? getComputedStyle(b) : null;
  const pt = (v: string) => round((parseFloat(v) || 0) * 0.75, 0.5);
  const cm = (v: string) => Math.round(((parseFloat(v) || 0) / CM) * 100) / 100;
  let mark = "";
  for (let e: HTMLElement | null = at; e && e !== b && e !== body && !mark; e = e.parentElement) mark = hexOf(getComputedStyle(e).backgroundColor);
  const ta = (bs ?? cs).textAlign;
  const cell = at.closest("td,th");
  const inTable = !!cell && body.contains(cell);
  return {
    bold: q("bold"), italic: q("italic"), underline: q("underline"),
    strike: q("strikeThrough"), sub: q("subscript"), sup: q("superscript"),
    ul: q("insertUnorderedList"), ol: q("insertOrderedList"),
    style: styleOf(at, body),
    align: ta === "center" ? "center" : ta === "right" || ta === "end" ? "right" : ta === "justify" ? "justify" : "left",
    font: fontLabel(cs.fontFamily),
    size: String(round(px * 0.75, 0.5)),
    spacing: Number.isFinite(lh) ? Math.round((lh / px / SINGLE_LINE) * 100) / 100 : 1,
    before: bs ? pt(bs.marginTop) : 0, after: bs ? pt(bs.marginBottom) : 0,
    left: bs ? cm(bs.marginLeft) : 0, right: bs ? cm(bs.marginRight) : 0,
    color: hexOf(cs.color), mark,
    link: !!at.closest("a"),
    inTable,
    headRow: inTable && !!cell!.closest("table")!.rows[0]?.querySelector("th"),
  };
}

/* ── Blok yardımcıları ─────────────────────────────────────────────────── */

export const BLOCK_SELECTOR = "p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,th,figcaption";
const BLOCK_TAGS = new Set([
  "P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "BLOCKQUOTE", "PRE", "TABLE", "HR", "FIGURE",
]);

/**
 * Kök seviyedeki başıboş metinleri <p> içine alır.
 *
 * Hizalama, girinti ve satır aralığı BLOK üzerinde çalışır; gövdenin ilk
 * satırı çıplak bir metin düğümüyse bu komutlar sessizce hiçbir şey yapmıyordu.
 * Düğümler TAŞINIR (kopyalanmaz), böylece imleç yerinde kalır.
 */
export function ensureParagraphs(el: HTMLElement) {
  const run: ChildNode[] = [];
  const wrap = () => {
    if (!run.length) return;
    const meaningful = run.some((n) => n.nodeType !== 3 || (n.textContent ?? "").trim() !== "");
    if (meaningful) {
      const p = document.createElement("p");
      el.insertBefore(p, run[0]);
      for (const n of run) p.appendChild(n);
    }
    run.length = 0;
  };
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 1 && BLOCK_TAGS.has((node as HTMLElement).tagName)) wrap();
    else run.push(node);
  }
  wrap();
}

/** <font> → <span style>. Temizleyici <font> geçirmez; execCommand hâlâ üretir. */
const FONT_TAG_PT = ["8", "10", "12", "14", "18", "24", "32"];
export function normalizeFontTags(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>("font").forEach((f) => {
    const span = document.createElement("span");
    const face = f.getAttribute("face");
    const color = f.getAttribute("color");
    const size = Number(f.getAttribute("size"));
    if (face) span.style.fontFamily = face;
    if (color) span.style.color = color;
    if (size >= 1 && size <= 7) span.style.fontSize = `${FONT_TAG_PT[size - 1]}pt`;
    while (f.firstChild) span.appendChild(f.firstChild);
    f.replaceWith(span);
  });
}

/** Aralığın dokunduğu EN İÇTEKİ bloklar (dış blok da boyanırsa girinti katlanır). */
export function blocksIn(el: HTMLElement, range: Range | null): HTMLElement[] {
  if (!range || !el.contains(range.commonAncestorContainer)) return [];
  const hit = Array.from(el.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)).filter((n) => range.intersectsNode(n));
  const inner = hit.filter((n) => !hit.some((o) => o !== n && n.contains(o)));
  if (inner.length) return inner;
  const near = elementOf(range.startContainer)?.closest<HTMLElement>(BLOCK_SELECTOR) ?? null;
  return near && near !== el && el.contains(near) ? [near] : [];
}

/** Canlı seçim yazının içindeyse o, değilse (odak bir kutudaysa) saklanan. */
export function liveRange(el: HTMLElement, saved: Range | null): Range | null {
  const sel = window.getSelection();
  const cur = sel?.rangeCount ? sel.getRangeAt(0) : null;
  if (cur && el.contains(cur.commonAncestorContainer)) return cur;
  return saved && el.contains(saved.commonAncestorContainer) ? saved : null;
}

export function closestIn(el: HTMLElement | null, selector: string): HTMLElement | null {
  const sel = window.getSelection();
  const node = sel?.rangeCount ? sel.anchorNode : null;
  if (!el || !node || !el.contains(node)) return null;
  const hit = elementOf(node)?.closest<HTMLElement>(selector) ?? null;
  return hit && hit !== el && el.contains(hit) ? hit : null;
}

export const currentCell = (el: HTMLElement | null) => closestIn(el, "td,th") as HTMLTableCellElement | null;

export function caretIn(node: Node, atEnd = false) {
  const sel = window.getSelection();
  if (!sel) return;
  const r = document.createRange();
  r.selectNodeContents(node);
  r.collapse(!atEnd);
  sel.removeAllRanges();
  sel.addRange(r);
}

/** Tabloda Tab ile bir sonraki hücreye geç. Son hücredeyse `false` (Word: yeni satır). */
export function moveCell(cell: HTMLTableCellElement, dir: 1 | -1): boolean {
  const cells = Array.from(cell.closest("table")!.querySelectorAll<HTMLTableCellElement>("td,th"));
  const next = cells[cells.indexOf(cell) + dir];
  if (!next) return dir < 0;
  caretIn(next);
  return true;
}

/** Bloğun başından imlece kadarki metin; seçim varsa null. */
export function textBeforeCaret(block: HTMLElement): string | null {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed) return null;
  const r = document.createRange();
  r.selectNodeContents(block);
  try { r.setEnd(sel.anchorNode!, sel.anchorOffset); } catch { return null; }
  return r.toString();
}

/** Yazıdaki satır içi stillerin metinleri — `scrubInlined` için "bizimkiler". */
export const inlineStyles = (el: HTMLElement) => new Set(Array.from(el.querySelectorAll<HTMLElement>("span[style]"), (s) => s.getAttribute("style")!));

/**
 * TARAYICININ YAPIŞTIRDIĞI BİÇİM. İki paragraf birleşince, liste açılınca ya
 * da girinti değişince Chrome eski görünüşü korumak için metni
 * `<span style="font-size:21.33px;color:…;font-family:<bütün liste>">` ile
 * sarıyor: başlığı paragrafa bağlayan kullanıcı mavi, iri bir cümleyle
 * kalıyordu. Word'de metin geldiği paragrafın biçimini alır. `known` işlemden
 * ÖNCEKİ stiller: kullanıcının verdiği renk ve punto kalır (kullanıcının
 * puntosu hep `pt`, yazının kendi ölçüleri `px`'tir — bkz. css.ts).
 *
 * YALNIZ ÖZNİTELİK değişir, düğüm sökülmez: canlı yazının yapısını betikle
 * değiştirmek tarayıcının geri al yığınını bozuyor, ⌘Z metin kaybettiriyordu.
 */
export function scrubInlined(el: HTMLElement, known: Set<string>) {
  for (const s of Array.from(el.querySelectorAll<HTMLElement>("span[style]"))) {
    if (known.has(s.getAttribute("style")!)) continue;
    const st = s.style;
    if (/px$/.test(st.fontSize)) st.removeProperty("font-size");
    if (/segoe ui|menlo/i.test(st.fontFamily)) st.removeProperty("font-family");
    if (["#000000", "#2f5496", "#1f3763", "#404040", "#5a5a5a"].includes(hexOf(st.color))) st.removeProperty("color");
    if (/^(transparent|rgba\(0, 0, 0, 0\)|rgb\(242, 242, 242\))$/.test(st.backgroundColor)) st.removeProperty("background-color");
    for (const p of ["letter-spacing", "font-weight", "font-style", "white-space", "text-align", "line-height", "-webkit-tap-highlight-color"]) st.removeProperty(p);
    if (!s.getAttribute("style")) s.removeAttribute("style");
  }
}

/**
 * KAYDEDİLECEK HTML — canlı yazının KOPYASI düzeltilir, kendisine dokunulmaz.
 *   · Paragrafın içindeki blok dışarı alınır: Chrome listeyi `<p><ul>…</ul></p>`
 *     diye kuruyor, bir sonraki açılışta araya boş satırlar giriyordu.
 *   · Biçimi kalmamış <span>'lar atılır.
 */
export function cleanHtml(body: HTMLElement): string {
  const el = body.cloneNode(true) as HTMLElement;
  for (const b of Array.from(el.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6,pre")).reverse()) {
    if (!Array.from(b.children).some((c) => BLOCK_TAGS.has(c.tagName))) continue;
    let run: HTMLElement | null = null;
    for (const n of Array.from(b.childNodes)) {
      if (n.nodeType === 1 && BLOCK_TAGS.has((n as HTMLElement).tagName)) { run = null; b.before(n); continue; }
      if (!run) {
        const image = n.nodeType === 1 && ((n as HTMLElement).tagName === "IMG" || !!(n as HTMLElement).querySelector("img"));
        if (!image && !(n.textContent ?? "").trim()) continue;
        run = b.cloneNode(false) as HTMLElement;
        b.before(run);
      }
      run.append(n);
    }
    b.remove();
  }
  el.querySelectorAll<HTMLElement>("span").forEach((s) => {
    s.style.removeProperty("-webkit-tap-highlight-color");   // Safari'nin yapıştırdığı
    if (!s.getAttribute("style")) s.removeAttribute("style");
    if (!s.attributes.length) s.replaceWith(...Array.from(s.childNodes));
  });
  el.querySelectorAll<HTMLElement>('[style=""]').forEach((x) => x.removeAttribute("style"));
  return el.innerHTML;
}

/**
 * ESKİ YAZILAR. Eski düzenleyicide sayfanın kendi adı h1 sayıldığı için
 * "Başlık 1" düğmesi <h2> yazıyordu. Artık Word'deki gibi Başlık 1 = <h1>;
 * işareti olmayan ve hiç h1 taşımayan yazının başlıkları bir kademe yukarı
 * alınır ki "Başlık 1" yine "Başlık 1" kalsın. Word'den aktarılan yazılar
 * (h1 taşıyanlar) zaten doğru kademededir.
 */
export function upgradeHeadings(el: HTMLElement) {
  if (el.querySelector("h1") || !el.querySelector("h2,h3,h4")) return;
  for (let n = 2; n <= 6; n++) {
    el.querySelectorAll<HTMLElement>(`h${n}`).forEach((h) => {
      const up = document.createElement(`h${n - 1}`);
      for (const a of Array.from(h.attributes)) up.setAttribute(a.name, a.value);
      up.append(...Array.from(h.childNodes));
      h.replaceWith(up);
    });
  }
}

export function escapeHtml(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
