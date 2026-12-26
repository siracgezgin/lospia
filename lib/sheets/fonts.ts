/**
 * TABLONUN YAZI TİPLERİ.
 *
 * Excel'in varsayılanı Calibri 11 punto. Calibri çoğu bilgisayarda yalnız
 * Office'in kendi klasöründedir, tarayıcı göremez; onun yerine konan Arial
 * %10 daha geniştir ve Excel'de sığan metin burada sığmaz. Carlito, Calibri ile
 * harf harf AYNI genişlikte çizilmiş açık yazı yüzüdür: sütun genişlikleri ve
 * satır kırılmaları Excel'dekiyle aynı çıkar. Yalnız tablo açılınca iner
 * (preload kapalı).
 */
import { Carlito } from "next/font/google";
import type { CellStyle } from "./model";

const carlito = Carlito({
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin", "latin-ext"],
  display: "swap",
  preload: false,
});
export const CARLITO = carlito.style.fontFamily;

export const DEFAULT_FONT = "Calibri";
export const DEFAULT_PT = 11;
/** 1 punto = 4/3 piksel (96 dpi) — Excel'in %100 ölçeği. */
export const PX_PER_PT = 4 / 3;
/** Excel 11 puntoda satır başına 15 punto (20 px) ayırır. */
export const LINE_RATIO = 20 / (11 * PX_PER_PT);

/** Listede sunulan yazı tipleri — Mac'te de Windows'ta da bulunanlar. */
export const FONT_CHOICES = [
  "Calibri", "Arial", "Verdana", "Tahoma", "Trebuchet MS", "Georgia", "Times New Roman", "Courier New",
];
export const SIZE_CHOICES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

const STACKS: Record<string, string> = {
  calibri: `Calibri, ${CARLITO}, Arial, sans-serif`,
  "calibri light": `"Calibri Light", Calibri, ${CARLITO}, Arial, sans-serif`,
  "aptos narrow": `"Aptos Narrow", Calibri, ${CARLITO}, Arial, sans-serif`,
  aptos: `Aptos, "Segoe UI", "Helvetica Neue", Arial, sans-serif`,
  arial: `Arial, "Helvetica Neue", sans-serif`,
  "times new roman": `"Times New Roman", Times, serif`,
  cambria: `Cambria, Georgia, serif`,
  georgia: `Georgia, serif`,
  "courier new": `"Courier New", Courier, monospace`,
};

export function fontStack(name?: string): string {
  const n = (name || DEFAULT_FONT).replace(/["\\;{}]/g, "").trim() || DEFAULT_FONT;
  return STACKS[n.toLowerCase()] ?? `"${n}", Arial, sans-serif`;
}

export const fontPx = (s?: CellStyle) => (s?.fs ?? DEFAULT_PT) * PX_PER_PT;
/** Satır aralığı (px): kaydırılan metnin bir satırı ve tek satırın boyu. */
export const linePx = (s?: CellStyle) => fontPx(s) * LINE_RATIO;

/** Canvas ölçümü için `font` kısaltması. */
export function canvasFont(s?: CellStyle): string {
  return `${s?.i ? "italic " : ""}${s?.b ? 700 : 400} ${fontPx(s)}px ${fontStack(s?.ff)}`;
}
