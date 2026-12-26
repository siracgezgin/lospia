/**
 * ANNUAL PLAN — yıllık plan takviminin modeli (Sıraç, 26.12.2026).
 *
 * Ekran: satır = ay, sütun = tür, hücrede gün rakamı + kısa ad. Kaynağı
 * Kampanya_Icerik_Takvimi_2027_v4.pdf'teki "Aslı Filinta 2027" tablosu;
 * Sıraç 26.12.2026'da ayları sola aldırdı.
 *
 * Dört sütundan Newsletter'ın kaynağı `newsletter_weeks`'tir (Newsletter
 * Plan); öteki üçü `year_plan_items`. Aynı bülten iki yerde tutulmaz.
 */

import { HUE } from "@/lib/design/hues";
import { isMonday } from "@/lib/newsletter/model";

export type PlanKind = "newsletter" | "sosyal_medya" | "kampanya" | "koleksiyon";
export type ItemKind = Exclude<PlanKind, "newsletter">;

/**
 * Sütun sırası + renk. Dört hue v4 tablosundan gelir (lacivert · yeşil ·
 * kırmızı · hardal) ve Trello düzenindedir: sütun kendi renginde bir LİSTE,
 * kayıt üstünde duran BEYAZ KART, gün rakamı rengin koyusunda bir kutucuk.
 *
 * AYIRT EDİLİRLİK ÖLÇÜLDÜ (Sıraç, 26.12.2026: "ayırt edilebilir olsun
 * renkler"). İlk hâlinde sütunlar L*97'de, kroması 5'ti: en yakın iki sütunun
 * farkı ΔE 4'tü, pembe ile krem yan yana aynı görünüyordu. Şimdi en yakın çift
 * ΔE 10, gün kutularında 19; hardalın hue'su turuncudan sarıya çekildi ki
 * kırmızıyla karışmasın. Yeni değer seçerken hepsini aynı L ve C'de tut
 * (OKLCH): liste .957/.024 · üstüne gelince .915/.05 · gün kutusu .895/.07 ·
 * yazı .40/.12. Yazı üç zeminde de ≥6:1.
 */
export interface PlanKindMeta {
  key: PlanKind;
  label: string;
  /** Simge kutusunun rengi — Newsletter Plan ve Collection modülleriyle aynı. */
  hex: string;
  /** Listenin ve kartın renkleri; `kindVars` ile kaba verilir. */
  lane: string;
  laneOver: string;
  tile: string;
  ink: string;
  solid: string;
}

export const PLAN_KINDS: PlanKindMeta[] = [
  { key: "newsletter",   label: "Newsletter",   hex: HUE.blue,  lane: "#eaf1ff", laneOver: "#d5e4fe", tile: "#cbddfe", ink: "#214487", solid: "#396ed6" },
  { key: "sosyal_medya", label: "Sosyal medya", hex: HUE.green, lane: "#e5f6e9", laneOver: "#cbedd3", tile: "#baebc7", ink: "#02572b", solid: "#017d41" },
  { key: "kampanya",     label: "Kampanya",     hex: HUE.red,   lane: "#feecea", laneOver: "#fed9d4", tile: "#ffcfca", ink: "#7c2623", solid: "#c4403b" },
  { key: "koleksiyon",   label: "Koleksiyon",   hex: HUE.gold,  lane: "#f9efdf", laneOver: "#f5e0be", tile: "#f5d8a8", ink: "#5f4202", solid: "#986b00" },
];

/** Türün renkleri CSS değişkeni olarak: `bg-[var(--k-lane)]`. */
export function kindVars(kind: PlanKind): React.CSSProperties {
  const k = kindMeta(kind);
  return {
    "--k-lane": k.lane, "--k-over": k.laneOver, "--k-tile": k.tile, "--k-ink": k.ink, "--k-solid": k.solid,
  } as React.CSSProperties;
}

export const ITEM_KINDS = PLAN_KINDS.filter((k) => k.key !== "newsletter").map((k) => k.key) as ItemKind[];

export function kindMeta(kind: PlanKind) {
  return PLAN_KINDS.find((k) => k.key === kind) ?? PLAN_KINDS[1]!;
}

export interface YearPlanItem {
  id: string;
  plan_date: string; // yyyy-MM-dd
  kind: ItemKind;
  title: string;
  special_day: string;
  prep_date: string | null;
  notes: string;
  created_by: string | null;
}

export const YEAR_PLAN_SELECT = "id, plan_date, kind, title, special_day, prep_date, notes, created_by";

/** Yıllık ekranda bir bülten haftası — Newsletter Plan'ın satırından okunur. */
export interface PlanNewsletter {
  id: string;
  send_date: string;
  status: string;
  theme: string;
  subject: string;
  notes: string;
  /** Hücrede yazan kısa ad: tema → konu satırı → ilk blok başlığı. */
  label: string;
}

/** Hücrede görünen tek kayıt — iki kaynağın ortak kalıbı. */
export interface PlanEntry {
  key: string;
  kind: PlanKind;
  date: string;
  label: string;
  item?: YearPlanItem;
  newsletter?: PlanNewsletter;
}

/**
 * Başlığı iki tona ayırır: "Nevruz: ilkbahar koleksiyonu" → "Nevruz" koyu,
 * "ilkbahar koleksiyonu" açık. Göz ay içinde koyu sözcükleri tarar. İki
 * noktadan sonra boşluk yoksa (saat: "10:30") bölünmez.
 */
export function splitTitle(title: string): { head: string; tail: string } {
  const i = title.indexOf(": ");
  return i > 0 ? { head: title.slice(0, i), tail: title.slice(i + 2).trim() } : { head: title, tail: "" };
}

export const YEAR_RE = /^\d{4}$/;

/** Varsayılan yıl: bugünün yılı; ARALIKTA gelecek yıl — plan bir sonraki
 *  yıl için yapılıyor, boş bir takvim açılmasın. `todayISO` İstanbul günüdür
 *  (lib/utils/today): Vercel UTC'de çalışır, yılbaşı gecesi yıl kayardı. */
export function defaultYear(todayISO: string): number {
  const year = Number(todayISO.slice(0, 4));
  return todayISO.slice(5, 7) === "12" ? year + 1 : year;
}

export function isoDate(year: number, month0: number, day: number): string {
  return `${year}-${String(month0 + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** Kayıt bu türün sütununa bırakılabilir mi? Bülten ayrı tablodur: başka türe
 *  dönüşmez, başka tür de bültene dönüşmez. */
export function canBecome(from: PlanKind, to: PlanKind): boolean {
  return (from === "newsletter") === (to === "newsletter");
}

/** Bülten için ÖNERİLEN gün: ayın ilk boş pazartesisi; hepsi doluysa ilk boş
 *  gün. Yalnız öneri — kullanıcı istediği günü seçer (20240381). */
export function suggestedNewsletterDate(year: number, month0: number, taken: ReadonlySet<string>): string {
  const days = Array.from({ length: daysInMonth(year, month0) }, (_, i) => isoDate(year, month0, i + 1));
  const free = days.filter((d) => !taken.has(d));
  return free.find(isMonday) ?? free[0] ?? days[0]!;
}

/**
 * Kayıt başka aya bırakılınca hangi güne oturur?
 *   · Aynı gün; ay kısaysa son günü (31 Ocak → 28 Şubat).
 *   · PAZARTESİ bülteni ritmini korur: o ayın boş pazartesilerinden eski
 *     gününe en yakın olanına gider.
 *   · Başka güne alınmış bülten gününü korur; o gün doluysa en yakın boş güne
 *     kayar — dolu günün üstüne yazılmaz.
 */
export function dateInMonth(entry: PlanEntry, month0: number, taken: ReadonlySet<string>): string {
  const year = Number(entry.date.slice(0, 4));
  const day = Number(entry.date.slice(8, 10));
  const last = daysInMonth(year, month0);
  const same = isoDate(year, month0, Math.min(day, last));
  if (entry.kind !== "newsletter") return same;
  const free = Array.from({ length: last }, (_, i) => isoDate(year, month0, i + 1))
    .filter((d) => d === entry.date || !taken.has(d))
    .sort((a, b) => Math.abs(Number(a.slice(8)) - day) - Math.abs(Number(b.slice(8)) - day));
  return (isMonday(entry.date) ? free.find(isMonday) : undefined) ?? free[0] ?? same;
}
