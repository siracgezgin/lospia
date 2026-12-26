"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { tr } from "date-fns/locale";
import { cn } from "@/lib/utils/cn";
import { useAnchoredMenu } from "@/lib/utils/use-anchored-menu";
import { daysInMonth } from "@/lib/year-plan/model";

const WEEK = ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pz"];
const WIDTH = 252;

/* Dokunmatikte klavye açılmasın — gün takvimden seçilir. */
const subscribeCoarse = (cb: () => void) => {
  const q = window.matchMedia("(pointer: coarse)");
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
};
const isCoarse = () => window.matchMedia("(pointer: coarse)").matches;

/**
 * GÜN ALANI — karttaki gün kutucuğunun aynısı; odaklanınca o ayın takvimi
 * açılır, 1'den 31'e her gün seçilir.
 *
 * Sıraç (26.12.2026): "Burada neden istediğim tarihi seçemiyorum… tüm tarih
 * olsun, 1–31 arası." Bültende yalnız boş pazartesileri sunan bir liste vardı.
 *
 * Fareyle güne basılır; klavyeyle "13" yazılır ya da oklarla gezilir. İki yol
 * da seçince ada geçer (`onDone`).
 */
export function DayField({ year, month, value, onChange, onDone, taken, today, style }: {
  year: number;
  month: number;
  /** Ayın günü, yazıldığı gibi ("", "4", "13"). */
  value: string;
  onChange: (_v: string) => void;
  /** Gün seçildi — imleç ada geçsin. */
  onDone: () => void;
  /** Seçilemeyen günler (o gün zaten bir bülten var). */
  taken: ReadonlySet<number>;
  /** Bugün bu aydaysa ayın günü. */
  today: number | null;
  /** Türün renkleri (kindVars) — takvim gövdenin dışında çizilir, miras almaz. */
  style: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const coarse = useSyncExternalStore(subscribeCoarse, isCoarse, () => false);

  const last = daysInMonth(year, month);
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  const selected = /^\d{1,2}$/.test(value) ? +value : 0;

  const place = useCallback(() => {
    const r = input.current?.getBoundingClientRect();
    const h = panel.current?.offsetHeight ?? 264;
    if (!r) return;
    const below = r.bottom + 8 + h <= window.innerHeight - 8;
    setPos({
      left: Math.max(8, Math.min(r.left - 4, window.innerWidth - WIDTH - 8)),
      top: below ? r.bottom + 8 : Math.max(8, r.top - h - 8),
    });
  }, []);
  const close = useCallback(() => setOpen(false), []);
  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useAnchoredMenu({ open, onClose: close, triggerRef: input, menuRef: panel, reposition: place });

  function pick(day: number) {
    if (taken.has(day)) return;
    onChange(String(day));
    setOpen(false);
    onDone();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    /* Esc önce takvimi kapatır, kart kutusu açık kalır. */
    if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    let d = (selected || 1) + step;
    while (taken.has(d)) d += Math.sign(step);
    if (d >= 1 && d <= last) { onChange(String(d)); setOpen(true); }
  }

  return (
    <>
      <input
        ref={input}
        role="combobox"
        aria-label="Gün"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        inputMode={coarse ? "none" : "numeric"}
        maxLength={2}
        autoFocus
        autoComplete="off"
        value={value}
        onFocus={(e) => { e.currentTarget.select(); setOpen(true); }}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={onKeyDown}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, "");
          onChange(v);
          // İki hane ya da ikinci hanesi olamayacak rakam (4–9) → ada geç.
          if (v.length === 2 || +v > 3) onDone();
        }}
        /* `!` şart: globals.css'teki odak halkası katmansızdır, yardımcı
           sınıfı eziyor. Telefonda 16px: iOS daha küçük alana odaklanınca
           sayfayı yakınlaştırıyor. */
        className="h-[26px] w-8 shrink-0 cursor-pointer rounded-[7px] border-0 bg-[var(--k-tile)] text-center text-[13.5px] font-bold tabular-nums text-[var(--k-ink)] outline-none focus-visible:outline-none! pointer-coarse:h-10 pointer-coarse:w-10 max-md:pointer-coarse:text-[16px]"
      />
      {open && createPortal(
        <div
          ref={panel}
          id={panelId}
          role="dialog"
          aria-label={`${format(new Date(year, month, 1), "LLLL yyyy", { locale: tr })}, gün seçin`}
          /* Basınca odak gün alanında kalsın: odak kaçarsa boş kart kutusu
             kapanıyor ve seçilen gün kaybolurdu. */
          onMouseDown={(e) => e.preventDefault()}
          style={{ ...style, position: "fixed", width: WIDTH, left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}
          className="anim-fade z-[60] rounded-card border border-hairline bg-surface p-2.5 shadow-pop"
        >
          <p className="px-1 pb-1.5 text-[13.5px] font-semibold capitalize text-ink">
            {format(new Date(year, month, 1), "LLLL yyyy", { locale: tr })}
          </p>
          <div className="grid grid-cols-7">
            {WEEK.map((d, i) => (
              <span key={d} aria-hidden className={cn("grid h-6 place-items-center text-[12px] font-medium", i > 4 ? "text-subtle/70" : "text-subtle")}>{d}</span>
            ))}
            {Array.from({ length: last }, (_, i) => {
              const day = i + 1;
              const off = taken.has(day);
              return (
                <button
                  key={day}
                  type="button"
                  tabIndex={-1}
                  disabled={off}
                  aria-pressed={day === selected}
                  aria-label={format(new Date(year, month, day), "d MMMM EEEE", { locale: tr }) + (off ? ", dolu" : "")}
                  title={off ? "Bu günün bülteni var" : undefined}
                  onClick={() => pick(day)}
                  style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
                  className={cn(
                    "grid h-[33px] place-items-center rounded-[8px] text-[13.5px] tabular-nums transition-colors duration-100 pointer-coarse:h-9",
                    day === selected
                      ? "bg-[var(--k-solid)] font-semibold text-white"
                      : off
                        ? "text-line-strong line-through"
                        : "font-medium text-ink hover:bg-[var(--k-tile)] hover:text-[var(--k-ink)]",
                    day === today && day !== selected && "shadow-[inset_0_0_0_1.5px_var(--k-solid)]",
                  )}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
