"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Palette as PaletteIcon } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { RibbonButton } from "@/components/office/Office";

/**
 * ŞERİT MENÜLERİ — düğmenin altında açılan listeler ve renk paleti.
 *
 * Panel gövdeye taşınır: şerit dar ekranda yana kaydığı için içinde açılan
 * liste kırpılıyordu. Gövdede olduğu için program renkleri (`--office`) burada
 * yeniden verilir.
 */
const OFFICE_VARS = { "--office": "#107c41", "--office-dark": "#0b5f31", "--office-soft": "#cdebd9", "--office-faint": "#e9f5ee" } as React.CSSProperties;

export function Pop({ x, y, label, onClose, className, children }: {
  x: number;
  y: number;
  label: string;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  /* Ekranın dışına taşan liste içeri çekilir; ölçü ancak çizilince belli olur. */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - w - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, window.innerHeight - h - 8))}px`;
  }, [x, y]);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) closeRef.current(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeRef.current(); } };
    const away = () => closeRef.current();
    /* Yakalama aşaması: ızgara olayı durdursa da liste kapanır. */
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", away);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", away);
    };
  }, []);
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      /* Odak ızgarada kalsın; yalnız yazı alanları odak alır. */
      onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("input,select,textarea")) e.preventDefault(); }}
      className={cn("anim-fade fixed z-[70] max-h-[min(80vh,560px)] min-w-[200px] overflow-y-auto rounded-[8px] border border-hairline bg-surface py-1 shadow-pop", className)}
      style={{ left: x, top: y, ...OFFICE_VARS }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Listeyi açıp kapatan düğme. `split` verilirse sol parça doğrudan iş yapar. */
export function MenuButton({ label, icon, size, showLabel, active, disabled, title, onMain, children, panel, className }: {
  label: string;
  icon?: React.ReactNode;
  size?: "sm" | "lg";
  showLabel?: boolean;
  active?: boolean;
  disabled?: boolean;
  title?: string;
  /** Verilirse düğme ikiye ayrılır: simge `onMain`, ok listeyi açar. */
  onMain?: () => void;
  children: (_close: () => void) => React.ReactNode;
  panel?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const toggle = () => {
    if (at) { setAt(null); return; }
    const b = ref.current?.getBoundingClientRect();
    if (b) setAt({ x: b.left, y: b.bottom + 4 });
  };
  return (
    <span ref={ref} className={cn("inline-flex shrink-0 items-stretch", className)}>
      {onMain ? (
        <>
          <RibbonButton icon={icon} label={label} title={title} size={size} showLabel={showLabel} active={active} disabled={disabled} onClick={onMain} className="rounded-r-none" />
          <button
            type="button"
            aria-label={`${label} seçenekleri`}
            aria-haspopup="menu"
            aria-expanded={!!at}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            /* Açıkken basınca: dışarı tıklama kapatır, düğme yeniden açmasın. */
            onPointerDown={(e) => { if (at) { e.stopPropagation(); } }}
            onClick={toggle}
            className={cn("grid w-4 place-items-center rounded-[5px] rounded-l-none text-subtle transition-colors duration-100 hover:bg-[#e9edef] hover:text-ink disabled:text-line-strong pointer-coarse:w-7", at && "bg-[#e9edef]")}
          >
            <ChevronDown size={11} aria-hidden />
          </button>
        </>
      ) : (
        <RibbonButton icon={icon} label={label} title={title} size={size} showLabel={showLabel} active={active || !!at} disabled={disabled} menu aria-haspopup="menu" aria-expanded={!!at} onClick={toggle} />
      )}
      {at && <Pop x={at.x} y={at.y} label={label} onClose={close} className={panel}>{children(close)}</Pop>}
    </span>
  );
}

export function MItem({ icon, children, hint, onClick, danger, disabled, checked }: {
  icon?: React.ReactNode;
  children: React.ReactNode;
  /** Sağda soluk — kısayol ya da örnek. */
  hint?: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 px-3 py-[7px] text-left text-[13.5px] leading-5 transition-colors duration-100 disabled:text-line-strong pointer-coarse:py-2.5",
        danger ? "text-danger enabled:hover:bg-danger-soft" : "text-ink enabled:hover:bg-[var(--office-faint)]",
      )}
    >
      <span className="grid size-4 shrink-0 place-items-center text-muted">
        {checked ? <Check size={15} strokeWidth={2.5} className="text-[var(--office)]" aria-hidden /> : icon}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
      {hint && <span className="shrink-0 pl-4 text-[12px] text-subtle">{hint}</span>}
    </button>
  );
}
export const MSep = () => <span className="my-1 block h-px bg-hairline" />;
export const MTitle = ({ children }: { children: React.ReactNode }) => (
  <p className="px-3 pb-1 pt-2 text-[12px] font-semibold text-subtle">{children}</p>
);

/* ── RENK PALETİ — Excel'in "Office" teması, aynı sırayla ─────────────────── */
const THEME = [
  ["ffffff", "000000", "e7e6e6", "44546a", "4472c4", "ed7d31", "a5a5a5", "ffc000", "5b9bd5", "70ad47"],
  ["f2f2f2", "7f7f7f", "d0cece", "d6dce4", "d9e1f2", "fce4d6", "ededed", "fff2cc", "ddebf7", "e2efda"],
  ["d9d9d9", "595959", "aeaaaa", "acb9ca", "b4c6e7", "f8cbad", "dbdbdb", "ffe699", "bdd7ee", "c6e0b4"],
  ["bfbfbf", "404040", "757171", "8497b0", "8ea9db", "f4b084", "c9c9c9", "ffd966", "9bc2e6", "a9d08e"],
  ["a6a6a6", "262626", "3a3838", "333f4f", "305496", "c65911", "7b7b7b", "bf8f00", "2f75b5", "548235"],
  ["808080", "0d0d0d", "161616", "222b35", "203764", "833c0c", "525252", "806000", "1f4e78", "375623"],
];
const STANDARD = ["c00000", "ff0000", "ffc000", "ffff00", "92d050", "00b050", "00b0f0", "0070c0", "002060", "7030a0"];

export function ColorMenu({ value, none, onPick }: {
  value?: string;
  /** Boş seçeneğin adı: "Dolgu yok", "Otomatik". */
  none: string;
  onPick: (_hex: string) => void;
}) {
  const swatch = (hex: string) => (
    <button
      key={hex}
      type="button"
      onClick={() => onPick(`#${hex}`)}
      title={`#${hex}`}
      aria-label={`Renk #${hex}`}
      className={cn(
        "size-[18px] rounded-[2px] ring-1 ring-black/15 transition-[box-shadow] duration-100 hover:ring-2 hover:ring-[var(--office)] pointer-coarse:size-7",
        value?.toLowerCase() === `#${hex}` && "ring-2 ring-[var(--office)]",
      )}
      style={{ background: `#${hex}` }}
    />
  );
  return (
    <div className="px-2.5 pb-2 pt-1">
      <button
        type="button"
        onClick={() => onPick("")}
        className="mb-1 flex w-full items-center gap-2 rounded-[5px] px-1 py-1.5 text-[13px] text-ink transition-colors duration-100 hover:bg-[var(--office-faint)]"
      >
        <span className="size-[18px] rounded-[2px] ring-1 ring-line [background:linear-gradient(to_top_right,transparent_46%,#d23b3b_47%,#d23b3b_53%,transparent_54%)]" />
        {none}
      </button>
      <p className="pb-1 pt-1 text-[12px] font-semibold text-subtle">Tema renkleri</p>
      <div className="grid w-max grid-cols-10 gap-x-[5px] gap-y-0.5">
        {THEME[0].map(swatch)}
        <span className="col-span-10 h-1" />
        {THEME.slice(1).flat().map(swatch)}
      </div>
      <p className="pb-1 pt-2.5 text-[12px] font-semibold text-subtle">Standart renkler</p>
      <div className="grid w-max grid-cols-10 gap-[5px]">{STANDARD.map(swatch)}</div>
      <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-[5px] px-1 py-1.5 text-[13px] text-ink transition-colors duration-100 hover:bg-[var(--office-faint)]">
        <PaletteIcon size={16} className="text-muted" aria-hidden />
        Diğer renkler
        <input
          type="color"
          defaultValue={/^#[0-9a-f]{6}$/i.test(value ?? "") ? value : "#107c41"}
          onChange={(e) => onPick(e.target.value)}
          className="sr-only"
        />
      </label>
    </div>
  );
}
