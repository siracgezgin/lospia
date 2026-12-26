/**
 * METİN ÖLÇÜSÜ — satır içeriğe göre uzar, sütun içeriğe göre açılır.
 *
 * Sıraç (18.11.2026): "Excel neden yarım çıkıyor hâlâ?" Kaydırılan metin
 * Excel'deki kayıtlı yükseklikte bir-iki satır fazla tutunca alttan
 * kesiliyordu. Kural Excel'in kendi kuralı: kaydırılan metin satırı UZATIR.
 * Kayıtlı yükseklik alt sınırdır (kullanıcı satırı büyütebilir, fotoğraf için
 * yer açabilir); içerik sığmıyorsa satır gerektiği kadar çizilir. Kayıtlı veri
 * DEĞİŞMEZ — bu yalnız çizim hesabıdır.
 *
 * Ölçüm tarayıcının kendi metin ölçeriyle (canvas), hücrenin KENDİ yazı tipi ve
 * puntosuyla yapılır; sunucuda ve yazı tipi inmeden çağrılmaz.
 */

import { CARLITO, canvasFont, linePx } from "@/lib/sheets/fonts";
import { colWidth, mergesOf, rowHeight, styleIn, type Cell, type CellStyle, type Sheet } from "@/lib/sheets/model";

/** Hücre metninin yatay payı: 3 + 3 dolgu, 1 kenarlık, çeyrek piksel yuvarlama. */
export const CELL_PAD = 3;
const PAD_X = CELL_PAD * 2 + 1.25;
const PAD_Y = 2;
/** Bir girinti kademesi (px). */
export const INDENT_PX = 9;

let ctx: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();

function widthOf(text: string, font: string): number {
  const k = `${font}|${text}`;
  const hit = widths.get(k);
  if (hit !== undefined) return hit;
  if (!ctx) ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * 7;
  ctx.font = font;
  const w = ctx.measureText(text).width;
  if (widths.size > 50_000) widths.clear();
  widths.set(k, w);
  return w;
}

/** Tek satırlık metnin genişliği (px) — hücrenin kendi yazısıyla. */
export function textWidth(text: string, s?: CellStyle): number {
  if (typeof document === "undefined") return text.length * 7;
  return widthOf(text, canvasFont(s));
}

/**
 * TARAYICI NEREDE SATIR KIRAR — Chromium'da karakter çiftleri tek tek ölçülerek
 * çıkarıldı (26.12.2026), tahmin değildir. Anahtar öndeki işaret, değer
 * arkasından kırılabilen karakterler; "a" ASCII harf, "ı" öteki harfler, "1"
 * rakam yerine geçer. Örnek: "Yıl/Kategori" bölünmez, "Kumaş/İşçilik" bölünür.
 */
const AFTER: Record<string, string> = {
  "!": "(<[{ı₺€—•°×", "\"": "(<[{", "#": "(<[{—", "$": "₺€—°", "%": "(<[{₺€—°", "&": "(<[{—", ")": "(<[{₺€—°",
  "*": "(<[{—", "+": "(<[{₺€—°", ",": "(<[{₺€—°", "-": "\"#%&'(*+-<=>@[\\^_`{|~a1ı₺€—•°×", ".": "(<[{₺€—°",
  "/": "ı₺€—•°×", ":": "(<[{₺€—°", ";": "(<[{₺€—°", "<": "—", "=": "(<[{—", ">": "(<[{—",
  "?": "#$%&(*+-<=>@[\\^_`{|~a1ı₺€—•°×", "@": "—", "\\": "(<[{₺€—°", "]": "(<[{₺€—°", "^": "—", "_": "—", "`": "—",
  "|": "(<[{ı₺€—•°×", "}": "(<[{ı₺€—•°×", "~": "(<[{—", a: "—", ı: "—", "1": "—", "•": "—", "×": "—",
  "₺": "$%(+[\\{₺€—°", "€": "$%(+[\\{₺€—°", "°": "$%(+[\\{₺€—°",
  "–": "#$%&(*+<=>@[\\^_`{~a1ı₺€—•°×", "—": "#$%&(*+<=>@[\\^_`{~a1ı₺€•°×", "…": "#$%&(*+<=>@[\\^_`{~a1ı₺€—•°×",
};
const isGap = (ch: string) => ch === " " || ch === "\t";
const kindOf = (ch: string) => (/[0-9]/.test(ch) ? "1" : /[A-Za-z]/.test(ch) ? "a" : /\p{L}/u.test(ch) ? "ı" : ch);

function canBreak(prev: string, a: string, b: string): boolean {
  if (isGap(b)) return false;
  if (isGap(a)) return true;
  const next = kindOf(b), before = kindOf(prev), wordStart = prev === "" || isGap(prev);
  if (a === "-" && next === "1") return before === "1" || before === "a";      // "ABC-12" bölünür, "-12" bölünmez
  if (a === "-" && wordStart && "ı•×".includes(next)) return false;
  if (a === "–" && wordStart) return "$%(+[\\{1₺€—°".includes(next);
  if (before === "1" && (next === "₺" || next === "€") && ").,:;]/}".includes(a)) return false;
  return (AFTER[kindOf(a)] ?? "").includes(next);
}

/** Paragrafı kırılabilir parçalara ayırır; sondaki boşluk parçasında kalır. */
function pieces(para: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (let i = 1; i < para.length; i++) {
    if (canBreak(para[i - 2] ?? "", para[i - 1], para[i])) { out.push(para.slice(from, i)); from = i; }
  }
  out.push(para.slice(from));
  return out;
}

/** `white-space: pre-wrap; overflow-wrap: break-word` ile kaç satır tutar. */
function lineCount(text: string, avail: number, font: string): number {
  let lines = 0;
  for (const para of text.split("\n")) {
    if (widthOf(para, font) <= avail) { lines++; continue; }
    let x = 0;
    lines++;
    /* Boşluk kendinden önceki kelimeye yapışık sayılır; satır sonuna denk
       gelen boşluk taşma yaratmaz (tarayıcı da asar). */
    for (const token of pieces(para)) {
      const word = token.replace(/[ \t]+$/, "");
      const ww = widthOf(word, font);
      if (ww > avail) {
        /* Sütundan uzun tek kelime ÖNCE yeni satıra iner, sonra harf harf
           kırılır (tarayıcı da böyle yapar: "On / e / Siz / e"). */
        if (x > 0) { lines++; x = 0; }
        for (const ch of word) {
          const cw = widthOf(ch, font);
          // harf harf toplamda yuvarlama birikir; 1 px pay kesilmeyi önler
          if (x + cw > avail - 1 && x > 0) { lines++; x = 0; }
          x += cw;
        }
        x += widthOf(token.slice(word.length), font);
        continue;
      }
      if (x + ww > avail && x > 0) { lines++; x = 0; }
      x += widthOf(token, font);
    }
  }
  return lines;
}

/**
 * Kayıtlı yüksekliği yetmeyen satırlar → gereken yükseklik (piksel).
 * `textOf` hücrenin EKRANDA görünen metnini verir (formül sonucu, sayı biçimi).
 *
 * İki sebep satırı uzatır: kaydırılan metin (her zaman) ve ELLE yükseklik
 * verilmemiş satırda büyük punto (Excel de başlığı 20 punto yapınca satırı
 * kendiliğinden açar).
 */
export function fitRowHeights(sheet: Sheet, textOf: (_r: number, _c: number, _cell: Cell) => string): Map<number, number> {
  const out = new Map<number, number>();
  if (typeof document === "undefined") return out;

  /* Birleştirme: çapa hücresi alanın genişliğini kullanır; birden çok SATIRA
     yayılan alan satır uzatmaz (hangi satırın uzayacağı belirsiz), alanın
     çapa olmayan hücreleri de çizilmez. */
  const spans = new Map<string, number>();
  const skip = new Set<string>();
  for (const m of mergesOf(sheet)) {
    for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) skip.add(`${r}:${c}`);
    if (m.r1 !== m.r2) continue;
    skip.delete(`${m.r1}:${m.c1}`);
    let w = 0;
    for (let c = m.c1; c <= m.c2; c++) w += colWidth(sheet, c);
    spans.set(`${m.r1}:${m.c1}`, w);
  }

  for (const [k, cell] of Object.entries(sheet.cells)) {
    const s = styleIn(sheet, cell.s);
    const big = (s?.fs ?? 0) > 11;
    if ((!s?.w && !big) || cell.img || skip.has(k)) continue;
    const sep = k.indexOf(":");
    const r = Number(k.slice(0, sep)), c = Number(k.slice(sep + 1));
    const base = rowHeight(sheet, r);
    if (base === 0) continue;                       // gizli satır
    if (!s?.w && sheet.rowH?.[r] !== undefined) continue;
    const text = textOf(r, c, cell);
    if (!text) continue;
    const avail = Math.max(8, (spans.get(k) ?? colWidth(sheet, c)) - PAD_X - (s?.ind ?? 0) * INDENT_PX);
    const lines = s?.w ? lineCount(text, avail, canvasFont(s)) : 1;
    const need = Math.ceil(lines * linePx(s) + PAD_Y);
    if (need > base && need > (out.get(r) ?? 0)) out.set(r, need);
  }
  return out;
}

/** Sütunu içeriğine sığdıran genişlik (px) — başlığın kenarına çift tık.
 *  Kaydırılan ve birleşik hücreler sayılmaz (Excel de saymaz). */
export function fitColWidth(sheet: Sheet, c: number, textOf: (_r: number, _c: number, _cell: Cell) => string): number | null {
  const covered = new Set<string>();
  for (const m of mergesOf(sheet)) for (let r = m.r1; r <= m.r2; r++) for (let x = m.c1; x <= m.c2; x++) covered.add(`${r}:${x}`);
  let max = 0;
  for (const [k, cell] of Object.entries(sheet.cells)) {
    const sep = k.indexOf(":");
    if (Number(k.slice(sep + 1)) !== c || covered.has(k) || cell.img) continue;
    const text = textOf(Number(k.slice(0, sep)), c, cell);
    if (!text) continue;
    const s = styleIn(sheet, cell.s);
    for (const line of text.split("\n")) max = Math.max(max, textWidth(line, s) + (s?.ind ?? 0) * INDENT_PX);
  }
  return max > 0 ? Math.min(600, Math.ceil(max) + PAD_X + 2) : null;
}

/* ── Yazı tipi hazır mı? (useSyncExternalStore için) ─────────────────────────
   Sayı döner, bayrak değil: yazı tipi SONRADAN inince ölçüm yenilenmeli.
   Bayrak olsaydı ilk ölçüm yedek yazı tipiyle yapılır ve öyle kalırdı. */
let epoch = 0;
export function subscribeFontsReady(cb: () => void): () => void {
  if (typeof document === "undefined" || !document.fonts) return () => {};
  let alive = true;
  const done = () => { widths.clear(); epoch++; if (alive) cb(); };
  void Promise.all([
    document.fonts.load(`400 15px ${CARLITO}`), document.fonts.load(`700 15px ${CARLITO}`),
    document.fonts.load(`italic 400 15px ${CARLITO}`), document.fonts.load(`italic 700 15px ${CARLITO}`),
  ]).catch(() => {}).then(done);
  document.fonts.addEventListener?.("loadingdone", done);
  return () => { alive = false; document.fonts.removeEventListener?.("loadingdone", done); };
}
/** 0 = henüz ölçme. */
export const fontsEpoch = () => epoch;
export const fontsEpochOnServer = () => 0;
