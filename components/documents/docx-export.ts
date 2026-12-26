import { CM, DEFAULT_SETUP, pageBox, type PageSetup } from "@/components/documents/word/setup";
import { SINGLE_LINE } from "@/components/documents/word/dom";

/**
 * YAZI → GERÇEK .docx
 *
 * "Word olarak indir" eskiden HTML'i `.doc` uzantısıyla kaydediyordu: Word
 * açarken "dosya biçimi ile uzantısı uyuşmuyor" diye soruyor, Pages ve
 * telefonlar hiç açmıyor, görseller dosyaya girmiyordu (internet adresi olarak
 * kalıyordu). Burada paket elle kurulur: .docx bir ZIP'tir, içinde birkaç XML.
 *
 * Yeni bağımlılık YOK — `jszip` zaten projede (Excel içe aktarımı kullanıyor)
 * ve yalnız indirme anında yüklenir.
 *
 * Kaynak, editörün CANLI DOM'udur ve biçim HESAPLANMIŞ stilden okunur
 * (getComputedStyle): kalın, italik, renk, punto, yazı tipi nereden gelirse
 * gelsin (etiket, satır içi stil, yapıştırılmış Word biçimi) ekranda ne
 * görünüyorsa o yazılır. Stilin (Normal, Başlık 1…) kendi verdiği biçim
 * TEKRARLANMAZ: Word'de "Başlık 1"i değiştiren kişi bütün başlıkları değiştirir.
 *
 * Taşınanlar: sayfa yönü ve kenar boşlukları, elle konan sayfa sonları,
 * başlıklar ve öteki stiller, paragraf (hiza, satır ve paragraf aralığı,
 * girinti), kalın / italik / altı çizili / üstü çizili / alt-üst simge, yazı
 * tipi, punto, renk, vurgu, bağlantı, madde ve numara listeleri (iç içe),
 * tablo (birleşik hücreler dahil), yatay çizgi, satır sonu ve GÖMÜLÜ görseller.
 */

const TWIP_PER_PX = 15;
const EMU_PER_PX = 9525;
const TWIP_PER_CM = 1440 / 2.54;
const twip = (px: number) => Math.round(px * TWIP_PER_PX);

const BLOCK_TAGS = new Set([
  "P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "BLOCKQUOTE", "TABLE", "HR", "PRE",
  "SECTION", "ARTICLE", "HEADER", "FOOTER", "FIGURE", "FIGCAPTION", "DL", "DT", "DD", "ADDRESS",
]);

const esc = (s: string) =>
  s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "rgb(1, 2, 3)" → "010203"; saydam ya da okunamayan renk null. */
function hex(css: string): string | null {
  const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(css);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
  return [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Ekran yazı tipi Word'de yoksa bozuk ikame olur; arayüz yazı tipi Calibri'ye iner. */
function fontName(family: string): string {
  const first = family.split(",")[0].trim().replace(/^["']|["']$/g, "");
  if (!first || /^(carlito|roboto|inter|system-ui|ui-sans-serif|-apple-system|blinkmacsystemfont|sans-serif|segoe ui)$/i.test(first)) return "Calibri";
  if (/^(ui-monospace|sfmono-regular|menlo|monospace)$/i.test(first)) return "Consolas";
  if (/^(ui-serif|serif)$/i.test(first)) return "Georgia";
  return first;
}

/** Word'ün on beş vurgu rengi kendi adıyla yazılır; ötekiler gölgelendirme olur. */
const HIGHLIGHT: Record<string, string> = {
  FFFF00: "yellow", "00FF00": "green", "00FFFF": "cyan", FF00FF: "magenta", "0000FF": "blue", FF0000: "red",
  "000080": "darkBlue", "008080": "darkCyan", "008000": "darkGreen", "800080": "darkMagenta", "800000": "darkRed",
  "808000": "darkYellow", "808080": "darkGray", C0C0C0: "lightGray", "000000": "black",
};

/* ── Stiller ───────────────────────────────────────────────────────────── */

/** Stilin kendi biçimi — css.ts'teki kuralların Word karşılığı (twip / yarım
 *  nokta). Hesaplanan değer bundan ayrıysa paragrafa ya da harfe yazılır. */
interface Look {
  name: string;
  before: number; after: number; line: number; left: number; right: number; jc: string;
  font: string; half: number; color: string | null; bold: boolean; italic: boolean; track: number;
}
const NORMAL: Look = { name: "Normal", before: 0, after: 160, line: 259, left: 0, right: 0, jc: "left", font: "Calibri", half: 22, color: null, bold: false, italic: false, track: 0 };
const LIGHT = { font: "Calibri Light", after: 0, color: "2F5496" };
const LOOKS: Record<string, Look> = {
  Normal: NORMAL,
  NoSpacing: { ...NORMAL, name: "No Spacing", after: 0, line: 240 },
  ListParagraph: { ...NORMAL, name: "List Paragraph" },
  Heading1: { ...NORMAL, ...LIGHT, name: "heading 1", before: 240, half: 32 },
  Heading2: { ...NORMAL, ...LIGHT, name: "heading 2", before: 40, half: 26 },
  Heading3: { ...NORMAL, ...LIGHT, name: "heading 3", before: 40, half: 24, color: "1F3763" },
  Heading4: { ...NORMAL, ...LIGHT, name: "heading 4", before: 40, half: 22, italic: true },
  Heading5: { ...NORMAL, ...LIGHT, name: "heading 5", before: 40, half: 22 },
  Heading6: { ...NORMAL, ...LIGHT, name: "heading 6", before: 40, half: 22, color: "1F3763" },
  Title: { ...NORMAL, name: "Title", font: "Calibri Light", after: 0, line: 240, half: 56, track: -10 },
  Subtitle: { ...NORMAL, name: "Subtitle", color: "5A5A5A", track: 15 },
  Quote: { ...NORMAL, name: "Quote", before: 200, left: Math.round(1.52 * TWIP_PER_CM), right: Math.round(1.52 * TWIP_PER_CM), jc: "center", color: "404040", italic: true },
  Kod: { ...NORMAL, name: "Kod", font: "Consolas", line: 240, half: 20 },
};

interface ListCtx { numId: number; level: number }
interface Ctx {
  root: HTMLElement;
  /** Bulunulan kabın yazı genişliği (px): sayfa ya da tablo hücresi. */
  avail: number;
  /** Sayfanın yazı yüksekliği (px) — uzun görsel sayfayı aşmasın. */
  tall: number;
  rels: string[];
  media: { name: string; data: ArrayBuffer }[];
  nums: { numId: number; ordered: boolean; start: number }[];
  drawingId: number;
  indent: number;           // twip
  list: ListCtx | null;
  listUsed: boolean;        // bu <li> için numara paragrafı yazıldı mı
  quote: boolean;           // alıntının içindeki paragraf
  look: Look;               // yazılmakta olan paragrafın stili
  link: string | null;      // etkin köprünün ilişki kimliği
}

const isBlock = (n: Node): n is HTMLElement => n.nodeType === 1 && BLOCK_TAGS.has((n as HTMLElement).tagName);
const hasBlockChild = (el: HTMLElement) => [...el.childNodes].some(isBlock);
/** Alt yürüyüşün topladıkları (ilişki, görsel, numara) üst yürüyüşe geçer. */
const merge = (into: Ctx, from: Ctx) => { into.rels = from.rels; into.media = from.media; into.nums = from.nums; into.drawingId = from.drawingId; };

function styleId(block: HTMLElement, ctx: Ctx): string {
  const tag = block.tagName;
  if (/^H[1-6]$/.test(tag)) return `Heading${tag[1]}`;
  const data = block.getAttribute("data-style");
  if (data === "title") return "Title";
  if (data === "subtitle") return "Subtitle";
  if (data === "nospacing") return "NoSpacing";
  if (tag === "PRE") return "Kod";
  if (tag === "BLOCKQUOTE" || ctx.quote) return "Quote";
  return ctx.list ? "ListParagraph" : "Normal";
}

/* ── Karakter biçimi ───────────────────────────────────────────────────── */

function runProps(el: HTMLElement, ctx: Ctx): string {
  const cs = getComputedStyle(el);
  const base = ctx.look;
  /* Alt/üst simge etiketi kendi puntosunu küçültür; Word bunu `vertAlign` ile
     KENDİSİ yapar — punto simgenin DIŞINDAKİ metinden alınır. Altı/üstü çizili
     ve vurgu kalıtılmaz (görsel olarak yayılır): bloğa kadar atalara bakılır. */
  let vert: "subscript" | "superscript" | null = null;
  let underline = false, strike = false;
  let shade: string | null = null;
  let sizeEl: HTMLElement = el;
  for (let a: HTMLElement | null = el; a && a !== ctx.root.parentElement; a = a.parentElement) {
    const s = getComputedStyle(a);
    if (!vert && (a.tagName === "SUB" || s.verticalAlign === "sub")) { vert = "subscript"; sizeEl = a.parentElement ?? a; }
    if (!vert && (a.tagName === "SUP" || s.verticalAlign === "super")) { vert = "superscript"; sizeEl = a.parentElement ?? a; }
    const line = s.textDecorationLine;
    if (line.includes("underline")) underline = true;
    if (line.includes("line-through")) strike = true;
    if (BLOCK_TAGS.has(a.tagName) || a.tagName === "TD" || a.tagName === "TH" || a === ctx.root) break;
    if (!shade) shade = hex(s.backgroundColor);
  }
  const px = parseFloat(getComputedStyle(sizeEl).fontSize) || 14.67;
  const half = Math.max(2, Math.round(px * 0.75 * 2));
  const font = fontName(cs.fontFamily);
  const color = hex(cs.color);
  const bold = Number(cs.fontWeight) >= 600;
  const italic = cs.fontStyle === "italic" || cs.fontStyle === "oblique";
  const track = Math.round((parseFloat(cs.letterSpacing) || 0) * TWIP_PER_PX);
  const linked = !!ctx.link && color === "0563C1";
  let out = linked ? '<w:rStyle w:val="Hyperlink"/>' : "";
  if (font !== base.font) { const f = esc(font); out += `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`; }
  if (bold !== base.bold) out += bold ? "<w:b/><w:bCs/>" : '<w:b w:val="0"/><w:bCs w:val="0"/>';
  if (italic !== base.italic) out += italic ? "<w:i/><w:iCs/>" : '<w:i w:val="0"/><w:iCs w:val="0"/>';
  if (strike) out += "<w:strike/>";
  if (!linked && color && color !== (base.color ?? "000000")) out += `<w:color w:val="${color}"/>`;
  if (Math.abs(track - base.track) > 1) out += `<w:spacing w:val="${track}"/>`;
  if (half !== base.half) out += `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`;
  if (shade && HIGHLIGHT[shade]) out += `<w:highlight w:val="${HIGHLIGHT[shade]}"/>`;
  if (underline && !linked) out += '<w:u w:val="single"/>';
  if (shade && !HIGHLIGHT[shade]) out += `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>`;
  if (vert) out += `<w:vertAlign w:val="${vert}"/>`;
  return out ? `<w:rPr>${out}</w:rPr>` : "";
}

/* ── Görsel ────────────────────────────────────────────────────────────── */

/** "50%" · "320px" · "8cm" → px. Boyutu verilmemişse null. */
function cssLength(v: string, whole: number): number | null {
  const n = parseFloat(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (v.endsWith("%")) return (n / 100) * whole;
  if (v.endsWith("pt")) return n / 0.75;
  if (v.endsWith("cm")) return n * CM;
  if (v.endsWith("mm")) return (n * CM) / 10;
  if (v.endsWith("in")) return n * 96;
  return /px$|^[\d.]+$/.test(v) ? n : null;
}

async function imageRun(img: HTMLImageElement, ctx: Ctx): Promise<string> {
  const src = img.currentSrc || img.src;
  if (!src) return "";
  try {
    const res = await fetch(src, { mode: "cors" });
    if (!res.ok) return "";
    let blob = await res.blob();
    let ext = /png/i.test(blob.type) ? "png" : /jpe?g/i.test(blob.type) ? "jpeg" : /gif/i.test(blob.type) ? "gif" : "";
    const bitmap = await createImageBitmap(blob);
    const natural = { w: bitmap.width || 300, h: bitmap.height || 200 };
    if (!ext) {
      /* Word WebP/AVIF açmaz — PNG'ye çevrilir. */
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
      const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
      if (!png) return "";
      blob = png;
      ext = "png";
    }
    bitmap.close();
    /* Ölçü ekrandaki kutudan DEĞİL, görselin kendisinden ve verilen genişlikten
       alınır: telefonda ya da yakınlaştırılmış sayfada indirilen dosya aynı olsun. */
    const w0 = cssLength(img.style.width, ctx.avail) ?? (Number(img.getAttribute("width")) || natural.w);
    const h0 = cssLength(img.style.height, ctx.tall) ?? (img.style.width ? 0 : Number(img.getAttribute("height")) || 0);
    const ratio = h0 ? h0 / w0 : natural.h / natural.w;
    let w = Math.min(w0, ctx.avail), h = w * ratio;
    if (h > ctx.tall) { w *= ctx.tall / h; h = ctx.tall; }
    const n = ctx.media.length + 1;
    const name = `image${n}.${ext}`;
    ctx.media.push({ name, data: await blob.arrayBuffer() });
    const rId = `rId${ctx.rels.length + 10}`;
    ctx.rels.push(`<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`);
    const cx = Math.round(w * EMU_PER_PX), cy = Math.round(h * EMU_PER_PX);
    const id = ++ctx.drawingId;
    return (
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="${id}" name="Resim ${id}" descr="${esc(img.alt || "")}"/>` +
      `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    );
  } catch {
    return "";   // tek görselin alınamaması indirmeyi düşürmez
  }
}

/* ── Satır içi içerik → run'lar ────────────────────────────────────────── */

async function inlineRuns(nodes: Node[], owner: HTMLElement, ctx: Ctx): Promise<string> {
  let out = "";
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.nodeType === 3) {
      const parent = (n.parentElement ?? owner) as HTMLElement;
      const pre = /^pre/.test(getComputedStyle(parent).whiteSpace);
      let text = n.nodeValue ?? "";
      if (!pre) text = text.replace(/[ \t\r\n]+/g, " ");
      if (!text) continue;
      const rPr = runProps(parent, ctx);
      /* `pre` içinde satır sonu gerçek satır sonu, sekme gerçek sekmedir. */
      const body = text.split(/([\n\t])/).map((t) =>
        t === "\n" ? "<w:br/>" : t === "\t" ? "<w:tab/>" : t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : "").join("");
      const run = `<w:r>${rPr}${body}</w:r>`;
      out += ctx.link ? `<w:hyperlink r:id="${ctx.link}" w:history="1">${run}</w:hyperlink>` : run;
      continue;
    }
    if (n.nodeType !== 1) continue;
    const el = n as HTMLElement;
    if (el.tagName === "BR") {
      /* Paragrafın SONUNDAKİ <br> boş satır değil, tarayıcının yer tutucusudur. */
      const rest = nodes.slice(i + 1).some((x) => x.nodeType === 1 || (x.nodeValue ?? "").trim() !== "");
      if (rest) out += "<w:r><w:br/></w:r>";
      continue;
    }
    if (el.tagName === "IMG") { out += await imageRun(el as HTMLImageElement, ctx); continue; }
    if (el.tagName === "A" && (el as HTMLAnchorElement).href && !ctx.link) {
      const href = (el as HTMLAnchorElement).href;
      if (/^(https?:|mailto:|tel:)/i.test(href)) {
        const rId = `rId${ctx.rels.length + 10}`;
        ctx.rels.push(`<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(href)}" TargetMode="External"/>`);
        ctx.link = rId;
        out += await inlineRuns([...el.childNodes], el, ctx);
        ctx.link = null;
        continue;
      }
    }
    out += await inlineRuns([...el.childNodes], el, ctx);
  }
  return out;
}

/* ── Paragraf ──────────────────────────────────────────────────────────── */

function paraProps(block: HTMLElement, ctx: Ctx, id: string, opts: { numbered?: boolean; border?: boolean } = {}): string {
  const cs = getComputedStyle(block);
  const tag = block.tagName;
  const base = LOOKS[id];
  const cell = tag === "TD" || tag === "TH";
  const px = (v: string) => parseFloat(v) || 0;
  const far = (a: number, b: number, d = 6) => Math.abs(a - b) > d;
  let out = id === "Normal" ? "" : `<w:pStyle w:val="${id}"/>`;
  if (opts.numbered && ctx.list) out += `<w:numPr><w:ilvl w:val="${Math.min(8, ctx.list.level)}"/><w:numId w:val="${ctx.list.numId}"/></w:numPr>`;
  if (opts.border) out += '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A0A0A0"/></w:pBdr>';

  const fs = px(cs.fontSize) || 14.67;
  const lh = parseFloat(cs.lineHeight);
  const line = Math.round(240 * (Number.isFinite(lh) && lh > 0 ? lh / fs / SINGLE_LINE : 1));
  /* Liste maddesinde aralığı stil verir (aynı stildekiler arasında yoktur);
     yalnız elle verilmiş değer yazılır. Hücrenin kendi kenar boşluğu yoktur. */
  const list = id === "ListParagraph";
  const before = cell ? 0 : list && !block.style.marginTop ? base.before : Math.max(0, twip(px(cs.marginTop)));
  const after = cell ? 0 : list && !block.style.marginBottom ? base.after : Math.max(0, twip(px(cs.marginBottom)));
  const sp =
    (far(before, base.before) ? ` w:before="${before}"` : "") + (far(after, base.after) ? ` w:after="${after}"` : "") +
    (far(line, base.line, 4) ? ` w:line="${line}" w:lineRule="auto"` : "");
  if (sp) out += `<w:spacing${sp}/>`;

  const own = cell ? 0 : twip(px(cs.marginLeft));
  const ownRight = cell ? 0 : twip(px(cs.marginRight));
  if (ctx.list) {
    /* Girintiyi numaralandırma tanımı verir; maddenin ikinci paragrafı
       numarasızdır ama metinle aynı hizada durur. */
    const text = 720 * (ctx.list.level + 1) + Math.max(0, own);
    if (!opts.numbered) out += `<w:ind w:left="${text}"/>`;
    else if (own > 6) out += `<w:ind w:left="${text}" w:hanging="360"/>`;
  } else {
    const whole = tag === "BLOCKQUOTE";
    const left = ctx.indent + (whole ? 0 : base.left) + own, right = (whole ? 0 : base.right) + ownRight;
    if (far(left, base.left) || far(right, base.right)) out += `<w:ind w:left="${Math.max(0, left)}" w:right="${Math.max(0, right)}"/>`;
  }
  const a = cs.textAlign;
  const jc = a === "center" ? "center" : a === "right" || a === "end" ? "right" : a === "justify" ? "both" : "left";
  if (jc !== base.jc) out += `<w:jc w:val="${jc}"/>`;
  return out ? `<w:pPr>${out}</w:pPr>` : "";
}

async function paragraph(block: HTMLElement, nodes: Node[], ctx: Ctx): Promise<string> {
  const id = styleId(block, ctx);
  ctx.look = LOOKS[id];
  const runs = await inlineRuns(nodes, block, ctx);
  const numbered = !!ctx.list && !ctx.listUsed;
  if (numbered) ctx.listUsed = true;
  return `<w:p>${paraProps(block, ctx, id, { numbered })}${runs}</w:p>`;
}

/* ── Tablo ─────────────────────────────────────────────────────────────── */

/** Hücrenin yan dolgusu — Word'ün varsayılanı 5,4 nk. */
const CELL_PAD = 108;

async function table(el: HTMLTableElement, ctx: Ctx): Promise<string> {
  const rows = [...el.rows];
  if (!rows.length) return "";
  /* Izgara: birleşik hücreler (colspan/rowspan) yerlerine oturtulur. */
  type Slot = { cell: HTMLTableCellElement; start: boolean; span: number } | null;
  const grid: Slot[][] = rows.map(() => []);
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of [...row.cells]) {
      while (grid[r][c]) c++;
      const cs = Math.max(1, cell.colSpan || 1), rs = Math.max(1, cell.rowSpan || 1);
      for (let dr = 0; dr < rs && r + dr < rows.length; dr++) {
        for (let dc = 0; dc < cs; dc++) grid[r + dr][c + dc] = { cell, start: dr === 0 && dc === 0, span: cs };
      }
      c += cs;
    }
  });
  const cols = Math.max(...grid.map((g) => g.length), 1);
  /* Sütunların ORANI ekrandan, toplamı kabın genişliğinden: yakınlaştırma ve
     telefon görünümü dosyayı değiştirmez. */
  const px: number[] = Array(cols).fill(0);
  grid.forEach((g) => g.forEach((slot, c) => {
    if (slot?.start && slot.span === 1 && !px[c]) px[c] = slot.cell.getBoundingClientRect().width;
  }));
  const known = px.filter((w) => w > 0);
  const fallback = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  const widths = px.map((w) => w || fallback);
  const host = el.parentElement?.getBoundingClientRect().width || 0;
  const share = host ? Math.min(1, el.getBoundingClientRect().width / host) : 1;
  const total = Math.max(120, ctx.avail * share - ctx.indent / TWIP_PER_PX);
  const sum = widths.reduce((a, b) => a + b, 0) || 1;
  const tw = widths.map((w) => Math.max(200, twip((w / sum) * total)));

  const edge = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`;
  let out =
    `<w:tbl><w:tblPr><w:tblW w:w="${tw.reduce((a, b) => a + b, 0)}" w:type="dxa"/>` +
    (ctx.indent ? `<w:tblInd w:w="${ctx.indent}" w:type="dxa"/>` : "") +
    `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(edge).join("")}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="${CELL_PAD}" w:type="dxa"/><w:right w:w="${CELL_PAD}" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${tw.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`;
  const inner: Ctx = { ...ctx, indent: 0, list: null, listUsed: false, quote: false };
  for (let r = 0; r < rows.length; r++) {
    out += "<w:tr>";
    /* Başlık satırı uzun tabloda her sayfanın başında yinelenir. */
    if (r === 0 && rows[r].querySelector("th")) out += "<w:trPr><w:tblHeader/></w:trPr>";
    for (let c = 0; c < cols; ) {
      const slot = grid[r][c];
      const span = slot ? slot.span : 1;
      const width = tw.slice(c, c + span).reduce((a, b) => a + b, 0);
      let tcPr = `<w:tcW w:w="${width}" w:type="dxa"/>`;
      if (span > 1) tcPr += `<w:gridSpan w:val="${span}"/>`;
      let content = "<w:p/>";
      if (slot) {
        const first = slot.cell.parentElement === rows[r];
        if (slot.cell.rowSpan > 1) tcPr += first ? '<w:vMerge w:val="restart"/>' : "<w:vMerge/>";
        if (first) {
          const fill = hex(getComputedStyle(slot.cell).backgroundColor);
          if (fill && fill !== "FFFFFF") tcPr += `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
          inner.avail = Math.max(24, (width - 2 * CELL_PAD) / TWIP_PER_PX);
          content = (await blocks(slot.cell, inner)) || '<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:p>';
          /* Hücrenin SON öğesi paragraf olmalı (Word kuralı). */
          if (content.endsWith("</w:tbl>")) content += "<w:p/>";
        }
      }
      out += `<w:tc><w:tcPr>${tcPr}</w:tcPr>${content}</w:tc>`;
      c += span;
    }
    out += "</w:tr>";
  }
  merge(ctx, inner);
  return `${out}</w:tbl>`;
}

/* ── Blok yürüyüşü ─────────────────────────────────────────────────────── */

/** Madde / numara listesi — alt düzeyler numaranın bir kademe altına yazılır. */
async function list(el: HTMLElement, ctx: Ctx): Promise<string> {
  let out = "";
  const ordered = el.tagName === "OL";
  const numId = ctx.nums.length + 1;
  ctx.nums.push({ numId, ordered, start: Math.max(1, Number((el as HTMLOListElement).start) || 1) });
  const level = ctx.list ? ctx.list.level + 1 : 0;
  for (const item of [...el.children] as HTMLElement[]) {
    const sub: Ctx = { ...ctx, list: { numId, level }, listUsed: false };
    /* Tab ile açılan alt düzeyi tarayıcı <li>'nin değil listenin içine koyar
       (`<ul><li>…</li><ul>…</ul></ul>`); atlanınca maddeler dosyaya girmiyordu. */
    if (item.tagName === "UL" || item.tagName === "OL") out += await list(item, sub);
    else if (item.tagName === "LI") out += hasBlockChild(item) ? await blocks(item, sub) : await paragraph(item, [...item.childNodes], sub);
    merge(ctx, sub);
  }
  return out;
}

async function blocks(parent: HTMLElement, ctx: Ctx): Promise<string> {
  let out = "";
  let buffer: Node[] = [];
  const flush = async () => {
    const has = buffer.some((n) => n.nodeType === 1 || (n.nodeValue ?? "").trim() !== "");
    if (has) out += await paragraph(parent, buffer, ctx);
    buffer = [];
  };
  for (const n of [...parent.childNodes]) {
    if (!isBlock(n)) { buffer.push(n); continue; }
    await flush();
    const el = n;
    const tag = el.tagName;
    if (tag === "HR") {
      out += el.hasAttribute("data-break")
        ? '<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>'
        : `<w:p>${paraProps(el, ctx, "Normal", { border: true })}</w:p>`;
    } else if (tag === "TABLE") {
      out += await table(el as HTMLTableElement, ctx);
      /* Ardından gelen metinle araya paragraftaki boşluk kadar yer (8 nk). */
      const next = el.nextElementSibling;
      if (next?.tagName === "TABLE") out += "<w:p/>";
    } else if (tag === "UL" || tag === "OL") {
      out += await list(el, ctx);
    } else if (hasBlockChild(el)) {
      const cs = getComputedStyle(el);
      const extra = tag === "DD" ? twip((parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.paddingLeft) || 0)) : 0;
      const sub: Ctx = { ...ctx, indent: ctx.indent + Math.max(0, extra), quote: ctx.quote || tag === "BLOCKQUOTE" };
      out += await blocks(el, sub);
      merge(ctx, sub);
      ctx.listUsed = sub.listUsed;
    } else {
      out += await paragraph(el, [...el.childNodes], ctx);
    }
  }
  await flush();
  return out;
}

/* ── Paket ─────────────────────────────────────────────────────────────── */

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';

function stylesXml(): string {
  const fonts = (f: string) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`;
  const style = ([id, l]: [string, Look]) => {
    if (id === "Normal") return `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>`;
    const heading = /^Heading(\d)$/.exec(id);
    const p =
      (heading ? "<w:keepNext/><w:keepLines/>" : "") +
      (id === "Kod" ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : "") +
      `<w:spacing w:before="${l.before}" w:after="${l.after}" w:line="${l.line}" w:lineRule="auto"/>` +
      (id === "ListParagraph" ? '<w:ind w:left="720"/><w:contextualSpacing/>' : l.left || l.right ? `<w:ind w:left="${l.left}" w:right="${l.right}"/>` : "") +
      (l.jc !== "left" ? `<w:jc w:val="${l.jc}"/>` : "") +
      (heading ? `<w:outlineLvl w:val="${Number(heading[1]) - 1}"/>` : "");
    const r =
      (l.font !== NORMAL.font ? fonts(l.font) : "") + (l.italic ? "<w:i/><w:iCs/>" : "") + (l.color ? `<w:color w:val="${l.color}"/>` : "") +
      (l.track ? `<w:spacing w:val="${l.track}"/>` : "") + (l.half !== NORMAL.half ? `<w:sz w:val="${l.half}"/><w:szCs w:val="${l.half}"/>` : "");
    return `<w:style w:type="paragraph"${id === "Kod" ? ' w:customStyle="1"' : ""} w:styleId="${id}"><w:name w:val="${l.name}"/><w:basedOn w:val="Normal"/>` +
      (heading || id === "Title" || id === "Subtitle" ? '<w:next w:val="Normal"/>' : "") +
      `<w:qFormat/><w:pPr>${p}</w:pPr>${r ? `<w:rPr>${r}</w:rPr>` : ""}</w:style>`;
  };
  return (
    `${XML}<w:styles ${W_NS}>` +
    `<w:docDefaults><w:rPrDefault><w:rPr>${fonts(NORMAL.font)}<w:sz w:val="${NORMAL.half}"/><w:szCs w:val="${NORMAL.half}"/><w:lang w:val="tr-TR"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="${NORMAL.after}" w:line="${NORMAL.line}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    Object.entries(LOOKS).map(style).join("") +
    `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>` +
    `</w:styles>`
  );
}

function numberingXml(nums: Ctx["nums"]): string {
  const bullets = ["•", "o", "▪"];
  const lvl = (i: number, ordered: boolean) => {
    const left = 720 * (i + 1);
    const fmt = ordered ? ["decimal", "lowerLetter", "lowerRoman"][i % 3] : "bullet";
    const text = ordered ? `%${i + 1}.` : bullets[i % 3];
    const font = ordered ? "" : i % 3 === 1 ? '<w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New" w:hint="default"/></w:rPr>' : "";
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr>${font}</w:lvl>`;
  };
  const abstract = (id: number, ordered: boolean) =>
    `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, i) => lvl(i, ordered)).join("")}</w:abstractNum>`;
  /* Her liste KENDİ numarasıyla başlar: ayrı `num`, birinci düzey baştan. */
  const num = (n: Ctx["nums"][number]) =>
    `<w:num w:numId="${n.numId}"><w:abstractNumId w:val="${n.ordered ? 1 : 0}"/>` +
    (n.ordered ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : "") +
    `</w:num>`;
  return `${XML}<w:numbering ${W_NS}>${abstract(0, false)}${abstract(1, true)}${nums.map(num).join("")}</w:numbering>`;
}

/**
 * Editör gövdesinden .docx üretir. `root` editörün canlı gövde düğümüdür
 * (ekranda olmalı — stiller oradan okunur). Belgenin adı dosyanın adında ve
 * özelliklerinde durur, sayfaya YAZILMAZ: sayfada ne görünüyorsa dosyada o var.
 */
export async function buildDocx(title: string, root: HTMLElement, setup: PageSetup = DEFAULT_SETUP): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const box = pageBox(setup);
  const ctx: Ctx = {
    root, avail: box.contentW, tall: box.contentH, rels: [], media: [], nums: [],
    drawingId: 0, indent: 0, list: null, listUsed: false, quote: false, look: NORMAL, link: null,
  };
  const body = await blocks(root, ctx);
  /* Gövdenin son öğesi tablo ise ardından boş paragraf gelir (Word kuralı). */
  const tail = body.endsWith("</w:tbl>") ? "<w:p/>" : "";
  const cm = (v: number) => Math.round(v * TWIP_PER_CM);
  const size = setup.landscape ? 'w:w="16838" w:h="11906" w:orient="landscape"' : 'w:w="11906" w:h="16838"';
  const documentXml =
    `${XML}<w:document ${W_NS}><w:body>${body || "<w:p/>"}${tail}` +
    `<w:sectPr><w:pgSz ${size}/><w:pgMar w:top="${cm(setup.top)}" w:right="${cm(setup.right)}" w:bottom="${cm(setup.bottom)}" w:left="${cm(setup.left)}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>` +
    `</w:body></w:document>`;

  const zip = new JSZip();
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const PART = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  zip.file("[Content_Types].xml",
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    `<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/>` +
    `<Override PartName="/word/document.xml" ContentType="${PART}.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="${PART}.styles+xml"/>` +
    `<Override PartName="/word/numbering.xml" ContentType="${PART}.numbering+xml"/>` +
    `<Override PartName="/word/settings.xml" ContentType="${PART}.settings+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  zip.file("_rels/.rels",
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  zip.file("docProps/core.xml",
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${esc(title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`);
  zip.file("word/document.xml", documentXml);
  zip.file("word/styles.xml", stylesXml());
  zip.file("word/numbering.xml", numberingXml(ctx.nums));
  /* Güncel sürüm kipi: başlıkta "Uyumluluk Modu" yazmasın, satırlar bugünkü
     Word gibi kırılsın. */
  zip.file("word/settings.xml",
    `${XML}<w:settings ${W_NS}><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`);
  zip.file("word/_rels/document.xml.rels",
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/>` +
    `<Relationship Id="rId3" Type="${REL}/settings" Target="settings.xml"/>` +
    `${ctx.rels.join("")}</Relationships>`);
  for (const m of ctx.media) zip.file(`word/media/${m.name}`, m.data);
  return zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    compression: "DEFLATE",
  });
}
