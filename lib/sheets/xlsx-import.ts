/**
 * YÜKLENEN .XLSX → SİSTEMİN KENDİ TABLOSU.
 *
 * Sıraç (2026-09-16): "Ee düzenleme nerde?"
 *
 * Yüklenen Excel önce yalnız salt okunur gösteriliyordu. Düzenlemenin iki yolu
 * vardı ve ikisi aynı şey değil:
 *
 *   (a) DOSYAYI YERİNDE DÜZENLE — ızgarada değiştir, .xlsx'i yeniden yaz.
 *       REDDEDİLDİ: her kayıtta dosyayı baştan üretmek demek. ExcelJS'in
 *       okuyamadığı her şey (grafik, pivot, koşullu biçim, gömülü görsel,
 *       veri doğrulama) sessizce SİLİNİR. Kullanıcı "bir hücreyi düzelttim"
 *       sanırken dosyanın yarısını kaybedebilir.
 *
 *   (b) SİSTEME AKTAR — içeriği uygulamanın kendi tablo modeline çevir, orada
 *       düzenle. Seçilen bu. Uygulamanın tablo düzenleyicisi zaten var, çok
 *       kullanıcılı, sürüm tutuyor ve ekip onu zaten kullanıyor (Üretim
 *       Föyleri, AFR-AF hep "Tablo").
 *
 * YÜKLENEN DOSYA SİLİNMEZ. Aktarım bir KOPYA üretir; orijinal .xlsx Drive'da
 * olduğu gibi durur. Böylece "hangi kopya doğru?" sorusunun cevabı bellidir:
 * orijinal = geldiği hâli, tablo = üstünde çalıştığımız hâli. Dönüşümde bir
 * şey kaybolursa orijinal hâlâ yerinde.
 */

import type { BorderSide, Cell, CellStyle, NumberFormat, Sheet, WorkbookSnapshot } from "./model";
import { key, newSheetId, DEFAULT_COL_W, MAX_ROWS, MAX_COLS } from "./model";

type RawColor = { argb?: string; theme?: number; tint?: number; indexed?: number };
type RawEdge = { style?: string; color?: RawColor };

/** ExcelJS'ten okunan ham hücre — kütüphane tipine bağlanmadan. */
type RawCell = {
  value: unknown;
  formula?: string;
  numFmt?: string;
  font?: { name?: string; size?: number; bold?: boolean; italic?: boolean; underline?: unknown; strike?: boolean; color?: RawColor };
  alignment?: { horizontal?: string; vertical?: string; wrapText?: boolean; indent?: number };
  fill?: { type?: string; pattern?: string; fgColor?: RawColor; stops?: { color?: RawColor }[] };
  border?: { top?: RawEdge; left?: RawEdge; bottom?: RawEdge; right?: RawEdge };
};

/* ── RENK ─────────────────────────────────────────────────────────────────
   Excel'de renk üç türlü yazılır: doğrudan (argb), TEMA sırası + açma/koyma
   (theme/tint) ve eski palet sırası (indexed). Yalnız argb okunuyordu; hazır
   "tablo stili" ya da tema paletiyle boyanan başlıklar beyaz geliyordu. */
const OFFICE_THEME = ["ffffff", "000000", "e7e6e6", "44546a", "4472c4", "ed7d31", "a5a5a5", "ffc000", "5b9bd5", "70ad47", "0563c1", "954f72"];
const INDEXED = [
  "000000", "ffffff", "ff0000", "00ff00", "0000ff", "ffff00", "ff00ff", "00ffff",
  "000000", "ffffff", "ff0000", "00ff00", "0000ff", "ffff00", "ff00ff", "00ffff",
  "800000", "008000", "000080", "808000", "800080", "008080", "c0c0c0", "808080",
  "9999ff", "993366", "ffffcc", "ccffff", "660066", "ff8080", "0066cc", "ccccff",
  "000080", "ff00ff", "ffff00", "00ffff", "800080", "800000", "008080", "0000ff",
  "00ccff", "ccffff", "ccffcc", "ffff99", "99ccff", "ff99cc", "cc99ff", "ffcc99",
  "3366ff", "33cccc", "99cc00", "ffcc00", "ff9900", "ff6600", "666699", "969696",
  "003366", "339966", "003300", "333300", "993300", "993366", "333399", "333333",
];

/** Dosyanın kendi tema paleti — Excel'in tema sırasıyla (0 = açık zemin). */
function themeOf(wb: unknown): string[] {
  const xml = (wb as { _themes?: Record<string, unknown> })._themes?.theme1;
  if (typeof xml !== "string") return OFFICE_THEME;
  const pick = (tag: string) =>
    new RegExp(`<a:${tag}>[\\s\\S]*?(?:lastClr|srgbClr val)="([0-9A-Fa-f]{6})"`).exec(xml)?.[1].toLowerCase();
  return ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"]
    .map((t, i) => pick(t) ?? OFFICE_THEME[i]);
}

/** Excel'in açma/koyma kuralı: HSL açıklığı üstünde. */
function tinted(hex: string, tint: number): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let l = (max + min) / 2;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const c = (1 - Math.abs(2 * l - 1)) * sat, x = c * (1 - Math.abs((h % 2) - 1)), m = l - c / 2;
  const rgb = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return rgb.map((v) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, "0")).join("");
}

/** Excel rengi → "#aabbcc". Saydam ya da "otomatik" renk atlanır. */
function hexOf(c: RawColor | undefined, theme: string[]): string | undefined {
  if (!c) return undefined;
  const hex = c.argb && /^[0-9a-f]{8}$/i.test(c.argb)
    ? (c.argb.slice(0, 2) === "00" ? undefined : c.argb.slice(2))
    : typeof c.theme === "number" ? theme[c.theme]
    : typeof c.indexed === "number" ? INDEXED[c.indexed] : undefined;
  if (!hex) return undefined;
  return `#${(c.tint ? tinted(hex.toLowerCase(), c.tint) : hex).toLowerCase()}`;
}

/** Excel sayı biçimi → modelin bildiği tür (listede hangisi seçili görünsün,
 *  sıralama nasıl davransın). Ekrandaki görünüşü kodun KENDİSİ verir (`nf`,
 *  bkz. number-format.ts). */
function numberFormatOf(numFmt?: string): Pick<CellStyle, "n" | "d" | "nf"> {
  if (!numFmt || /^general$/i.test(numFmt)) return {};
  if (numFmt === "@") return { n: "text" };
  /* "[$-41F]" yalnız DİL etiketidir; içindeki "$" yüzünden Türkçe tarih para
     sanılıyordu. */
  const f = numFmt.replace(/\[\$-[^\]]*\]/g, "").toLowerCase();
  const bare = f.replace(/"[^"]*"|\\./g, "").replace(/\[[^\]]*\]/g, "");
  const is = (n: NumberFormat) => ({ n, nf: numFmt });
  if (bare.includes("%")) return is("percent");
  if (/[ymdhs]/.test(bare) && !/[#0]/.test(bare.replace(/s\.0+/g, ""))) return is("date");
  if (/[₺$€£]|\btry\b|\btl\b|\busd\b|\beur\b/.test(f)) return is("money");
  if (/[#0]/.test(bare)) return is("number");
  return {};
}

const SIDES: [keyof NonNullable<RawCell["border"]>, BorderSide][] = [["top", "t"], ["left", "l"], ["bottom", "b"], ["right", "r"]];

/** Kenarlık → modelin `bd` + `bs` alanları. */
function bordersOf(border: RawCell["border"], theme: string[]): Pick<CellStyle, "bd" | "bs"> {
  const bs: NonNullable<CellStyle["bs"]> = {};
  for (const [name, side] of SIDES) {
    const e = border?.[name];
    if (e?.style && e.style !== "none") bs[side] = `${e.style} ${hexOf(e.color, theme) ?? "#000000"}`;
  }
  const bd = SIDES.filter(([, side]) => bs[side]).map(([, side]) => side).join("");
  return bd ? { bd, bs } : {};
}

function styleOf(c: RawCell, theme: string[], font: Pick<Sheet, "ff" | "fs">): CellStyle | undefined {
  const s: CellStyle = {};
  if (c.font?.bold) s.b = true;
  if (c.font?.italic) s.i = true;
  if (c.font?.underline) s.u = true;
  if (c.font?.strike) s.x = true;
  /* Sayfanın kendi yazı tipi/puntosu hücrede TEKRARLANMAZ (bkz. Sheet.ff). */
  const name = c.font?.name;
  if (name && name !== (font.ff ?? "Calibri")) s.ff = name;
  const size = c.font?.size;
  if (size && size !== (font.fs ?? 11)) s.fs = size;
  const fg = hexOf(c.font?.color, theme);
  /* Siyah yazı rengi YAZILMAZ: modelin varsayılanı zaten mürekkep ve her
     hücreye renk basmak hem anlık görüntüyü şişirir hem temayı ezer. */
  if (fg && fg !== "#000000") s.fg = fg;
  const bg = c.fill?.type === "gradient" ? hexOf(c.fill.stops?.[0]?.color, theme)
    : c.fill?.type === "pattern" && c.fill.pattern !== "none" ? hexOf(c.fill.fgColor, theme) : undefined;
  if (bg && bg !== "#ffffff") s.bg = bg;
  const h = c.alignment?.horizontal;
  if (h === "left" || h === "center" || h === "right") s.a = h[0] as "l" | "c" | "r";
  else if (h === "centerContinuous" || h === "distributed") s.a = "c";
  const v = c.alignment?.vertical;
  if (v === "top" || v === "middle") s.va = v[0] as "t" | "m";     // "bottom" sayfanın varsayılanı
  if (c.alignment?.wrapText) s.w = true;
  if (c.alignment?.indent) s.ind = c.alignment.indent;
  Object.assign(s, numberFormatOf(c.numFmt), bordersOf(c.border, theme));
  return Object.keys(s).length > 0 ? s : undefined;
}

/** Hücrenin GÖRÜNEN değeri — formülde sonuç, tarihte yerel biçim. */
function valueOf(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "DOĞRU" : "YANLIŞ";
  if (typeof v === "number") return String(v);
  if (v instanceof Date) {
    return new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(v);
  }
  const o = v as Record<string, unknown>;
  if ("result" in o) return valueOf(o.result);
  if ("text" in o) return valueOf(o.text);
  if ("richText" in o && Array.isArray(o.richText)) {
    return (o.richText as { text?: string }[]).map((r) => r.text ?? "").join("");
  }
  if ("error" in o) return String(o.error);
  return "";
}

/** Dosyada gömülü bir görselin YERLEŞİMİ — baytı burada değil, kimliği var. */
/** ExcelJS çapası: tam hücre + hücre içi EMU ofseti (`native*`) ve eski kesirli değer. */
type RawAnchor = {
  col: number; row: number;
  nativeCol?: number; nativeRow?: number; nativeColOff?: number; nativeRowOff?: number;
};

export interface ImagePlacement {
  /** ExcelJS media dizinindeki sıra; aynı görsel birden çok yerde olabilir. */
  imageId: number;
  /** Kaçıncı sayfa (snapshot.sheets dizini). */
  sheet: number;
  /** Sıfır tabanlı hücre. */
  r: number;
  c: number;
  /** Kaç sütuna / satıra yayılıyor. */
  cs: number;
  rs: number;
  /** 17.11.2026'dan ÖNCEKİ aktarımın bu görseli koyduğu yer (çapanın kesirli
   *  değerini yuvarlıyordu; sütuna girintili görsel bir sağa düşüyordu).
   *  Yalnız eski tabloları düzelten betik okur
   *  (scripts/sheets-fix-image-anchors.ts) — hangi hücrenin "eski yerinde,
   *  dokunulmamış" durduğunu buradan anlar. */
  legacy?: { r: number; c: number; cs: number; rs: number };
}

export interface ImportReport {
  snapshot: WorkbookSnapshot;
  /** Kullanıcıya SÖYLENECEK kayıplar — sessiz kırpma yok. */
  notes: string[];
  /** Görseller bu modülde YÜKLENMEZ: burası saf dönüşüm, ağ işi çağıranın.
   *  Çağıran her biri için Drive kaydı açıp `img` alanını doldurur. */
  images: ImagePlacement[];
}

/**
 * ExcelJS çalışma kitabını modelin anlık görüntüsüne çevirir.
 *
 * `wb` tipi `unknown`: bu modül ExcelJS'i içe aktarmaz ki istemci paketine
 * kütüphane sızmasın. Çağıran (sunucu aksiyonu) yüklenmiş kitabı verir.
 */
export function workbookToSnapshot(wb: unknown): ImportReport {
  const book = wb as { worksheets: unknown[] };
  const notes: string[] = [];
  const sheets: Sheet[] = [];
  const images: ImagePlacement[] = [];
  const theme = themeOf(wb);

  for (const wsRaw of book.worksheets) {
    const ws = wsRaw as {
      name: string; rowCount: number; columnCount: number;
      getRow: (_r: number) => { getCell: (_c: number) => RawCell; height?: number; hidden?: boolean };
      getColumn: (_c: number) => { width?: number; hidden?: boolean };
      model?: { merges?: string[] };
      views?: { state?: string; xSplit?: number; ySplit?: number; showGridLines?: boolean }[];
      properties?: { defaultColWidth?: number; defaultRowHeight?: number; tabColor?: RawColor };
      getImages?: () => {
        imageId: string | number;
        range: { tl?: RawAnchor; br?: RawAnchor; ext?: { width?: number; height?: number } };
      }[];
    };

    const rowsWanted = Math.max(ws.rowCount, 1);
    const colsWanted = Math.max(ws.columnCount, 1);
    const rows = Math.min(rowsWanted, MAX_ROWS);
    const cols = Math.min(colsWanted, MAX_COLS);
    if (rowsWanted > rows || colsWanted > cols) {
      notes.push(
        `"${ws.name}" sayfası ${rowsWanted}×${colsWanted} boyutundaydı; ` +
        `${rows}×${cols} olarak alındı (sistem sınırı).`,
      );
    }

    /* BİRLEŞTİRMELER ÖNCE ÇÖZÜLÜR. ExcelJS bir birleşmenin HER hücresine ana
       hücrenin değerini veriyor; olduğu gibi yazsaydık "A5:C5"teki TOPLAM üç
       hücreye kopyalanırdı ve kullanıcı birleştirmeyi kaldırdığında yan yana
       üç "TOPLAM" görürdü. Modelde değeri yalnız SOL ÜST köşe taşır. */
    const merges: string[] = [];
    const covered = new Set<string>();
    for (const m of ws.model?.merges ?? []) {
      const p = parseRange(m);
      if (!p || p.r1 >= rows || p.c1 >= cols) continue;
      const r2 = Math.min(p.r2, rows - 1);
      const c2 = Math.min(p.c2, cols - 1);
      merges.push(`${p.r1}:${p.c1}:${r2}:${c2}`);
      for (let r = p.r1; r <= r2; r++) {
        for (let c = p.c1; c <= c2; c++) {
          if (r !== p.r1 || c !== p.c1) covered.add(key(r, c));
        }
      }
    }

    /* SAYFANIN YAZI TİPİ: dolu hücrelerde en çok geçen. Google E-Tablolar her
       hücreye "Arial 10" yazar — binlerce hücrede tekrarlamak yerine sayfaya
       bir kez konur. */
    const fonts = new Map<string, number>();
    let white = 0;
    for (let r = 1; r <= rows; r++) {
      const row = ws.getRow(r);
      for (let c = 1; c <= cols; c++) {
        const raw = row.getCell(c);
        if (raw.fill?.type === "pattern" && raw.fill.pattern === "solid" && hexOf(raw.fill.fgColor, theme) === "#ffffff") white++;
        if (raw.value === null || raw.value === undefined || raw.value === "") continue;
        const f = `${raw.font?.name ?? "Calibri"}|${raw.font?.size ?? 11}`;
        fonts.set(f, (fonts.get(f) ?? 0) + 1);
      }
    }
    const [mainFont, mainSize] = ([...fonts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Calibri|11").split("|");
    const font: Pick<Sheet, "ff" | "fs"> = {
      ...(mainFont !== "Calibri" ? { ff: mainFont } : {}),
      ...(Number(mainSize) !== 11 ? { fs: Number(mainSize) } : {}),
    };

    const cells: Record<string, Cell> = {};
    for (let r = 1; r <= rows; r++) {
      const row = ws.getRow(r);
      for (let c = 1; c <= cols; c++) {
        /* Birleşmenin gövdesi: değer sol üstte yazılı, burası BOŞ kalır. */
        if (covered.has(key(r - 1, c - 1))) continue;
        const raw = row.getCell(c);
        const v = valueOf(raw.value);
        /* FORMÜL KORUNUR. Model formülü kendi motoruyla yeniden hesaplıyor;
           desteklenmeyen bir fonksiyon varsa hücre hata gösterir ama ham
           metin kaybolmaz — `v` son bilinen sonucu taşır. */
        const f = raw.formula ? `=${raw.formula}` : undefined;
        let s = styleOf(raw, theme, font);
        /* EXCEL'DE METİN OLAN SAYI METİN KALIR. "01", "0532…", barkod gibi
           değerler dosyada metin hücresidir; model onları sayıya çevirip
           baştaki sıfırı atıyordu ("01" ekranda "1"). Hücre Excel'de metin
           tipindeyse ve sayı gibi görünüyorsa biçimi "Metin" yapılır. */
        if (!f && typeof raw.value === "string" && /^\s*[+-]?\d[\d.,]*\s*$/.test(raw.value) && s?.n === undefined) {
          s = { ...(s ?? {}), n: "text" };
        }
        if (!v && !f && !s) continue;   // seyrek model: boş hücre yazılmaz
        const cell: Cell = {};
        if (v) cell.v = v;
        if (f) cell.f = f;
        if (s) cell.s = s;
        const link = (raw.value as { hyperlink?: unknown } | null)?.hyperlink;
        if (typeof link === "string" && /^(https?:|mailto:)/i.test(link)) cell.href = link;
        cells[key(r - 1, c - 1)] = cell;
      }
    }
    /* BİRLEŞMENİN SAĞ VE ALT KENARI dosyada son sütunun / satırın hücresinde
       durur; o hücreler yukarıda atlandığı için çerçeve yarım kalıyordu. */
    for (const m of merges) {
      const [r1, c1, r2, c2] = m.split(":").map(Number);
      const right = bordersOf({ right: ws.getRow(r1 + 1).getCell(c2 + 1).border?.right }, theme);
      const bottom = bordersOf({ bottom: ws.getRow(r2 + 1).getCell(c1 + 1).border?.bottom }, theme);
      if (!right.bd && !bottom.bd) continue;
      const k = key(r1, c1);
      const prev = cells[k]?.s ?? {};
      const bs = { ...(prev.bs ?? {}), ...(right.bs ?? {}), ...(bottom.bs ?? {}) };
      cells[k] = { ...(cells[k] ?? {}), s: { ...prev, bs, bd: SIDES.filter(([, x]) => bs[x]).map(([, x]) => x).join("") } };
    }

    /* SATIR YÜKSEKLİKLERİ. İlk sürümde okunmuyordu ve sonuç ekranda görüldü
       (Sıraç, 2026-09-16: "böyle bozuk geliyor"): Excel'de yüksekliğe ayarlanmış
       çok satırlı ürün açıklamaları, sistemde 30 pikselik sabit satıra sıkışıp
       kırpılıyordu. Excel PUNTO kullanır, ızgara piksel — 1pt = 4/3px. */
    const rowH: Record<number, number> = {};
    for (let r = 1; r <= rows; r++) {
      const row = ws.getRow(r);
      const h = row?.height;
      if (row?.hidden) rowH[r - 1] = 0;
      else if (typeof h === "number" && h > 0) {
        rowH[r - 1] = Math.round(Math.min(Math.max(h * (4 / 3), 4), 546));
      }
    }

    const colW: Record<number, number> = {};
    for (let c = 1; c <= cols; c++) {
      const col = ws.getColumn(c);
      const w = col?.width;
      /* Excel genişliği KARAKTER birimindedir (dolgu dahil); Calibri 11'de bir
         karakter 7 pikseldir, yani çarpım dosyadakiyle aynı pikseli verir. */
      if (col?.hidden) colW[c - 1] = 0;
      else if (typeof w === "number" && w > 0) colW[c - 1] = Math.round(Math.min(Math.max(w * 7, 8), 1790));
    }

    /* GÖMÜLÜ GÖRSELLER. Excel'de görsel hücrenin İÇİNDE değil ÜSTÜNDE yüzer ve
       bir aralığı kaplar; modelin CellImage'i de aynı şeyi yapıyor (cs/rs).
       Bayt BURADA taşınmaz — bu modül saf dönüşüm, yükleme çağıranın işi. */
    const sheetIndex = sheets.length;
    /* GÖRSELİN HÜCRESİ, ÇAPANIN TAM SAYISINDAN — kesrinden değil.
       Eskiden `Math.round(tl.col)` kullanılıyordu. ExcelJS'in kesirli değeri
       sütun içi girintiyi yanlış birimle hesaplıyor; sütuna ~23 px'ten fazla
       girintili her görsel BİR SAĞDAKİ sütuna düşüyordu (Volkan Bey'in
       dosyasında 05–07 numaralı ürün fotoğrafları "İmalatçı numunesi"
       sütununa kaymıştı — 17.11.2026). Artık çapa hücresi ve EMU ofseti
       okunur; görsel, alanının ÇOĞUNUN durduğu hücreye yazılır:
         • başlangıç hücresinin yarısından sonra başlıyor ve sonrakine
           uzanıyorsa SONRAKİ hücreden başlar,
         • bitiş hücresine yalnız birkaç piksel taşıyorsa o hücre sayılmaz. */
    const EMU_PER_PX = 9525;
    const colPx = (c0: number) => {
      const w = ws.getColumn(c0 + 1)?.width;
      /* Genişliği yazılmamış sütun SAYFANIN varsayılanını kullanır (Google
         Sheets dışa aktarımında 12,63 karakter ≈ 93 px). 64 px varsayınca
         100 px'lik fotoğraf yan sütuna taşıyor sanılıp yandaki fotoğrafın
         üstüne yayılıyordu. */
      const d = ws.properties?.defaultColWidth;
      return typeof w === "number" && w > 0 ? w * 7 + 5 : typeof d === "number" && d > 0 ? d * 7 + 5 : 64;
    };
    const rowPx = (r0: number) => {
      const h = ws.getRow(r0 + 1)?.height;
      const d = ws.properties?.defaultRowHeight;
      return typeof h === "number" && h > 0 ? h * (4 / 3) : typeof d === "number" && d > 0 ? d * (4 / 3) : 20;
    };
    const axis = (
      from: number, fromOff: number, to: number | null, toOff: number,
      extPx: number | null, size: (_i: number) => number,
    ): [start: number, count: number] => {
      let end = to;
      let endOff = toOff;
      if (end === null) {
        /* Tek çapalı görsel: bitiş, boyutundan (ext) yürünerek bulunur. */
        if (!extPx || extPx <= 0) return [from, 1];
        let left = fromOff + extPx;
        end = from;
        while (left > size(end) && end - from < 200) { left -= size(end); end++; }
        endOff = left;
      }
      let start = from;
      if (end > from && fromOff > size(from) * 0.5) start = from + 1;
      if (end > start && endOff < Math.max(6, size(end) * 0.15)) end -= 1;
      return [start, Math.max(1, end - start + 1)];
    };
    for (const im of ws.getImages?.() ?? []) {
      const tl = im.range?.tl;
      if (!tl) continue;
      const br = im.range?.br ?? null;
      const cell = (a: RawAnchor, k: "Col" | "Row") => {
        const native = a[`native${k}`];
        return typeof native === "number" ? native : Math.floor(k === "Col" ? a.col : a.row);
      };
      const off = (a: RawAnchor, k: "Col" | "Row") => (a[`native${k}Off`] ?? 0) / EMU_PER_PX;
      const [c, cs] = axis(cell(tl, "Col"), off(tl, "Col"), br ? cell(br, "Col") : null, br ? off(br, "Col") : 0, im.range.ext?.width ?? null, colPx);
      const [r, rs] = axis(cell(tl, "Row"), off(tl, "Row"), br ? cell(br, "Row") : null, br ? off(br, "Row") : 0, im.range.ext?.height ?? null, rowPx);
      if (r < 0 || c < 0 || r >= rows || c >= cols) continue;
      const lr = Math.round(tl.row), lc = Math.round(tl.col);
      images.push({
        imageId: Number(im.imageId), sheet: sheetIndex, r, c, cs, rs,
        legacy: {
          r: lr, c: lc,
          cs: br ? Math.max(1, Math.round(br.col) - lc) : 1,
          rs: br ? Math.max(1, Math.round(br.row) - lr) : 1,
        },
      });
    }

    sheets.push({
      id: newSheetId(),
      name: ws.name || `Sayfa${sheets.length + 1}`,
      rows: Math.max(rows, 20),
      cols: Math.max(cols, 8),
      cells,
      colW: Object.keys(colW).length ? colW : undefined,
      rowH: Object.keys(rowH).length ? rowH : undefined,
      merges: merges.length ? merges : undefined,
      ...viewOf(ws.views?.[0]),
      /* Baştan sona beyaza boyanmış sayfa, kılavuz çizgilerini gizlemek
         içindir; beyazı her hücreye yazmak yerine çizgiler kapatılır. */
      ...(ws.views?.[0]?.showGridLines === false || white > rows * cols * 0.6 ? { noGrid: true } : {}),
      ...font,
      dw: Math.round((ws.properties?.defaultColWidth || 64 / 7) * 7),
      dh: Math.round((ws.properties?.defaultRowHeight || 15) * (4 / 3)),
      va: "b",
      tab: hexOf(ws.properties?.tabColor, theme),
    });
  }

  if (sheets.length === 0) {
    sheets.push({
      id: newSheetId(), name: "Sayfa1", rows: 100, cols: 20, cells: {},
      colW: { 0: DEFAULT_COL_W },
    });
    notes.push("Dosyada okunabilir bir sayfa bulunamadı; boş bir tablo açıldı.");
  }

  /* GENEL UYARI BURADA YAZILMAZ. Bir zamanlar her aktarıma "grafik ve pivot
     aktarılmaz" cümlesi ekleniyordu; her seferinde çıkan uyarı üçüncü seferde
     okunmaz olur ve GERÇEKTEN bir şey kaybolduğunda da okunmaz. `notes` yalnız
     o dosyaya özgü kayıpları taşır: kırpılan sayfa, aktarılamayan görsel.
     Orijinal .xlsx zaten Drive'da duruyor. */

  return { snapshot: { engine: "wb", sheets, active: 0 }, notes, images };
}

/** Dondurulmuş bölmeler. "split" durumunda ySplit satır değil twip'tir. */
function viewOf(v?: { state?: string; xSplit?: number; ySplit?: number }): Pick<Sheet, "frozen" | "frozenC"> {
  if (v?.state !== "frozen") return {};
  return { frozen: v.ySplit || undefined, frozenC: v.xSplit || undefined };
}

/** "A1:C3" → sıfır tabanlı sınırlar. Tanınmayan biçim null döner. */
function parseRange(range: string): { r1: number; c1: number; r2: number; c2: number } | null {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(range.trim());
  if (!m) return null;
  const col = (s: string) => {
    let n = 0;
    for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  return { r1: Number(m[2]) - 1, c1: col(m[1]), r2: Number(m[4]) - 1, c2: col(m[3]) };
}
