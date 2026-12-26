"use client";

import { useDraggable } from "@dnd-kit/core";
import { format, parseISO } from "date-fns";
import { tr } from "date-fns/locale";
import { cn } from "@/lib/utils/cn";
import { IconTile } from "@/components/icons/IconTile";
import { kindMeta, kindVars, splitTitle, type PlanEntry } from "@/lib/year-plan/model";
import { KIND_ICONS } from "./kind-icons";

/**
 * PLAN KARTI — Trello kartı gibi: tıklayınca ayrıntı açılır, tutup
 * sürükleyince taşınır.
 *
 * Gün, kendi renginde bir kutucuktadır ve hepsi aynı genişliktedir: ay içinde
 * göz günleri tek bir dikey çizgide tarar. Ad ikinci sütunda durur; ikinci
 * satıra inen ad kutunun altına kaymaz.
 *
 * `agenda` (telefon): kartlar türe göre değil güne göre dizilir; türü gün
 * kutusunun rengi ve sağdaki simge söyler.
 *
 * dnd-kit'in `attributes`'ı YAYILMAZ: öğe zaten bir <button>, üstüne ikinci
 * rol/açıklama yazmak onu eziyor (sunucu–istemci uyuşmazlığı da oradan
 * geliyordu). Klavyeyle taşımanın yolu penceredeki tarih alanıdır.
 */
export function PlanChip({ entry, onOpen, draggable = false, agenda = false, landed = false }: {
  entry: PlanEntry;
  onOpen: () => void;
  draggable?: boolean;
  agenda?: boolean;
  /** Az önce buraya bırakıldı — kısa süre vurgulanır. */
  landed?: boolean;
}) {
  const { listeners, setNodeRef, isDragging } = useDraggable({
    id: `${agenda ? "a" : "t"}:${entry.key}`, data: { entry }, disabled: !draggable,
  });
  const meta = kindMeta(entry.kind);
  const label = entry.label || meta.label;

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onOpen}
      {...(draggable ? listeners : {})}
      aria-label={`${format(parseISO(entry.date), "d MMMM", { locale: tr })}, ${meta.label}: ${label}`}
      style={kindVars(entry.kind)}
      className={cn(
        CARD, agenda && "py-2 pr-2 text-[14px]",
        "transition-[box-shadow,opacity] duration-150 hover:shadow-[0_0_0_2px_var(--k-solid)] pointer-coarse:py-2",
        draggable && "cursor-grab touch-manipulation select-none active:cursor-grabbing [-webkit-touch-callout:none]",
        /* Kalkan kartın yeri solgun kalır: nereden aldığını görürsün. */
        isDragging && "opacity-40 shadow-none hover:shadow-none",
        landed && "shadow-[0_0_0_2px_var(--k-solid)]",
      )}
    >
      <ChipBody entry={entry} agenda={agenda} />
    </button>
  );
}

/** Sürüklenirken imlecin altında giden kart — hafifçe eğilir (Trello) ve
 *  bırakılacağı GÜNÜ gösterir. */
export function PlanChipGhost({ entry, date }: { entry: PlanEntry; date: string }) {
  return (
    <div
      style={kindVars(entry.kind)}
      className={cn(CARD, "w-max max-w-[340px] rotate-[2.5deg] cursor-grabbing pr-4 shadow-drawer")}
    >
      <ChipBody entry={{ ...entry, date }} month />
    </div>
  );
}

/** Kartın düşeceği yer: listede bir kartlık boşluk açılır, içinde yalnız gün. */
export function PlanGap({ entry }: { entry: PlanEntry }) {
  return (
    <div aria-hidden style={kindVars(entry.kind)} className="flex h-[34px] items-center rounded-[9px] bg-[var(--k-tile)] pl-1 pointer-coarse:h-[42px]">
      <DayTile date={entry.date} className="bg-white/70" />
    </div>
  );
}

const CARD =
  "grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-[9px] bg-surface py-1 pl-1 pr-3 text-left text-[13.5px] leading-[18px] text-ink shadow-[0_1px_1.5px_rgba(16,23,28,0.14),0_0_0_0.5px_rgba(16,23,28,0.06)]";

export function DayTile({ date, month = false, className }: { date: string; month?: boolean; className?: string }) {
  return (
    <span className={cn(
      "grid h-[26px] min-w-7 place-items-center self-start whitespace-nowrap rounded-[7px] bg-[var(--k-tile)] px-1 text-[13.5px] font-bold tabular-nums text-[var(--k-ink)]",
      month && "px-2", className,
    )}>
      {month ? format(parseISO(date), "d MMM", { locale: tr }) : Number(date.slice(8, 10))}
    </span>
  );
}

function ChipBody({ entry, agenda = false, month = false }: { entry: PlanEntry; agenda?: boolean; month?: boolean }) {
  const meta = kindMeta(entry.kind);
  const { head, tail } = splitTitle(entry.label || meta.label);
  return (
    <>
      <DayTile date={entry.date} month={month} />
      <span className="line-clamp-3 min-w-0 break-words py-1">
        <span className="font-medium">{head}</span>
        {tail && <span className="font-normal text-subtle"> {tail}</span>}
      </span>
      {agenda && <IconTile icon={KIND_ICONS[entry.kind]} hex={meta.hex} size="sm" />}
    </>
  );
}
