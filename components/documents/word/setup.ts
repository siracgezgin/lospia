/**
 * SAYFA YAPISI — yönlendirme ve kenar boşlukları.
 *
 * Belge düzeyinde bir ayardır ama veritabanında sütunu YOKTUR: gövdenin en
 * başına boş bir işaret olarak yazılır, `<div data-page="p 2.5 2.5 2.5 2.5">`.
 * Böylece yazıyla birlikte kopyalanır, yedeğe girer ve migration istemez.
 * İşaret düzenlenebilir alana HİÇ konmaz (kullanıcı ⌘A + Sil deyince
 * gitmesin): açılışta ayrılır, kaydederken başa eklenir.
 *
 * İşaretin ikinci görevi SÜRÜM: işareti olmayan yazı eski düzenleyiciden
 * kalmadır (bkz. `openBody`).
 */

export interface PageSetup {
  landscape: boolean;
  /** Santimetre. */
  top: number; right: number; bottom: number; left: number;
}

export const DEFAULT_SETUP: PageSetup = { landscape: false, top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 };

/** Word'ün "Kenar Boşlukları" listesi. */
export const MARGIN_PRESETS: { key: string; label: string; top: number; right: number; bottom: number; left: number }[] = [
  { key: "normal", label: "Normal", top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 },
  { key: "narrow", label: "Dar", top: 1.27, right: 1.27, bottom: 1.27, left: 1.27 },
  { key: "medium", label: "Orta", top: 2.54, right: 1.91, bottom: 2.54, left: 1.91 },
  { key: "wide", label: "Geniş", top: 2.54, right: 5.08, bottom: 2.54, left: 5.08 },
];

/** 1 cm kaç CSS pikseli (96 dpi). */
export const CM = 96 / 2.54;
/** İki yaprağın arasındaki boşluk (px). */
export const PAGE_GAP = 20;

const MARK = /^\s*<div data-page="([^"]*)"\s*>\s*<\/div>/i;
const VALUE = /^(p|l) (\d{1,2}(?:\.\d{1,2})?) (\d{1,2}(?:\.\d{1,2})?) (\d{1,2}(?:\.\d{1,2})?) (\d{1,2}(?:\.\d{1,2})?)$/;

const clamp = (n: number) => Math.min(8, Math.max(0, Math.round(n * 100) / 100));

/** Elle sürüklenen kenar boşluğu yazı alanını yutmasın: en az 5 cm kalır. */
export function cleanSetup(s: PageSetup): PageSetup {
  const w = s.landscape ? 29.7 : 21;
  const h = s.landscape ? 21 : 29.7;
  const left = clamp(s.left), top = clamp(s.top);
  return {
    landscape: s.landscape, top, left,
    right: Math.min(clamp(s.right), Math.max(0, w - left - 5)),
    bottom: Math.min(clamp(s.bottom), Math.max(0, h - top - 5)),
  };
}

function parseSetup(value: string): PageSetup | null {
  const m = VALUE.exec(value.trim());
  if (!m) return null;
  return cleanSetup({ landscape: m[1] === "l", top: +m[2], right: +m[3], bottom: +m[4], left: +m[5] });
}

export function setupMark(s: PageSetup): string {
  return `<div data-page="${s.landscape ? "l" : "p"} ${s.top} ${s.right} ${s.bottom} ${s.left}"></div>`;
}

/** Kayıtlı gövde → sayfa ayarı + düzenlenecek HTML. */
export function openBody(stored: string): { setup: PageSetup; html: string; legacy: boolean } {
  const m = MARK.exec(stored);
  if (!m) return { setup: DEFAULT_SETUP, html: stored, legacy: true };
  return { setup: parseSetup(m[1]) ?? DEFAULT_SETUP, html: stored.slice(m[0].length), legacy: false };
}

export interface PageBox {
  /** Yaprağın ölçüleri ve kenar boşlukları (px). */
  w: number; h: number; top: number; right: number; bottom: number; left: number;
  /** Yazı alanı (px). */
  contentW: number; contentH: number;
}

export function pageBox(s: PageSetup): PageBox {
  const w = (s.landscape ? 29.7 : 21) * CM, h = (s.landscape ? 21 : 29.7) * CM;
  const top = s.top * CM, right = s.right * CM, bottom = s.bottom * CM, left = s.left * CM;
  return { w, h, top, right, bottom, left, contentW: w - left - right, contentH: h - top - bottom };
}
