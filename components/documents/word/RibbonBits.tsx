"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useAnchoredMenu } from "@/lib/utils/use-anchored-menu";
import { MARK_COLORS, STANDARD_COLORS, THEME_COLORS, trNum } from "./dom";

/** Açılır katmanların takıldığı yer: ofis iskeletinin İÇİ — program rengini
 *  (`--office`) oradan miras alır, şeridin yatay kaydırması onu kırpmaz. */
export const LAYER_ID = "word-layer";

/**
 * Şerit düğmesinin altında açılan katman. Yazıdaki seçimi ÇALMAZ: katmanın
 * içine basmak odağı değiştirmez (yazı kutuları hariç).
 */
export function RibbonMenu({ width, button, children }: {
  width: number;
  button: (_p: { ref: React.Ref<HTMLButtonElement>; onClick: () => void; "aria-haspopup": "dialog"; "aria-expanded": boolean }) => React.ReactNode;
  children: (_close: () => void) => React.ReactNode;
}) {
  const [pos, setPos] = useState<{ left: number; top: number; max: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setPos(null), []);
  const place = useCallback(() => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const top = r.bottom + 5;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top, max: window.innerHeight - top - 12 });
  }, [width]);
  useAnchoredMenu({ open: !!pos, onClose: close, triggerRef: trigger, menuRef: menu, reposition: place });

  return (
    <>
      {button({ ref: trigger, onClick: () => (pos ? close() : place()), "aria-haspopup": "dialog", "aria-expanded": !!pos })}
      {pos && createPortal(
        <div
          ref={menu}
          role="dialog"
          onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("input")) e.preventDefault(); }}
          className="anim-fade no-print fixed z-[60] overflow-y-auto rounded-[8px] border border-hairline bg-surface p-1.5 text-[13px] text-ink shadow-pop"
          style={{ left: pos.left, top: pos.top, width: Math.min(width, window.innerWidth - 16), maxHeight: pos.max }}
        >
          {children(close)}
        </div>,
        document.getElementById(LAYER_ID) ?? document.body,
      )}
    </>
  );
}

/** Katmanın içindeki satır. */
export function MenuRow({ active, note, className, children, ...rest }: React.ComponentProps<"button"> & { active?: boolean; note?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...rest}
      className={cn(
        "flex min-h-8 w-full items-center gap-2.5 rounded-[5px] px-2 py-1 text-left transition-colors duration-100 hover:bg-[#e9edef] pointer-coarse:min-h-11",
        active && "bg-[var(--office-soft)] hover:bg-[var(--office-soft)]",
        className,
      )}
    >
      {children}
      {note && <span className="ml-auto shrink-0 text-[12px] tabular-nums text-subtle">{note}</span>}
    </button>
  );
}

const swatch = "block aspect-square w-full rounded-[3px] ring-1 ring-inset ring-black/15 transition-transform duration-100 hover:scale-110 hover:ring-2 hover:ring-[var(--office)] focus-visible:ring-2 focus-visible:ring-[var(--office)]";

/** Serbest renk — seçici KAPANINCA uygulanır; sürüklerken her ara renk ayrı bir
 *  geri alma adımı olurdu. */
function OwnColor({ onPick }: { onPick: (_hex: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const done = () => onPick(el.value);
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, [onPick]);
  return (
    <label className="mt-1 flex min-h-8 cursor-pointer items-center gap-2.5 rounded-[5px] px-2 transition-colors duration-100 hover:bg-[#e9edef] pointer-coarse:min-h-11">
      <input ref={ref} type="color" defaultValue="#2f5496" className="size-5 cursor-pointer border-0 bg-transparent p-0" />
      Diğer renkler…
    </label>
  );
}

/** Word'ün renk paleti: tema renkleri ve tonları, standart renkler. */
export function ColorPalette({ none, value, onPick }: {
  /** "Otomatik" / "Renk yok" satırı. */
  none: string;
  value: string;
  onPick: (_hex: string | null) => void;
}) {
  const cell = (hex: string) => (
    <button key={hex} type="button" title={hex} aria-label={hex} onClick={() => onPick(hex)} className={cn(swatch, value === hex && "ring-2 ring-[var(--office)]")} style={{ backgroundColor: hex }} />
  );
  return (
    <div>
      <MenuRow onClick={() => onPick(null)} active={!value}>
        <span className="size-5 rounded-[3px] bg-black" /> {none}
      </MenuRow>
      <p className="px-2 pb-1 pt-2 text-[12px] font-semibold text-muted">Tema renkleri</p>
      <div className="grid grid-cols-10 gap-x-1 px-2">
        {THEME_COLORS[0].map((_, c) => (
          <div key={c} className="flex flex-col gap-[3px]">
            {THEME_COLORS.map((row, r) => <span key={r} className={r === 0 ? "mb-1 block leading-none" : "block leading-none"}>{cell(row[c])}</span>)}
          </div>
        ))}
      </div>
      <p className="px-2 pb-1 pt-2.5 text-[12px] font-semibold text-muted">Standart renkler</p>
      <div className="grid grid-cols-10 gap-1 px-2 leading-none">{STANDARD_COLORS.map(cell)}</div>
      <OwnColor onPick={onPick} />
    </div>
  );
}

/** Metin vurgulama — Word'ün on beş rengi. */
export function MarkPalette({ value, onPick }: { value: string; onPick: (_hex: string | null) => void }) {
  return (
    <div>
      <div className="grid grid-cols-5 gap-1.5 p-1.5 leading-none">
        {MARK_COLORS.map((m) => (
          <button key={m.hex} type="button" title={m.label} aria-label={m.label} onClick={() => onPick(m.hex)}
            className={cn("size-7 rounded-[4px] ring-1 ring-inset ring-black/15 transition-transform duration-100 hover:scale-105 hover:ring-2 hover:ring-[var(--office)] pointer-coarse:size-9", value === m.hex && "ring-2 ring-[var(--office)]")}
            style={{ backgroundColor: m.hex }} />
        ))}
      </div>
      <MenuRow onClick={() => onPick(null)}>Renk yok</MenuRow>
    </div>
  );
}

const GRID_ROWS = 8, GRID_COLS = 10;

/** Tablo ekle: fareyle satır × sütun seçilir; klavyede oklar + Enter. */
export function TableGrid({ onPick }: { onPick: (_rows: number, _cols: number) => void }) {
  const [at, setAt] = useState({ r: 0, c: 0 });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  return (
    <div
      ref={box}
      tabIndex={0}
      role="application"
      aria-label={`Tablo boyutu: ${at.r + 1} satır, ${at.c + 1} sütun. Oklarla değiştirin, Enter ile ekleyin.`}
      className="outline-none!"
      onKeyDown={(e) => {
        const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
        if (d) { e.preventDefault(); setAt((a) => ({ r: Math.min(GRID_ROWS - 1, Math.max(0, a.r + d[0])), c: Math.min(GRID_COLS - 1, Math.max(0, a.c + d[1])) })); }
        if (e.key === "Enter") { e.preventDefault(); onPick(at.r + 1, at.c + 1); }
      }}
    >
      <p className="px-1 pb-1.5 text-[12.5px] font-medium tabular-nums text-ink">{at.c + 1} × {at.r + 1} tablo</p>
      <div className="grid grid-cols-10 gap-[3px] px-1 pb-1">
        {Array.from({ length: GRID_ROWS * GRID_COLS }, (_, i) => {
          const r = Math.floor(i / GRID_COLS), c = i % GRID_COLS;
          return (
            <button
              key={i} type="button" tabIndex={-1} aria-hidden
              onMouseEnter={() => setAt({ r, c })}
              onClick={() => onPick(r + 1, c + 1)}
              className={cn("aspect-square w-full rounded-[2px] border", r <= at.r && c <= at.c ? "border-[var(--office)] bg-[var(--office-soft)]" : "border-line bg-surface")}
            />
          );
        })}
      </div>
    </div>
  );
}

/** Ölçü kutusu — "Sol: 1,27 cm", "Sonra: 8 nk". Yazılır ya da oklarla değişir. */
export function Stepper({ label, value, unit, step, min = 0, max, onCommit }: {
  label: string; value: number; unit: string; step: number; min?: number; max: number;
  onCommit: (_v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const put = (n: number) => { setDraft(null); onCommit(Math.min(max, Math.max(min, Math.round(n * 100) / 100))); };
  const commit = () => {
    if (draft === null) return;
    const n = parseFloat(draft.replace(",", "."));
    if (Number.isFinite(n)) put(n); else setDraft(null);
  };
  return (
    <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
      <span className="w-[88px] shrink-0">{label}</span>
      <span className="flex h-[26px] items-stretch overflow-hidden rounded-[5px] border border-line bg-surface focus-within:border-[var(--office)] hover:border-line-strong pointer-coarse:h-10">
        <input
          inputMode="decimal"
          aria-label={`${label} (${unit})`}
          value={draft ?? `${trNum(value)} ${unit}`}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
            if (e.key === "Escape") { setDraft(null); e.currentTarget.blur(); }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); put(value + (e.key === "ArrowUp" ? step : -step)); }
          }}
          className="w-[62px] bg-transparent px-1.5 text-[13px] tabular-nums text-ink outline-none!"
        />
        <span className="flex w-4 flex-col border-l border-hairline">
          {([1, -1] as const).map((d) => (
            <button key={d} type="button" tabIndex={-1} aria-label={`${label} ${d > 0 ? "artır" : "azalt"}`}
              onMouseDown={(e) => e.preventDefault()} onClick={() => put(value + d * step)}
              className="grid flex-1 place-items-center text-subtle hover:bg-[#e9edef] hover:text-ink">
              {d > 0 ? <ChevronUp size={10} aria-hidden /> : <ChevronDown size={10} aria-hidden />}
            </button>
          ))}
        </span>
      </span>
    </label>
  );
}
