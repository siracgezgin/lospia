"use client";

import { memo } from "react";
import { ImageOff } from "lucide-react";
import { formatValue, alignOf } from "@/lib/sheets/format";
import { isError, type Scalar } from "@/lib/sheets/formula";
import { fontPx, fontStack, linePx } from "@/lib/sheets/fonts";
import { CELL_PAD, INDENT_PX, textWidth } from "@/lib/sheets/autofit";
import { colWidth, key, styleIn, type BorderSide, type CellStyle, type MergeRect, type Sheet } from "@/lib/sheets/model";

/**
 * IZGARANIN ÇİZİMİ — bir dikdörtgen bölgenin katmanları.
 *
 * Sıra Excel'inki: kılavuz çizgileri → dolgu → metin → kenarlık → görsel.
 * Hücre başına bir kutu ÇİZİLMEZ: boş hücrenin yeri yalnız iki çizgidir, dolu
 * hücre kendi içeriğini koyar. 40×40'lık bir ekranda 1.600 kutu yerine 80 çizgi
 * ve dolu hücreler vardır; seçim değişince bu bölge hiç yeniden çizilmez
 * (`memo`) — seçim ayrı bir katmandır.
 *
 * Kenarlık iki komşu hücrede de yazılı olabilir; ikisi de AYNI pikselin
 * (hücrelerin ortak çizgisi) üstüne çizer, kalınlaşmaz.
 */
const GRID = "#d9d9d9";
const at = (left: number, top: number, width: number, height: number): React.CSSProperties => ({ position: "absolute", left, top, width, height });

/** "medium #1f4e78" → CSS kenarlığı. Ayrıntısı olmayan (eski) kenarlık ince gri. */
export function edgeCss(st: CellStyle, side: BorderSide): string | undefined {
  if (!st.bd?.includes(side)) return undefined;
  const spec = st.bs?.[side];
  if (!spec) return "1px solid var(--color-line-strong)";
  const [line, color = "#000000"] = spec.split(" ");
  switch (line) {
    case "medium": return `2px solid ${color}`;
    case "thick": return `3px solid ${color}`;
    case "double": return `3px double ${color}`;
    case "dotted": case "hair": return `1px dotted ${color}`;
    case "dashed": case "dashDot": case "dashDotDot": case "slantDashDot": return `1px dashed ${color}`;
    case "mediumDashed": case "mediumDashDot": case "mediumDashDotDot": return `2px dashed ${color}`;
    default: return `1px solid ${color}`;
  }
}

/** Hücre yazısının CSS'i — ızgara ve hücre içi düzenleyici aynı kaynaktan. */
export function textCss(st: CellStyle | undefined): React.CSSProperties {
  return {
    fontFamily: fontStack(st?.ff),
    fontSize: fontPx(st),
    lineHeight: `${linePx(st)}px`,
    fontWeight: st?.b ? 700 : 400,
    fontStyle: st?.i ? "italic" : undefined,
    textDecoration: st?.u || st?.x ? `${st.u ? "underline" : ""} ${st.x ? "line-through" : ""}`.trim() : undefined,
    color: st?.fg,
  };
}

const FLEX = { t: "flex-start", m: "center", b: "flex-end" } as const;

export interface RegionProps {
  sheet: Sheet;
  values: Map<string, Scalar>;
  /** Çizilecek aralık (uçlar dahil). */
  r1: number; r2: number; c1: number; c2: number;
  /** Satır üstleri / sütun solları; sonda toplam (uzunluk = adet + 1). */
  tops: number[];
  lefts: number[];
  merges: Map<string, MergeRect>;
  mergeList: MergeRect[];
  imageUrls: Record<string, string>;
  /** Bul'un eşleştiği hücreler. */
  found: Set<string> | null;
  /** Düzenlenen hücre — metni kutuda, burada çizilmez. */
  editKey: string | null;
  /** 0 = yazı tipi inmedi, ölçüm yok (sunucu çizimi). */
  epoch: number;
}

export const Region = memo(function Region({
  sheet, values, r1, r2, c1, c2, tops, lefts, merges, mergeList, imageUrls, found, editKey, epoch,
}: RegionProps) {
  if (r2 < r1 || c2 < c1) return null;
  const x0 = lefts[c1], y0 = tops[r1], X = lefts[c2 + 1], Y = tops[r2 + 1];
  const lines: React.ReactNode[] = [];
  const erase: React.ReactNode[] = [];
  const fills: React.ReactNode[] = [];
  const texts: React.ReactNode[] = [];
  const edges: React.ReactNode[] = [];
  const images: React.ReactNode[] = [];

  if (!sheet.noGrid) {
    for (let r = r1; r <= r2; r++) {
      if (tops[r + 1] > tops[r]) lines.push(<i key={`r${r}`} style={{ position: "absolute", left: x0, top: tops[r + 1] - 1, width: X - x0, borderTop: `1px solid ${GRID}` }} />);
    }
    for (let c = c1; c <= c2; c++) {
      if (lefts[c + 1] > lefts[c]) lines.push(<i key={`c${c}`} style={{ position: "absolute", left: lefts[c + 1] - 1, top: y0, height: Y - y0, borderLeft: `1px solid ${GRID}` }} />);
    }
  }

  const filled = (r: number, c: number) => {
    const cell = sheet.cells[key(r, c)];
    return !!cell && ((cell.v ?? "") !== "" || (cell.f ?? "") !== "" || !!cell.img);
  };

  const draw = (r: number, c: number, m: MergeRect | undefined) => {
    const k = key(r, c);
    const cell = sheet.cells[k];
    const er = m ? Math.min(m.r2, sheet.rows - 1) : r, ec = m ? Math.min(m.c2, sheet.cols - 1) : c;
    const x = lefts[c], y = tops[r], w = lefts[ec + 1] - x, h = tops[er + 1] - y;
    if (w <= 0 || h <= 0) return;
    const st = styleIn(sheet, cell?.s);

    /* Birleşik alan içindeki kılavuz çizgilerini örter; dolgu da kendi
       çizgilerinin ve üst/sol komşusunun çizgisinin üstüne gelir (Excel gibi). */
    if (st?.bg) fills.push(<div key={k} style={{ ...at(x - 1, y - 1, w + 1, h + 1), background: st.bg }} />);
    else if (m && !sheet.noGrid) fills.push(<div key={k} style={{ ...at(x, y, w - 1, h - 1), background: "#fff" }} />);
    if (found?.has(k)) fills.push(<div key={`f${k}`} style={{ ...at(x, y, w - 1, h - 1), background: "#ffe58a" }} />);

    if (st?.bd) {
      edges.push(
        <div
          key={k}
          style={{
            ...at(x - 1, y - 1, w + 1, h + 1), boxSizing: "border-box",
            borderTop: edgeCss(st, "t"), borderLeft: edgeCss(st, "l"), borderBottom: edgeCss(st, "b"), borderRight: edgeCss(st, "r"),
          }}
        />,
      );
    }

    if (cell?.img) {
      /* GÖRSEL YAYILMASI — Excel'de görsel hücrenin içinde değil ÜSTÜNDE yüzer
         ve birden çok hücreyi kaplar; hücreler birleştirilmez. */
      const iw = (lefts[Math.min(sheet.cols, c + Math.max(1, cell.img.cs ?? 1))] ?? X) - x;
      const ih = (tops[Math.min(sheet.rows, r + Math.max(1, cell.img.rs ?? 1))] ?? Y) - y;
      const box = at(x, y, Math.max(w, iw), Math.max(h, ih));
      const url = imageUrls[cell.img.id];
      images.push(url
        ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={k} data-img={cell.img.id} src={url} alt={cell.img.name ?? "Görsel"} loading="lazy" draggable={false} className="max-w-none object-contain p-0.5" style={box} />
        ) : (
          /* Adres henüz gelmediyse ya da kayıt silindiyse hücre BOŞ kalmaz. */
          <span key={k} className="grid place-items-center text-subtle" style={box}><ImageOff size={14} aria-hidden /></span>
        ));
      return;
    }
    if (!cell || k === editKey) return;

    const val = values.get(k) ?? "";
    let text = formatValue(val, st);
    if (text === "") return;
    const css = textCss(st);
    if (isError(val)) css.color = "#c81e3c";
    if (cell.href && !st?.fg) { css.color = "#0563c1"; css.textDecoration = "underline"; }
    const align = alignOf(val, st);
    const va = st?.va ?? sheet.va ?? (st?.w ? "t" : "m");
    const ind = (st?.ind ?? 0) * INDENT_PX;

    if (st?.w) {
      texts.push(
        <div key={k} style={{ ...at(x, y, w - 1, h - 1), overflow: "hidden", display: "flex", alignItems: FLEX[va], padding: `0 ${CELL_PAD}px`, ...css }}>
          <span style={{ width: "100%", whiteSpace: "pre-wrap", overflowWrap: "break-word", textAlign: align, paddingLeft: align === "left" ? ind : 0, paddingRight: align === "right" ? ind : 0 }}>{text}</span>
        </div>,
      );
      return;
    }

    text = text.replace(/\n/g, " ");
    const room = w - 1 - CELL_PAD * 2 - ind;
    let tw = epoch > 0 ? textWidth(text, st) : 0;
    const numeric = typeof val === "number" && st?.n !== "text";
    if (tw > room && numeric && !st?.nf && (st?.n ?? "auto") === "auto" && text.includes(",")) {
      /* "Genel" biçimli ondalıklı sayı Excel'de sığacak kadar yuvarlanır. */
      for (let d = 9; d >= 0 && tw > room; d--) {
        text = String(Number((val as number).toFixed(d))).replace(".", ",");
        tw = textWidth(text, st);
      }
    }

    const base = {
      ...css, display: "flex", alignItems: FLEX[va], overflow: "hidden", whiteSpace: "pre" as const,
    };
    if (tw <= room) {
      texts.push(
        <div
          key={k}
          style={{
            ...at(x, y, w - 1, h - 1), ...base,
            justifyContent: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start",
            paddingLeft: CELL_PAD + (align === "left" ? ind : 0), paddingRight: CELL_PAD + (align === "right" ? ind : 0),
          }}
        >
          {text}
        </div>,
      );
      return;
    }

    /* TAŞMA — Excel davranışı: komşu BOŞSA metin onun üstüne taşar. "Boş" =
       değeri yok; yalnız biçim taşıyan hücre engel değildir. */
    const off = align === "right" ? w - 1 - CELL_PAD - ind - tw : align === "center" ? (w - 1 - tw) / 2 : CELL_PAD + ind;
    let L = 0, R = 0, cl = c, cr = ec;
    if (!m) {
      while (off + L < 0 && cl > 0 && !filled(r, cl - 1) && !merges.has(key(r, cl - 1))) { cl--; L += colWidth(sheet, cl); }
      while (off + tw > w + R && cr < sheet.cols - 1 && !filled(r, cr + 1) && !merges.has(key(r, cr + 1))) { cr++; R += colWidth(sheet, cr); }
    }
    if (numeric && (off + L < 0 || off + tw > w + R)) {
      /* Sığmayan sayı KIRPILMAZ: "1.250,00"nin "1.25" görünmesi yanlış bilgidir. */
      const n = Math.max(1, Math.floor((w - 4) / textWidth("#", st)));
      texts.push(<div key={k} title={text} style={{ ...at(x, y, w - 1, h - 1), ...base, justifyContent: "center" }}>{"#".repeat(n)}</div>);
      return;
    }
    if (!sheet.noGrid) {
      /* Taşan metnin altındaki dikey çizgiler silinir (Excel de çizmez). */
      for (let q = cl; q < cr; q++) {
        const edge = lefts[q + 1] - x;
        if (edge < off - 1 || edge > off + tw + 1) continue;
        if (sheet.cells[key(r, q)]?.s?.bg || sheet.cells[key(r, q + 1)]?.s?.bg) continue;
        erase.push(<i key={`${k}:${q}`} style={{ position: "absolute", left: lefts[q + 1] - 1, top: y, height: h - 1, borderLeft: "1px solid #fff" }} />);
      }
    }
    texts.push(
      <div key={k} style={{ ...at(x - L, y, w - 1 + L + R, h - 1), ...base }}>
        <span style={{ position: "relative", left: L + off, flexShrink: 0 }}>{text}</span>
      </div>,
    );
  };

  for (let r = r1; r <= r2; r++) {
    if (tops[r + 1] <= tops[r]) continue;
    for (let c = c1; c <= c2; c++) {
      if (lefts[c + 1] <= lefts[c] || merges.has(key(r, c))) continue;
      if (sheet.cells[key(r, c)]) draw(r, c, undefined);
    }
  }
  /* Birleşmeler bölgeye DEĞİYORSA çizilir: çapası ekranın dışında kalan
     birleşik hücre kaydırınca kayboluyordu. */
  for (const m of mergeList) {
    if (m.r2 >= r1 && m.r1 <= r2 && m.c2 >= c1 && m.c1 <= c2) draw(m.r1, m.c1, m);
  }

  return <>{lines}{erase}{fills}{texts}{edges}{images}</>;
});
