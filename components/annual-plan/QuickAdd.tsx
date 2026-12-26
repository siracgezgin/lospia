"use client";

import { useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { daysInMonth, isoDate, kindMeta, kindVars, PLAN_KINDS, suggestedNewsletterDate, type PlanKind } from "@/lib/year-plan/model";
import { IconTile } from "@/components/icons/IconTile";
import { DayField } from "./DayField";
import { KIND_ICONS } from "./kind-icons";

/**
 * KART EKLE — her listenin altında, hep görünür (Trello'daki gibi).
 *
 * Sıraç (26.12.2026): "Her birinin altına ekle butonu olsun, daha kullanışlı,
 * pratik… planlama sütun kısmı Trello mantığında." Basınca kart yerinde
 * açılır: gün, ad, Enter (ya da "Kart ekle"). Kayıttan sonra açık kalır,
 * sıradaki yazılır. Esc, × ya da boşken dışarı tıklamak kapatır.
 *
 * Gün 1–31 arası serbesttir, her listede aynı takvimden seçilir (DayField).
 * Bültende ayın ilk boş pazartesisi ÖNERİLİR ve bülteni olan gün kapalıdır:
 * bir güne tek bülten.
 */
export function QuickAdd({
  kind: fixedKind, year, month, monthName, today, newsletterDates, onAdd, onDetail,
}: {
  /** Tabloda hücrenin türü. Telefonda verilmez: tür karttan seçilir. */
  kind?: PlanKind;
  year: number;
  month: number;
  monthName: string;
  /** Bugün bu aydaysa ayın günü — önerilen gün. */
  today: number | null;
  /** Bülteni olan günler (yyyy-MM-dd). */
  newsletterDates: ReadonlySet<string>;
  onAdd: (_kind: PlanKind, _date: string, _title: string) => Promise<string | null>;
  onDetail: (_kind: PlanKind, _date: string, _title: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<PlanKind>("sosyal_medya");
  const [day, setDay] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  const kind = fixedKind ?? picked;
  const meta = kindMeta(kind);
  const isNewsletter = kind === "newsletter";
  const last = daysInMonth(year, month);
  const date = /^\d{1,2}$/.test(day) && +day >= 1 && +day <= last ? isoDate(year, month, +day) : "";
  const taken = new Set(isNewsletter
    ? Array.from({ length: last }, (_, i) => i + 1).filter((d) => newsletterDates.has(isoDate(year, month, d)))
    : []);

  /** Açılışta (ve tür değişince) alanda duran gün. */
  const firstDay = (k: PlanKind, dates = newsletterDates) =>
    String(k === "newsletter" ? Number(suggestedNewsletterDate(year, month, dates).slice(8)) : today ?? 1);

  function start() {
    setDay(firstDay(kind));
    setTitle("");
    setError(null);
    setOpen(true);
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const name = title.trim();
    if (!name) { titleRef.current?.focus(); return; }
    if (!date) return setError(`Gün 1–${last}`);
    if (taken.has(+day)) return setError(`${+day} ${monthName} gününün bülteni zaten var.`);
    setError(null);
    setTitle("");
    titleRef.current?.focus();
    /* Bir güne tek bülten: sıradaki için yeni gün önerilir. */
    if (isNewsletter) setDay(firstDay(kind, new Set([...newsletterDates, date])));
    const err = await onAdd(kind, date, name);
    /* Kaydolmadıysa yazılanı geri ver — kullanıcı baştan yazmasın. */
    if (err) { setError(err); setTitle((t) => t || name); setDay(day); }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={start}
        aria-label={fixedKind ? `${monthName}, ${meta.label}: kart ekle` : `${monthName} ayına kart ekle`}
        className={cn(
          "flex h-[30px] w-full items-center gap-2.5 rounded-[9px] pl-1 text-left text-[13.5px] font-medium transition-colors duration-150 pointer-coarse:h-11",
          fixedKind ? "text-[var(--k-ink)] hover:bg-[var(--k-over)]" : "text-muted hover:bg-surface-sunken hover:text-ink",
        )}
      >
        <span className="grid w-7 shrink-0 place-items-center"><Plus size={16} strokeWidth={2.5} aria-hidden /></span>
        Kart ekle
      </button>
    );
  }

  return (
    <form
      ref={box}
      onSubmit={submit}
      style={kindVars(kind)}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}
      onBlur={(e) => {
        // Boşken başka yere tıklamak kapatır; yazılmış ad kaybolmaz.
        if (!box.current?.contains(e.relatedTarget as Node) && !title.trim()) setOpen(false);
      }}
      className="flex flex-col gap-1.5"
    >
      <div className="rounded-[9px] bg-surface p-1 shadow-[0_0_0_2px_var(--k-solid)]">
        {!fixedKind && (
          <div role="radiogroup" aria-label="Tür" className="mb-1 grid grid-cols-4 gap-1">
            {PLAN_KINDS.map((k) => {
              const on = k.key === kind;
              return (
                <button
                  key={k.key} type="button" role="radio" aria-checked={on} aria-label={k.label}
                  onClick={() => { setPicked(k.key); setError(null); if (k.key === "newsletter") setDay(firstDay(k.key)); }}
                  style={kindVars(k.key)}
                  className={cn("grid h-11 place-items-center rounded-[7px] transition-[background-color,opacity]", on ? "bg-[var(--k-tile)]" : "opacity-55")}
                >
                  <IconTile icon={KIND_ICONS[k.key]} hex={k.hex} size="sm" />
                </button>
              );
            })}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <DayField
            year={year} month={month} value={day} taken={taken} today={today} style={kindVars(kind)}
            onChange={(v) => { setDay(v); setError(null); }}
            onDone={() => titleRef.current?.focus()}
          />
          <input
            ref={titleRef}
            aria-label="Ad"
            placeholder={isNewsletter ? "Bültenin teması" : "Kartın adı"}
            maxLength={200}
            value={title}
            onChange={(e) => { setTitle(e.target.value); setError(null); }}
            className="h-[26px] min-w-0 flex-1 bg-transparent px-1 text-[13.5px] text-ink outline-none placeholder:text-subtle focus-visible:outline-none! pointer-coarse:h-10 max-md:pointer-coarse:text-[16px]"
          />
        </div>
      </div>
      {error && <p role="alert" className="px-1 text-[13px] font-medium text-danger">{error}</p>}
      <div className="flex items-center gap-1">
        <button
          type="submit"
          className="h-8 shrink-0 whitespace-nowrap rounded-[8px] bg-[var(--k-solid)] px-2.5 text-[13px] font-medium text-white transition-[filter] duration-150 hover:brightness-90 pointer-coarse:h-11"
        >
          Kart ekle
        </button>
        <button
          type="button" onClick={() => setOpen(false)} aria-label="Vazgeç" title="Vazgeç (Esc)"
          className="grid size-8 place-items-center rounded-[8px] text-[var(--k-ink)] transition-colors duration-150 hover:bg-[var(--k-over)] pointer-coarse:size-11"
        >
          <X size={17} aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => { setOpen(false); onDetail(kind, date || isoDate(year, month, 1), title); }}
          className="ml-auto h-8 min-w-0 rounded-[8px] px-1.5 text-[13px] font-medium text-[var(--k-ink)] transition-colors duration-150 hover:bg-[var(--k-over)] pointer-coarse:h-11"
        >
          Ayrıntı
        </button>
      </div>
    </form>
  );
}
