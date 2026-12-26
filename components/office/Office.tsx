"use client";

import Link from "next/link";
import { useId } from "react";
import { ArrowLeft, ChevronDown, Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { DocGlyph, TableGlyph, type AppIcon } from "@/components/icons/glyphs";

/**
 * OFİS İSKELETİ — Excel ve Word ekranlarının ortak kabuğu.
 *
 * Sıraç (26.12.2026): "Excel formatının birebir aynısı, ekranı tamamen büyük;
 * Word de Word'ün aynısı." Tablo ve yazı, sayfanın ortasında bir kartın
 * içindeydi: sol menü, üst çubuk, kırıntı yolu ve kendi düğmeleri ekranın üçte
 * birini alıyordu. Artık ikisi de açılınca ekranı kaplar ve herkesin bildiği
 * sıraya dizilir:
 *
 *   başlık çubuğu (Excel yeşili / Word mavisi) → sekmeler → şerit → içerik →
 *   durum çubuğu
 *
 * Renkler Office'in kendi renkleridir, panelin paletinden ALINMAZ: kullanıcı
 * hangi programda olduğunu renkten tanıyor.
 *
 * Katman z-45: uygulama başlığının (40) üstünde, pencerelerin (50+) altında.
 */

export type OfficeApp = "excel" | "word";

const APPS: Record<OfficeApp, { icon: AppIcon; vars: Record<string, string> }> = {
  excel: { icon: TableGlyph, vars: { "--office": "#107c41", "--office-dark": "#0b5f31", "--office-soft": "#cdebd9", "--office-faint": "#e9f5ee" } },
  word: { icon: DocGlyph, vars: { "--office": "#185abd", "--office-dark": "#12458f", "--office-soft": "#d3e2f8", "--office-faint": "#edf3fc" } },
};

export function OfficeFrame({ app, children }: { app: OfficeApp; children: React.ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-[45] flex h-dvh min-w-0 flex-col bg-[#f0f2f3] text-ink print:static print:block print:h-auto print:bg-white"
      style={APPS[app].vars as React.CSSProperties}
    >
      {children}
    </div>
  );
}

/** Başlık çubuğu: geri · program simgesi · ad · kayıt durumu … kişiler · eylemler. */
export function OfficeTitleBar({
  app, backHref, backLabel, name, status, people, actions,
}: {
  app: OfficeApp;
  backHref: string;
  /** Nereye döner — ekran okuyucu ve ipucu ("Siparişler klasörüne dön"). */
  backLabel: string;
  /** Ad: düzenlenebiliyorsa `OfficeName`, değilse düz metin. */
  name: React.ReactNode;
  status?: React.ReactNode;
  people?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const Icon = APPS[app].icon;
  return (
    <header className="no-print flex h-12 shrink-0 items-center gap-1 bg-[var(--office)] pl-1.5 pr-2 text-white sm:gap-2 sm:pl-2 sm:pr-3">
      <Link
        href={backHref}
        aria-label={backLabel}
        title={backLabel}
        className="grid size-9 shrink-0 place-items-center rounded-[6px] text-white transition-colors duration-150 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white pointer-coarse:size-11"
      >
        <ArrowLeft size={18} aria-hidden />
      </Link>
      <span className="hidden size-8 shrink-0 place-items-center rounded-[8px] bg-white text-[var(--office)] sm:grid">
        <Icon size={21} />
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {name}
        {status && <div className="shrink-0 text-[12.5px] text-white/85">{status}</div>}
      </div>
      {people}
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </header>
  );
}

/** Başlık çubuğundaki yerinde düzenlenen ad — kutusu üstüne gelince belirir. */
export function OfficeName({ className, ...rest }: React.ComponentProps<"input">) {
  return (
    <input
      {...rest}
      className={cn(
        "h-8 min-w-0 max-w-full flex-[0_1_auto] truncate rounded-[6px] border border-transparent bg-transparent px-2 text-[15px] font-medium text-white placeholder:text-white/60 [field-sizing:content]",
        "transition-colors duration-150 hover:border-white/40 focus:border-white focus:bg-white focus:text-ink focus-visible:outline-none! disabled:hover:border-transparent",
        "max-md:pointer-coarse:text-[16px]",
        className,
      )}
    />
  );
}

/** Başlık çubuğundaki düğme — koyu renk üstünde beyaz. */
export function OfficeBarButton({ className, ...rest }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[13px] font-medium text-white transition-colors duration-150 hover:bg-white/15 disabled:opacity-60 pointer-coarse:h-10",
        "focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-white",
        className,
      )}
    />
  );
}

/** Şerit sekmeleri. Etkin sekmenin altı program renginde çizilir. */
export function RibbonTabs<K extends string>({ tabs, active, onChange, aside }: {
  tabs: { key: K; label: string }[];
  active: K;
  onChange: (_key: K) => void;
  /** Sağ uç — "Yorumlar", "Paylaş" gibi tek tük eylem. */
  aside?: React.ReactNode;
}) {
  return (
    <div className="no-print flex h-9 shrink-0 items-stretch gap-0.5 overflow-x-auto bg-[#f0f2f3] px-1.5 no-scrollbar sm:px-2 pointer-coarse:h-11">
      <div role="tablist" aria-label="Şerit" className="flex items-stretch gap-0.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === active}
            onClick={() => onChange(t.key)}
            /* Izgaradaki / sayfadaki seçim kaybolmasın. */
            onMouseDown={(e) => e.preventDefault()}
            className={cn(
              "relative shrink-0 rounded-[6px] px-3 text-[13.5px] transition-colors duration-150 hover:bg-white/70",
              "after:absolute after:inset-x-2.5 after:bottom-0 after:h-[3px] after:rounded-full after:transition-colors after:duration-150",
              t.key === active ? "font-semibold text-ink after:bg-[var(--office)]" : "text-muted after:bg-transparent",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {aside && <div className="ml-auto flex items-center gap-1">{aside}</div>}
    </div>
  );
}

/** Şeridin kendisi: beyaz levha, gruplar yan yana. Dar ekranda yana kayar. */
export function Ribbon({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="no-print shrink-0 bg-[#f0f2f3] px-1.5 pb-1.5 sm:px-2">
      <div
        role="toolbar"
        aria-label="Araçlar"
        className={cn(
          "flex min-h-[86px] items-stretch overflow-x-auto rounded-[8px] bg-surface px-1 shadow-[0_0_0_1px_rgba(16,23,28,0.06),0_1px_3px_rgba(16,23,28,0.08)] no-scrollbar max-sm:min-h-[52px]",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Şerit grubu — altında adı, sağında ince ayraç. Telefonda ad yazılmaz. */
export function RibbonGroup({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 flex-col border-r border-hairline px-1.5 pt-1.5 last:border-r-0">
      <div className={cn("flex flex-1 items-center gap-0.5", className)}>{children}</div>
      <span aria-hidden className="select-none pb-1 pt-0.5 text-center text-[12px] leading-4 text-subtle max-sm:hidden">{label}</span>
    </div>
  );
}

/** Grubun içinde alt alta iki satır (Yazı Tipi grubu gibi). Telefonda tek sıra. */
export function RibbonRows({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col justify-center gap-0.5 max-sm:flex-row">{children}</div>;
}
export function RibbonRow({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-0.5">{children}</div>;
}

/**
 * Şerit düğmesi. `size="lg"`: simge üstte, ad altta (Yapıştır, Tablo Ekle).
 * `size="sm"`: 28 px kare; `label` verilirse adı yanında yazar.
 * Odağı ÇALMAZ: ızgaradaki hücre ya da yazıdaki imleç yerinde kalır.
 */
export function RibbonButton({
  icon, label, showLabel = false, size = "sm", active = false, menu = false, className, title, ...rest
}: Omit<React.ComponentProps<"button">, "children"> & {
  icon?: React.ReactNode;
  /** Her zaman verilir: ekran okuyucu ve ipucu. */
  label: string;
  showLabel?: boolean;
  size?: "sm" | "lg";
  active?: boolean;
  /** Altında liste açılıyorsa küçük ok. */
  menu?: boolean;
}) {
  const lg = size === "lg";
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      aria-pressed={active || undefined}
      onMouseDown={(e) => e.preventDefault()}
      {...rest}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[5px] text-ink transition-colors duration-100 hover:bg-[#e9edef] active:bg-[#dde3e6]",
        "disabled:cursor-not-allowed disabled:text-line-strong disabled:hover:bg-transparent",
        lg
          ? "h-[58px] min-w-[52px] flex-col gap-1 px-1.5 text-[12px] leading-[14px] max-sm:h-10 max-sm:min-w-10 max-sm:flex-row"
          : cn("h-7 gap-1.5 text-[12.5px] pointer-coarse:h-10", showLabel ? "px-2" : "min-w-7 px-1 pointer-coarse:min-w-10"),
        active && "bg-[var(--office-soft)] hover:bg-[var(--office-soft)]",
        className,
      )}
    >
      {icon}
      {(lg || showLabel) && (
        <span className={cn("inline-flex items-center gap-0.5 whitespace-nowrap", lg && "max-sm:hidden")}>
          {label}
          {menu && <ChevronDown size={11} aria-hidden className="text-subtle" />}
        </span>
      )}
      {!lg && !showLabel && menu && <ChevronDown size={11} aria-hidden className="-ml-1 text-subtle" />}
    </button>
  );
}

/** Şeritteki açılır liste — yazı tipi, punto, sayı biçimi. */
export function RibbonSelect({ className, ...rest }: React.ComponentProps<"select">) {
  return (
    <select
      {...rest}
      className={cn(
        "h-7 shrink-0 rounded-[5px] border border-line bg-surface pl-2 text-[13px] text-ink transition-colors duration-100 hover:border-line-strong focus:border-[var(--office)] focus-visible:outline-none! pointer-coarse:h-10",
        className,
      )}
    />
  );
}

/** Durum çubuğu — solda bilgi, sağda görünüm ve yakınlaştırma. */
export function OfficeStatusBar({ children, right }: { children?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <footer className="no-print flex h-7 shrink-0 items-center gap-4 border-t border-hairline bg-[#f0f2f3] px-3 text-[12px] tabular-nums text-muted pointer-coarse:h-9">
      <div className="flex min-w-0 flex-1 items-center gap-4 overflow-hidden whitespace-nowrap">{children}</div>
      {right && <div className="flex shrink-0 items-center gap-3">{right}</div>}
    </footer>
  );
}

/** Yakınlaştırma: − kaydırıcı + ve yüzde (yüzdeye basınca %100). */
export function OfficeZoom({ value, onChange, min = 50, max = 200 }: {
  /** Yüzde — 100 = gerçek boy. */
  value: number;
  onChange: (_v: number) => void;
  min?: number;
  max?: number;
}) {
  const id = useId();
  const step = (d: number) => onChange(Math.min(max, Math.max(min, Math.round((value + d) / 10) * 10)));
  const btn = "grid size-6 place-items-center rounded-[5px] text-muted transition-colors duration-100 hover:bg-[#dfe5e8] hover:text-ink pointer-coarse:size-9";
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Uzaklaştır" title="Uzaklaştır" onClick={() => step(-10)} className={btn}><Minus size={13} aria-hidden /></button>
      <label htmlFor={id} className="sr-only">Yakınlaştırma</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={5}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1 w-24 cursor-pointer accent-[var(--office)] pointer-coarse:h-9 max-sm:hidden"
      />
      <button type="button" aria-label="Yakınlaştır" title="Yakınlaştır" onClick={() => step(10)} className={btn}><Plus size={13} aria-hidden /></button>
      <button type="button" title="Gerçek boy" onClick={() => onChange(100)} className="w-11 rounded-[5px] py-0.5 text-right transition-colors duration-100 hover:text-ink pointer-coarse:h-9">%{value}</button>
    </div>
  );
}
