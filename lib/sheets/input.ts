/**
 * YAZILANI ANLAMA — "1.250,50 ₺" bir sayıdır, metin değil.
 *
 * Excel'den ya da bir belgeden yapıştırılan tutar ekranda göründüğü gibi gelir:
 * "1.250,50". Motor yalnız düz sayıyı ("1250,5") tanıdığı için bu hücre METİN
 * oluyor, toplama girmiyordu; "%20" yazınca da hücrede 0,2 görünüyordu. Excel
 * ikisini de sayıya çevirip biçimi hücreye verir; burada da öyle.
 *
 * Yalnız kesin olan çevrilir: binlik noktası ÜÇERLİ gruplanmışsa, para simgesi
 * ya da yüzde işareti varsa. "1.25", "12.03.2026", "0532 111" olduğu gibi kalır.
 */
import type { CellStyle } from "./model";

const CURRENCY: Record<string, Pick<CellStyle, "n" | "nf">> = {
  "₺": { n: "money" }, TL: { n: "money" }, TRY: { n: "money" },
  $: { n: "money", nf: "[$$-409]#,##0.00" }, USD: { n: "money", nf: "[$$-409]#,##0.00" },
  "€": { n: "money", nf: "[$€-407]#,##0.00" }, EUR: { n: "money", nf: "[$€-407]#,##0.00" },
  "£": { n: "money", nf: "[$£-809]#,##0.00" },
};

export function readInput(raw: string): { v: string; s?: Partial<CellStyle> } {
  const t = raw.trim();
  if (!t || t.length > 40) return { v: raw };
  const pct = /^%\s*(-?[\d.,]+)$|^(-?[\d.,]+)\s*%$/.exec(t);
  const cur = /^(-?)\s*(₺|\$|€|£|TL|TRY|USD|EUR)?\s*(-?[\d.,]+)\s*(₺|\$|€|£|TL|TRY|USD|EUR)?$/i.exec(t);
  const body = pct ? pct[1] ?? pct[2] : cur?.[3];
  if (!body) return { v: raw };
  const symbol = pct ? "" : (cur?.[2] ?? cur?.[4] ?? "").toUpperCase();
  const grouped = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(body);
  const plain = /^-?\d+(,\d+)?$/.test(body);
  /* Noktalı ondalık ("1.5", "%1.5") yalnız simge ya da yüzde varsa okunur. */
  const dotted = /^-?\d+\.\d+$/.test(body) && (pct || symbol);
  if (!grouped && !plain && !dotted) return { v: raw };
  if (!grouped && !pct && !symbol) return { v: raw };
  const num = Number(grouped || plain ? body.replace(/\./g, "").replace(",", ".") : body) * (cur?.[1] === "-" ? -1 : 1);
  if (!Number.isFinite(num)) return { v: raw };
  const decimals = (grouped || plain ? /,(\d+)$/ : /\.(\d+)$/).exec(body)?.[1].length ?? 0;
  if (pct) return { v: String(Number((num / 100).toFixed(10))), s: { n: "percent", d: decimals } };
  if (symbol) return { v: String(num), s: CURRENCY[symbol] };
  return { v: String(num), s: { n: "number", d: decimals } };
}
