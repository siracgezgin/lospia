"use client";

import { useCallback, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
  DndContext, DragOverlay, MeasuringStrategy, MouseSensor, pointerWithin, TouchSensor, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent, type Modifier,
} from "@dnd-kit/core";
import { getEventCoordinates } from "@dnd-kit/utilities";
import { format, parseISO } from "date-fns";
import { tr } from "date-fns/locale";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/Button";
import {
  moveYearPlanItem, moveYearPlanNewsletter, saveYearPlanItem, saveYearPlanNewsletter,
} from "@/lib/actions/year-plan";
import {
  canBecome, dateInMonth, kindVars, PLAN_KINDS, type ItemKind, type PlanEntry, type PlanKind,
} from "@/lib/year-plan/model";
import { IconTile } from "@/components/icons/IconTile";
import { KIND_ICONS } from "./kind-icons";
import { PlanChip, PlanChipGhost, PlanGap } from "./PlanChip";
import { draftOf, newDraft, PlanEntryDialog, type PlanDraft } from "./PlanEntryDialog";
import { PlanUndoBar, type PlanNotice } from "./PlanUndoBar";
import { QuickAdd } from "./QuickAdd";

/**
 * YILLIK PLAN — Trello panosu, aylara bölünmüş: sütun = tür (liste), satır =
 * ay, kayıt = kart (gün + kısa ad).
 *
 * Sıraç (26.12.2026): "yılları sola alıp newsletter vs sütun yapsan daha iyi
 * olmaz mıydı · sürükle bırak ile değişmeli · her birinin altına ekle butonu
 * olsun · planlama sütun kısmı Trello mantığında · renkler ayırt edilebilir,
 * premium simge olsun ki anlaşılsın." Dört liste kendi renginde ve kanvasın
 * üstünde yan yana durur; başlıklar kaydırırken üstte yapışık kalır.
 *
 * SÜRÜKLE-BIRAK: kart başka aya bırakılınca gününü korur (pazartesi
 * bülteni o ayın boş pazartesisine oturur), başka listeye bırakılınca türü değişir. Listede
 * kartın düşeceği yerde BOŞLUK açılır, imlecin altındaki kart yeni gününü
 * gösterir. Değişiklik ekranda hemen olur, kaydedilemezse eski yerine döner;
 * "Geri al" şeridi her taşımada çıkar.
 *
 * Düzeni PENCERE değil, içerik alanının genişliği seçer (container query):
 * sol menü açılıp kapanınca da doğru düzen gelir. 720 px'in altında aynı
 * kartlar ay ay, gün sırasıyla listelenir.
 */

const MONTHS = Array.from({ length: 12 }, (_, m) => m);
/* Bülten adları en uzunları — o sütun biraz geniş. */
const ROW = "grid grid-cols-[76px_minmax(0,1.2fr)_repeat(3,minmax(0,1fr))] gap-x-2 xl:grid-cols-[96px_minmax(0,1.2fr)_repeat(3,minmax(0,1fr))] xl:gap-x-2.5";

type Drop = { kind: PlanKind | null; month: number };
type Change =
  | { type: "move"; key: string; date: string; kind: PlanKind }
  | { type: "add"; entry: PlanEntry };

/** Hayalet kart içeriği kadar dardır; asıl kart ise sütun boyunca uzanır. Sağ
 *  ucundan tutulan kartın hayaleti imleçten 300 px solda kalıyordu — kart her
 *  zaman imlecin altına gelsin. */
const underCursor: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  const at = activatorEvent && getEventCoordinates(activatorEvent);
  if (!at || !draggingNodeRect) return transform;
  return { ...transform, x: transform.x + at.x - draggingNodeRect.left - 28, y: transform.y + at.y - draggingNodeRect.top - 14 };
};

function monthName(m: number) {
  return format(new Date(2027, m, 1), "LLLL", { locale: tr });
}
const monthOf = (iso: string) => Number(iso.slice(5, 7)) - 1;

function applyChange(list: PlanEntry[], c: Change): PlanEntry[] {
  if (c.type === "add") return [...list, c.entry];
  return list.map((e) => e.key !== c.key ? e : {
    ...e, date: c.date, kind: c.kind,
    item: e.item && { ...e.item, plan_date: c.date, kind: c.kind as ItemKind },
    newsletter: e.newsletter && { ...e.newsletter, send_date: c.date },
  });
}

export function AnnualPlanView({
  year, entries: saved, canEdit, isAdmin, userId, today,
}: {
  year: number;
  entries: PlanEntry[];
  canEdit: boolean;
  isAdmin: boolean;
  userId: string;
  /** İstanbul günü (yyyy-MM-dd). */
  today: string;
}) {
  const [entries, change] = useOptimistic(saved, applyChange);
  const [, startTransition] = useTransition();
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dragging, setDragging] = useState<PlanEntry | null>(null);
  const [over, setOver] = useState<Drop | null>(null);
  const [landed, setLanded] = useState<string | null>(null);
  const [notice, setNotice] = useState<PlanNotice | null>(null);
  const counter = useRef(0);
  /** Sunucudan kimliği gelmeden tıklanan yeni kart; kayıt dönünce açılır. */
  const wanted = useRef<string | null>(null);
  const closeNotice = useCallback(() => setNotice(null), []);

  const currentMonth = Number(today.slice(0, 4)) === year ? monthOf(today) : null;

  /* "tür:ay" ve "ay" → kayıtlar, gün sırasıyla. */
  const { cells, months, newsletterDates } = useMemo(() => {
    const cells = new Map<string, PlanEntry[]>();
    const months = new Map<number, PlanEntry[]>();
    const newsletterDates = new Set<string>();
    for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
      const m = monthOf(e.date);
      const key = `${e.kind}:${m}`;
      cells.set(key, [...(cells.get(key) ?? []), e]);
      months.set(m, [...(months.get(m) ?? []), e]);
      if (e.kind === "newsletter") newsletterDates.add(e.date);
    }
    return { cells, months, newsletterDates };
  }, [entries]);

  const sensors = useSensors(
    // 5px eşiği: karta TIKLAMAK ayrıntıyı açar, sürükleme ayrı.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Parmakta basılı tutunca — yoksa sayfa kaydırılamazdı.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  function openEntry(e: PlanEntry) {
    if (!e.item && !e.newsletter) { wanted.current = e.key; return; }
    setDraft(draftOf(e));
    setDialogOpen(true);
  }
  function openNew(kind: PlanKind, month: number, preset: Partial<PlanDraft> = {}) {
    setDraft({ ...newDraft(kind, year, month), ...preset });
    setDialogOpen(true);
  }

  function say(n: Omit<PlanNotice, "id">) {
    setNotice({ id: ++counter.current, ...n });
  }

  /** Kart ekranda hemen yer değiştirir; kaydolmazsa eski yerine döner. */
  function move(entry: PlanEntry, to: { date: string; kind: PlanKind }, undoable = true) {
    const back = { date: entry.date, kind: entry.kind };
    setNotice(null);
    setLanded(entry.key);
    window.setTimeout(() => setLanded((k) => (k === entry.key ? null : k)), 1400);
    startTransition(async () => {
      change({ type: "move", key: entry.key, ...to });
      const res = entry.newsletter
        ? await moveYearPlanNewsletter(entry.date, to.date)
        : await moveYearPlanItem(entry.item!.id, { plan_date: to.date, kind: to.kind as ItemKind });
      if ("error" in res) return say({ name: entry.label, text: res.error, tone: "danger" });
      if (!undoable) return;
      const moved = applyChange([entry], { type: "move", key: entry.key, ...to })[0]!;
      const where = [
        to.date !== back.date && format(parseISO(to.date), "d MMMM", { locale: tr }),
        to.kind !== back.kind && PLAN_KINDS.find((k) => k.key === to.kind)?.label,
      ].filter(Boolean).join(" · ");
      say({ name: entry.label, text: `→ ${where}`, undo: () => move(moved, back, false) });
    });
  }

  function add(kind: PlanKind, date: string, title: string): Promise<string | null> {
    return new Promise((resolve) => {
      startTransition(async () => {
        const key = `yeni-${++counter.current}`;
        change({ type: "add", entry: { key, kind, date, label: title } });
        const res = kind === "newsletter"
          ? await saveYearPlanNewsletter(date, title, { createOnly: true })
          : await saveYearPlanItem(null, { plan_date: date, kind, title, special_day: "", prep_date: null, notes: "" });
        const open = wanted.current === key;
        if (open) wanted.current = null;
        if ("error" in res) return resolve(res.error);
        if (open) {
          const { id } = res;
          openEntry(kind === "newsletter"
            ? { key: id, kind, date, label: title, newsletter: { id, send_date: date, status: "taslak", theme: title, subject: "", notes: "", label: title } }
            : { key: id, kind, date, label: title, item: { id, kind, plan_date: date, title, special_day: "", prep_date: null, notes: "", created_by: userId } });
        }
        resolve(null);
      });
    });
  }

  /** Sürüklenen kart buraya bırakılırsa hangi güne ve türe oturur? */
  function landing(entry: PlanEntry, to: Drop): { date: string; kind: PlanKind } | null {
    const kind = to.kind ?? entry.kind;
    if (!canBecome(entry.kind, kind)) return null;
    return { kind, date: to.month === monthOf(entry.date) ? entry.date : dateInMonth(entry, to.month, newsletterDates) };
  }

  function endDrag(e: DragEndEvent) {
    const entry = dragging;
    const to = (e.over?.data.current as Drop | undefined) ?? null;
    setDragging(null);
    setOver(null);
    if (!entry || !to) return;
    const next = landing(entry, to);
    if (!next || (next.date === entry.date && next.kind === entry.kind)) return;
    move(entry, next);
  }

  const ghost = dragging && over ? landing(dragging, over) : null;
  /** Listede açılan boşluk: kart, düşeceği günün sırasında ve düşeceği türde. */
  const gap = dragging && ghost && (ghost.date !== dragging.date || ghost.kind !== dragging.kind)
    ? { ...dragging, key: "bosluk", date: ghost.date, kind: ghost.kind }
    : null;
  const quick = {
    year, newsletterDates, onAdd: add,
    onDetail: (kind: PlanKind, date: string, title: string) => openNew(kind, monthOf(date), { date, title }),
  };
  const todayIn = (m: number) => (m === currentMonth ? Number(today.slice(8, 10)) : null);
  /* Yeni eklenen kayıt sunucudan kimliğini alana dek taşınamaz. */
  const chip = (e: PlanEntry, agenda = false) => (
    <PlanChip
      key={e.key} entry={e} agenda={agenda} landed={landed === e.key}
      draggable={canEdit && !!(e.item || e.newsletter)}
      onOpen={() => openEntry(e)}
    />
  );
  function cards(list: PlanEntry[] = [], here: boolean, agenda = false) {
    const nodes = list.map((e) => chip(e, agenda));
    if (gap && here) {
      const at = list.findIndex((e) => e.date > gap.date);
      nodes.splice(at < 0 ? nodes.length : at, 0, <PlanGap key="bosluk" entry={gap} />);
    }
    return nodes;
  }

  return (
    <DndContext
      id="annual-plan"
      sensors={sensors}
      collisionDetection={pointerWithin}
      /* Boşluk açılınca satırlar kayar; bırakma alanları yeniden ölçülmezse
         kart gördüğün değil bir önceki yere düşerdi. */
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={(e: DragStartEvent) => { setNotice(null); setDragging((e.active.data.current?.entry as PlanEntry) ?? null); }}
      onDragOver={(e: DragOverEvent) => setOver((e.over?.data.current as Drop | undefined) ?? null)}
      onDragCancel={() => { setDragging(null); setOver(null); }}
      onDragEnd={endDrag}
    >
      {/* Telefonda sayfanın kendisi kayar (alt menünün üstünde boş şerit
          kalmasın), araç çubuğu üstte yapışık durur. */}
      <div className="flex min-h-full w-full flex-col md:h-full md:min-h-0">
        <h1 className="sr-only">Annual Plan</h1>

        {/* Araç çubuğu — Calendar'ınkiyle aynı gövde ve aynı yıl gezgini. */}
        <div className="sticky top-0 z-20 flex shrink-0 items-center gap-2 border-b border-hairline bg-surface px-3 py-1.5 sm:px-4 md:static">
          <div className="inline-flex h-9 items-stretch overflow-hidden rounded-control border border-line bg-surface pointer-coarse:h-11">
            <YearLink href={`/annual-plan?y=${year - 1}`} label="Önceki yıl"><ChevronLeft size={16} aria-hidden /></YearLink>
            <span className="grid min-w-[72px] place-items-center border-x border-line px-3 text-[14px] font-semibold tabular-nums text-ink">{year}</span>
            <YearLink href={`/annual-plan?y=${year + 1}`} label="Sonraki yıl"><ChevronRight size={16} aria-hidden /></YearLink>
          </div>
          {canEdit && (
            <Button className="ml-auto" onClick={() => openNew("sosyal_medya", currentMonth ?? 0)}>
              <Plus size={16} aria-hidden className="-ml-0.5" /> Yeni kart
            </Button>
          )}
        </div>

        {/* Dolgu İÇ kapta: kaydırma kabının kendisinde olsaydı yapışan başlık
            üst kenara değil dolgunun altına yapışırdı. */}
        <div className="@container flex-1 md:min-h-0 md:overflow-auto">
          <div className="anim-fade p-2 sm:px-3 sm:pb-3 sm:pt-0">
            <section role="table" aria-label={`${year} planı`} className="hidden @min-[720px]:block">
              {/* Zemin kanvas renginde ve mat: altından geçen kartlar listelerin
                  arasındaki boşlukta görünmesin. */}
              <div role="row" className={cn(ROW, "sticky top-0 z-10 bg-app pt-3")}>
                <span role="columnheader" aria-label="Ay" />
                {PLAN_KINDS.map((k) => (
                  <div
                    key={k.key}
                    role="columnheader"
                    style={kindVars(k.key)}
                    className="flex h-[52px] min-w-0 items-center gap-2.5 rounded-t-card bg-[var(--k-lane)] px-3 text-[15.5px] font-semibold tracking-tight text-ink"
                  >
                    <IconTile icon={KIND_ICONS[k.key]} hex={k.hex} />
                    <span className="truncate">{k.label}</span>
                  </div>
                ))}
              </div>

              {MONTHS.map((m) => (
                <div key={m} role="row" className={cn(ROW, "group/row")}>
                  <div
                    role="rowheader"
                    aria-current={m === currentMonth ? "date" : undefined}
                    className="border-t border-line/60 pt-[15px]"
                  >
                    <span className={cn(
                      "inline-block text-[15px] font-semibold capitalize leading-5 tracking-[-0.005em]",
                      m === currentMonth ? "-ml-0.5 rounded-full bg-brand px-2.5 py-0.5 text-white" : "pl-1.5 text-ink",
                    )}>
                      {monthName(m)}
                    </span>
                  </div>
                  {PLAN_KINDS.map((k) => (
                    <DropZone
                      key={k.key}
                      id={`t:${k.key}:${m}`}
                      drop={{ kind: k.key, month: m }}
                      dragging={dragging}
                      role="cell"
                      style={kindVars(k.key)}
                      className="flex min-w-0 flex-col gap-1.5 border-t-2 border-white bg-[var(--k-lane)] p-2 group-last/row:rounded-b-card"
                    >
                      {cards(cells.get(`${k.key}:${m}`), gap?.kind === k.key && over?.month === m)}
                      {canEdit && <QuickAdd {...quick} kind={k.key} month={m} monthName={monthName(m)} today={todayIn(m)} />}
                    </DropZone>
                  ))}
                </div>
              ))}
            </section>

            {/* Dar ekran: her ay bir liste, kartlar gün sırasıyla karışık. */}
            <div className="grid grid-cols-1 gap-2.5 pt-1 @min-[560px]:grid-cols-2 @min-[720px]:hidden">
              {MONTHS.map((m) => (
                <DropZone
                  key={m}
                  id={`a:${m}`}
                  drop={{ kind: null, month: m }}
                  dragging={dragging}
                  role="group"
                  aria-label={monthName(m)}
                  className="self-start rounded-card bg-surface-sunken p-2"
                >
                  <h2 className="flex h-10 items-center pl-1.5 text-[16px] font-semibold capitalize tracking-tight">
                    <span className={m === currentMonth ? "rounded-full bg-brand px-2.5 py-0.5 text-white" : "text-ink"}>{monthName(m)}</span>
                  </h2>
                  <div className="flex flex-col gap-1.5">
                    {cards(months.get(m), over?.month === m, true)}
                    {canEdit && <QuickAdd {...quick} month={m} monthName={monthName(m)} today={todayIn(m)} />}
                  </div>
                </DropZone>
              ))}
            </div>
          </div>
        </div>
      </div>

      <DragOverlay dropAnimation={null} modifiers={[underCursor]}>
        {dragging && <PlanChipGhost entry={ghost ? { ...dragging, kind: ghost.kind } : dragging} date={ghost?.date ?? dragging.date} />}
      </DragOverlay>

      <PlanUndoBar notice={notice} onClose={closeNotice} />
      <PlanEntryDialog
        open={dialogOpen}
        draft={draft}
        setDraft={setDraft}
        newsletterDates={newsletterDates}
        canEdit={canEdit}
        isAdmin={isAdmin}
        userId={userId}
        onClose={() => setDialogOpen(false)}
      />
    </DndContext>
  );
}

/** Kartın bırakılabildiği liste. Bırakılamayacak liste sürükleme boyunca solar
 *  (bülten başka türe dönüşmez); üstünde durulan bir ton koyulaşır. */
function DropZone({ id, drop, dragging, className, children, ...rest }: {
  id: string; drop: Drop; dragging: PlanEntry | null;
} & React.ComponentProps<"div">) {
  const allowed = !dragging || !drop.kind || canBecome(dragging.kind, drop.kind);
  const { setNodeRef, isOver } = useDroppable({ id, data: drop, disabled: !allowed });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        className, "transition-[opacity,background-color] duration-150",
        dragging && !allowed && "opacity-40",
        dragging && allowed && isOver && (drop.kind ? "bg-[var(--k-over)]" : "bg-brand-soft"),
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

function YearLink({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="inline-flex w-9 items-center justify-center text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink pointer-coarse:w-11"
    >
      {children}
    </Link>
  );
}
