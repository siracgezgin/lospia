/**
 * Hücre görüntüleme biçimi.
 *
 * Hesaplanan skaler → ekranda görünecek metin. Biçim seçilmemişse ("auto")
 * sayı, ondalığı varsa Türkçe ayraçla; yoksa binlik ayraçsız düz yazılır —
 * "Kod: 2026" gibi alanların 2.026 olmasını istemiyoruz.
 */

import { isError, type Scalar } from "./formula";
import type { CellStyle, NumberFormat } from "./model";
import { applyNumberFormat, isDatePattern } from "./number-format";

const TR = "tr-TR";

export function formatValue(value: Scalar, style?: CellStyle): string {
  if (value === "" || value === null || value === undefined) return "";
  if (isError(value)) return value;
  if (typeof value === "boolean") return value ? "DOĞRU" : "YANLIŞ";

  const fmt: NumberFormat = style?.n ?? "auto";
  if (fmt === "text") return String(value);

  if (typeof value !== "number") {
    /* Aktarılan tarih "12.03.2026" metni olarak durur; dosyadaki biçim
       ("d mmmm yyyy") yine uygulanır. */
    if (style?.nf) {
      const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(String(value));
      if (m && isDatePattern(style.nf)) {
        const serial = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) / 86400000 + 25569;
        return applyNumberFormat(serial, style.nf) ?? String(value);
      }
    }
    return String(value);
  }
  /* NaN / Infinity ekrana SIZMASIN: taşan bir hesap (ör. 10^400) hücreye
     "NaN" yazıyordu; kullanıcı bunu bir değer sanıyor. Excel gibi hata göster. */
  if (!Number.isFinite(value)) return "#DEĞER!";

  /* Dosyadan gelen Excel kodu her şeyden önce gelir ("$1,200" ₺ olmasın). */
  if (style?.nf) {
    const out = applyNumberFormat(value, style.nf);
    if (out !== null) return out;
  }

  const d = style?.d;
  switch (fmt) {
    case "money":
      return value.toLocaleString(TR, {
        style: "currency", currency: "TRY",
        minimumFractionDigits: d ?? 2, maximumFractionDigits: d ?? 2,
      });
    case "percent":
      return value.toLocaleString(TR, {
        style: "percent",
        minimumFractionDigits: d ?? 0, maximumFractionDigits: d ?? 2,
      });
    case "number":
      return value.toLocaleString(TR, {
        minimumFractionDigits: d ?? 0, maximumFractionDigits: d ?? 2,
      });
    case "date": {
      // Excel seri numarası (1900 tabanı) → tarih; değilse olduğu gibi.
      if (value > 0 && value < 100000) {
        const ms = (value - 25569) * 86400000;
        const dt = new Date(ms);
        if (!Number.isNaN(dt.getTime())) return dt.toLocaleDateString(TR);
      }
      return String(value);
    }
    default: {
      // auto — ondalıklıysa en fazla 10 basamak, binlik ayraç YOK.
      if (Number.isInteger(value)) return String(value);
      return String(Number(value.toFixed(10))).replace(".", ",");
    }
  }
}

/** Hücre metni sağa mı yaslanmalı? (biçim yoksa: sayı sağa, metin sola) */
export function alignOf(value: Scalar, style?: CellStyle): "left" | "center" | "right" {
  if (style?.a === "l") return "left";
  if (style?.a === "c") return "center";
  if (style?.a === "r") return "right";
  if (isError(value) || typeof value === "boolean") return "center";
  if (typeof value === "number") return style?.n === "text" ? "left" : "right";
  /* Aktarılan tarih metin olarak durur ama Excel'de sayıdır: sağa yaslanır. */
  return style?.n === "date" && /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(String(value)) ? "right" : "left";
}

export const NUMBER_FORMAT_LABELS: { key: NumberFormat; label: string }[] = [
  { key: "auto",    label: "Genel" },
  { key: "number",  label: "Sayı" },
  { key: "money",   label: "Para birimi" },
  { key: "date",    label: "Tarih" },
  { key: "percent", label: "Yüzde" },
  { key: "text",    label: "Metin" },
];
