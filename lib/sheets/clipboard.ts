/**
 * PANODAN IZGARA — Excel / Google Sheets kopyası.
 *
 * Pano metni sekmeyle ayrılır, satır sonuyla satırlara bölünür. İçinde SATIR
 * SONU (Alt+Enter ile yazılmış çok satırlı hücre), sekme ya da çift tırnak
 * olan hücre "çift tırnak" içinde gelir; içteki tırnak ikilenir ("").
 *
 * Eski yapıştırma metni düz `\n` ile bölüyordu: çok satırlı tek bir hücre
 * (ör. "Açıklama" sütunundaki üç maddelik not) üç ayrı SATIRA dağılıyor,
 * altındaki bütün satırlar kayıyordu — "Excel'den yapıştırınca bozuluyor".
 *
 * Tırnakla BAŞLAYAN ama Excel alıntısı olmayan düz metin ("merhaba" dedi)
 * olduğu gibi kalır: alıntı sayılması için kapanan tırnağın hemen ardından
 * sekme, satır sonu ya da metnin sonu gelmelidir.
 */
import { evaluateSheet, type Scalar } from "./formula";
import { formatValue } from "./format";
import { key, mergesOf, styleIn, type BorderSide, type Cell, type CellStyle, type MergeRect, type Sheet, type WorkbookSnapshot } from "./model";

export function parseClipboardGrid(raw: string): string[][] {
  const text = raw.replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  const n = text.length;

  /** `start` bir tırnaksa ve alıntı düzgün kapanıyorsa kapanış konumu; değilse -1. */
  const quotedEnd = (start: number): number => {
    for (let j = start + 1; j < n; j++) {
      if (text[j] !== '"') continue;
      if (text[j + 1] === '"') { j++; continue; }
      const next = text[j + 1];
      return next === undefined || next === "\t" || next === "\n" ? j : -1;
    }
    return -1;
  };

  for (;;) {
    let cell: string;
    const end = text[i] === '"' ? quotedEnd(i) : -1;
    if (end >= 0) {
      cell = text.slice(i + 1, end).replace(/""/g, '"');
      i = end + 1;
    } else {
      let j = i;
      while (j < n && text[j] !== "\t" && text[j] !== "\n") j++;
      cell = text.slice(i, j);
      i = j;
    }
    row.push(cell);
    if (i >= n) { rows.push(row); break; }
    if (text[i] === "\n") { rows.push(row); row = []; }
    i++; // sekme ya da satır sonu
    if (i >= n) { if (text[n - 1] === "\t") { row.push(""); rows.push(row); } break; }
  }
  /* Excel kopyanın sonuna bir satır sonu ekler — boş son satır atılır. */
  while (rows.length && rows[rows.length - 1].every((c) => c === "") && rows[rows.length - 1].length <= 1) rows.pop();
  return rows;
}

/* ── BİÇİMLİ PANO ────────────────────────────────────────────────────────────
   Panoya düz metnin yanında bir HTML tablosu da konur: Excel'e, Word'e ya da
   e-postaya yapıştırınca renk, kalınlık ve kenarlık da gider. Excel'den gelen
   HTML de okunur; önceden yalnız metin geliyor, her şey baştan boyanıyordu. */

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const SIDE_CSS: [BorderSide, string][] = [["t", "top"], ["r", "right"], ["b", "bottom"], ["l", "left"]];

/** Seçili satır ve sütunları biçimli bir HTML tablosuna çevirir. */
export function gridToHtml(wb: WorkbookSnapshot, sheet: Sheet, rows: number[], cols: number[], values?: Map<string, Scalar>): string {
  const vals = values ?? evaluateSheet(wb, sheet);
  const covered = new Map<string, MergeRect>();
  for (const m of mergesOf(sheet)) for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) covered.set(key(r, c), m);
  const body = rows.map((r) => `<tr>${cols.map((c) => {
    const m = covered.get(key(r, c));
    if (m && (m.r1 !== r || m.c1 !== c)) return "";
    const cell = sheet.cells[key(r, c)];
    const s = styleIn(sheet, cell?.s);
    const css = [
      s?.b && "font-weight:700", s?.i && "font-style:italic", (s?.u || s?.x) && `text-decoration:${s.u ? "underline" : ""} ${s.x ? "line-through" : ""}`,
      s?.fg && `color:${s.fg}`, s?.bg && `background:${s.bg}`, s?.w ? "white-space:normal" : "white-space:nowrap",
      `font-family:${(s?.ff ?? "Calibri").replace(/["';]/g, "")}`, `font-size:${s?.fs ?? 11}pt`,
      s?.a && `text-align:${{ l: "left", c: "center", r: "right" }[s.a]}`, s?.va && `vertical-align:${{ t: "top", m: "middle", b: "bottom" }[s.va]}`,
      ...SIDE_CSS.filter(([k]) => s?.bd?.includes(k)).map(([k, name]) => {
        const [line, color] = (s?.bs?.[k] ?? "thin #86949e").split(" ");
        return `border-${name}:${line === "thick" ? "1.5pt" : line === "medium" ? "1pt" : ".5pt"} ${/dash/i.test(line) ? "dashed" : line === "double" ? "double" : "solid"} ${color}`;
      }),
    ].filter(Boolean).join(";");
    const span = m ? ` colspan="${m.c2 - m.c1 + 1}" rowspan="${m.r2 - m.r1 + 1}"` : "";
    const text = esc(formatValue(vals.get(key(r, c)) ?? "", s)).replace(/\n/g, "<br>");
    return `<td${span} style="${esc(css)}">${cell?.href ? `<a href="${esc(cell.href)}">${text}</a>` : text}</td>`;
  }).join("")}</tr>`).join("");
  return `<table style="border-collapse:collapse">${body}</table>`;
}

type Decls = Record<string, string>;
const declsOf = (css: string): Decls => {
  const out: Decls = {};
  for (const part of css.split(";")) {
    const i = part.indexOf(":");
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  return out;
};
const NAMED: Record<string, string> = { white: "#ffffff", black: "#000000", red: "#ff0000", yellow: "#ffff00", green: "#008000", blue: "#0000ff", gray: "#808080", silver: "#c0c0c0", windowtext: "#000000" };
const hexOf = (v: string | undefined): string | undefined => {
  if (!v) return undefined;
  const t = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{3}$/.test(t)) return `#${[...t.slice(1)].map((c) => c + c).join("")}`;
  const m = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(t);
  if (m) return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  return NAMED[t.split(/\s+/)[0]];
};

function styleFrom(d: Decls): CellStyle | undefined {
  const s: CellStyle = {};
  if (/^(bold|[6-9]00)$/.test(d["font-weight"] ?? "")) s.b = true;
  if (d["font-style"] === "italic") s.i = true;
  const deco = `${d["text-decoration"] ?? ""} ${d["text-underline-style"] ?? ""} ${d["text-line-through"] ?? ""}`;
  if (/underline|single/.test(deco)) s.u = true;
  if (/line-through/.test(deco)) s.x = true;
  const fg = hexOf(d.color);
  if (fg && fg !== "#000000") s.fg = fg;
  const bg = hexOf(d["background-color"]) ?? hexOf(d.background);
  if (bg && bg !== "#ffffff") s.bg = bg;
  const a = d["text-align"];
  if (a === "left" || a === "center" || a === "right") s.a = a[0] as "l" | "c" | "r";
  const va = d["vertical-align"];
  if (va === "top" || va === "middle") s.va = va[0] as "t" | "m";
  if (d["white-space"] === "normal") s.w = true;
  const ff = d["font-family"]?.split(",")[0].replace(/["']/g, "").trim();
  if (ff && !/^(calibri|aptos narrow|inherit)$/i.test(ff)) s.ff = ff;
  const fs = /^([\d.]+)(pt|px)$/.exec(d["font-size"] ?? "");
  const pt = fs ? Math.round(Number(fs[1]) * (fs[2] === "px" ? 0.75 : 1) * 2) / 2 : 0;
  if (pt && pt !== 11 && pt !== 12) s.fs = pt;              // Mac Excel'in varsayılanı 12'dir
  const bs: NonNullable<CellStyle["bs"]> = {};
  for (const [k, name] of SIDE_CSS) {
    const v = d[`border-${name}`] ?? d.border;
    if (!v || /none|^0/.test(v)) continue;
    const w = /([\d.]+)(pt|px)/.exec(v);
    const px = w ? Number(w[1]) * (w[2] === "pt" ? 4 / 3 : 1) : 1;
    const line = /double/.test(v) ? "double" : /dashed/.test(v) ? "dashed" : /dotted/.test(v) ? "dotted" : px > 2.2 ? "thick" : px > 1.2 ? "medium" : "thin";
    bs[k] = `${line} ${hexOf(/(#[0-9a-f]{3,6}|rgba?\([^)]*\)|windowtext|[a-z]+)\s*$/i.exec(v)?.[1]) ?? "#000000"}`;
  }
  const bd = SIDE_CSS.filter(([k]) => bs[k]).map(([k]) => k).join("");
  if (bd) { s.bd = bd; s.bs = bs; }
  return Object.keys(s).length ? s : undefined;
}

/** Panodaki HTML tablosunun biçimi (metin düz panodan okunur). Tablo yoksa null. */
export function stylesFromHtml(html: string): { cells: (Pick<Cell, "s" | "href"> | undefined)[][]; merges: MergeRect[] } | null {
  if (!/<table/i.test(html) || typeof DOMParser === "undefined") return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) return null;
  /* Excel biçimi sınıflarla yazar (.xl65 {…}); kurallar <style> metninden okunur. */
  const rules = new Map<string, Decls>();
  for (const el of doc.querySelectorAll("style")) {
    for (const m of (el.textContent ?? "").replace(/<!--|-->/g, "").matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) {
      rules.set(m[1], { ...(rules.get(m[1]) ?? {}), ...declsOf(m[2]) });
    }
  }
  const cells: (Pick<Cell, "s" | "href"> | undefined)[][] = [];
  const merges: MergeRect[] = [];
  const taken = new Set<string>();
  [...table.querySelectorAll("tr")].forEach((tr, r) => {
    cells[r] ??= [];
    let c = 0;
    for (const td of tr.querySelectorAll("td,th")) {
      while (taken.has(key(r, c))) c++;
      const cs = Math.max(1, Number(td.getAttribute("colspan")) || 1), rs = Math.max(1, Number(td.getAttribute("rowspan")) || 1);
      const d: Decls = {};
      for (const cls of td.classList) Object.assign(d, rules.get(cls));
      Object.assign(d, declsOf(td.getAttribute("style") ?? ""));
      const inner = td.querySelector("font,span,b,strong");
      if (inner) {
        for (const cls of inner.classList) Object.assign(d, rules.get(cls));
        const own = declsOf(inner.getAttribute("style") ?? "");
        if (own.color) d.color = own.color;
        if (inner.matches("b,strong") || own["font-weight"]) d["font-weight"] = own["font-weight"] ?? "700";
      }
      if (td.getAttribute("bgcolor")) d.background ??= td.getAttribute("bgcolor")!;
      const s = styleFrom(d);
      const href = td.querySelector("a")?.getAttribute("href") ?? "";
      cells[r][c] = s || /^(https?:|mailto:)/i.test(href) ? { ...(s ? { s } : {}), ...(/^(https?:|mailto:)/i.test(href) ? { href } : {}) } : undefined;
      if (cs > 1 || rs > 1) {
        merges.push({ r1: r, c1: c, r2: r + rs - 1, c2: c + cs - 1 });
        for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) taken.add(key(r + i, c + j));
      }
      c += cs;
    }
  });
  return { cells, merges };
}
