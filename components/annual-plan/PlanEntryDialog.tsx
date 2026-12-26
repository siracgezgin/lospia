"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Trash2 } from "lucide-react";
import { format, isValid, parseISO } from "date-fns";
import { tr } from "date-fns/locale";
import { cn } from "@/lib/utils/cn";
import { Overlay } from "@/components/ui/Overlay";
import { Button } from "@/components/ui/Button";
import { Field, FieldGrid, TextArea, TextInput } from "@/components/ui/Field";
import { useConfirm } from "@/components/ui/useConfirm";
import { deleteYearPlanItem, saveYearPlanItem, saveYearPlanNewsletter } from "@/lib/actions/year-plan";
import {
  isoDate, kindMeta, kindVars, PLAN_KINDS, suggestedNewsletterDate,
  type ItemKind, type PlanEntry, type PlanKind,
} from "@/lib/year-plan/model";
import { IconTile } from "@/components/icons/IconTile";
import { KIND_ICONS } from "./kind-icons";

export interface PlanDraft {
  /** year_plan_items kaydı — yoksa yeni. */
  itemId: string | null;
  /** Düzenlenen bülten haftasının ASIL tarihi — taşımada kaynak. */
  nlFrom: string | null;
  kind: PlanKind;
  date: string;
  title: string;
  special_day: string;
  prep_date: string;
  notes: string;
  createdBy: string | null;
  /** Newsletter Plan'da yazılı not — burada yalnız okunur. */
  nlNotes: string;
  /** Pencerenin başlığı: açılış anındaki ad (yazarken değişmez). */
  heading: string;
}

const EMPTY = { title: "", special_day: "", prep_date: "", notes: "", createdBy: null, nlNotes: "" };

export function newDraft(kind: PlanKind, year: number, month: number): PlanDraft {
  const date = isoDate(year, month, 1);
  return { ...EMPTY, itemId: null, nlFrom: null, kind, date, heading: "Yeni kart" };
}

export function draftOf(e: PlanEntry): PlanDraft {
  const heading = e.label || kindMeta(e.kind).label;
  if (e.newsletter) {
    return { ...EMPTY, itemId: null, nlFrom: e.date, kind: "newsletter", date: e.date, title: e.newsletter.theme, nlNotes: e.newsletter.notes, heading };
  }
  const i = e.item!;
  return {
    itemId: i.id, nlFrom: null, kind: i.kind, date: i.plan_date, title: i.title, special_day: i.special_day,
    prep_date: i.prep_date ?? "", notes: i.notes, createdBy: i.created_by, nlNotes: "", heading,
  };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
function longDate(iso: string, pattern: string) {
  const d = ISO.test(iso) ? parseISO(iso) : null;
  return d && isValid(d) ? format(d, pattern, { locale: tr }) : "";
}

/**
 * KAYIT PENCERESİ — ekle, düzenle, başka güne taşı (tarihi değiştir), sil.
 * `draft` dışarıda durur; pencere kapanırken çıkış hareketi sürsün diye
 * `open`dan ayrıdır.
 */
export function PlanEntryDialog({
  open, draft, setDraft, newsletterDates, canEdit, isAdmin, userId, onClose,
}: {
  open: boolean;
  draft: PlanDraft | null;
  setDraft: (_d: PlanDraft) => void;
  /** Bülteni olan günler — üstüne yazılmaz. */
  newsletterDates: Set<string>;
  canEdit: boolean;
  isAdmin: boolean;
  userId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const formId = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();

  /* Hata, pencerenin ÖNCEKİ açılışından kalmasın (React'in "prop değişince
     durumu düzelt" deseni — effect değil). */
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setError(null);
  }

  if (!draft) return null;

  const meta = kindMeta(draft.kind);
  const isNewsletter = draft.kind === "newsletter";
  const isNew = !draft.itemId && !draft.nlFrom;
  const canDelete = !!draft.itemId && canEdit && (isAdmin || draft.createdBy === userId);
  /** Bir güne tek bülten. */
  const dayTaken = isNewsletter && draft.date !== draft.nlFrom && newsletterDates.has(draft.date);
  /* Bülten başka türe, kayıt bültene dönüşmez — iki ayrı tablo. */
  const kinds = PLAN_KINDS.filter((k) => (isNew ? true : k.key !== "newsletter"));

  const patch = (p: Partial<PlanDraft>) => setDraft({ ...draft, ...p });

  function pickKind(kind: PlanKind) {
    /* Yeni kart ayın 1'iyle açılır; bülten seçilince gün hâlâ dokunulmamışsa
       ayın önerilen pazartesisi gelir. Seçilmiş gün değiştirilmez. */
    const { date } = draft!;
    const untouched = kind === "newsletter" && date.endsWith("-01") && ISO.test(date);
    patch({ kind, date: untouched ? suggestedNewsletterDate(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, newsletterDates) : date });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !canEdit || pending) return;
    setError(null);
    if (!ISO.test(draft.date)) return setError("Tarih seçin.");
    if (isNewsletter) {
      if (dayTaken) return setError("O günün bülteni zaten var.");
    } else if (!draft.title.trim()) {
      return setError("Başlık boş olamaz.");
    }
    start(async () => {
      const res = isNewsletter
        ? draft.nlFrom
          ? await saveYearPlanNewsletter(draft.nlFrom, draft.title, { to: draft.date })
          : await saveYearPlanNewsletter(draft.date, draft.title, { createOnly: true })
        : await saveYearPlanItem(draft.itemId, {
          plan_date: draft.date,
          kind: draft.kind as ItemKind,
          title: draft.title,
          special_day: draft.special_day,
          prep_date: draft.prep_date || null,
          notes: draft.notes,
        });
      if ("error" in res) return setError(res.error);
      onClose();
      router.refresh();
    });
  }

  async function remove() {
    if (!draft?.itemId) return;
    const id = draft.itemId;
    if (!(await ask({ title: "Kart silinsin mi?", message: `"${draft.heading}" yıllık plandan silinecek.`, confirmLabel: "Sil", tone: "danger" }))) return;
    start(async () => {
      const res = await deleteYearPlanItem(id);
      if ("error" in res) return setError(res.error);
      onClose();
      router.refresh();
    });
  }

  return (
    <>
      <Overlay
        open={open}
        onClose={() => !pending && onClose()}
        title={draft.heading}
        titleNode={
          <div className="flex min-w-0 items-center gap-3">
            <IconTile icon={KIND_ICONS[draft.kind]} hex={meta.hex} className="size-9 rounded-[11px]" />
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink">{draft.heading}</h2>
              <p className="truncate text-[12.5px] text-muted">
                {[meta.label, longDate(draft.date, "d MMMM yyyy, EEEE")].filter(Boolean).join(" · ")}
              </p>
            </div>
          </div>
        }
        dismissOnBackdrop={!canEdit}
        footer={
          <div className="flex w-full flex-wrap items-center gap-2">
            {canDelete && (
              <Button variant="ghost" onClick={remove} disabled={pending} className="-ml-2 text-danger hover:bg-danger/10 hover:text-danger">
                <Trash2 size={15} aria-hidden /> Sil
              </Button>
            )}
            {draft.nlFrom && (
              <Link
                href={`/newsletter?w=${draft.nlFrom}`}
                className="-ml-2 inline-flex h-9 items-center gap-1 rounded-control px-2.5 text-[13.5px] font-medium text-brand transition-colors hover:bg-brand-soft/50"
              >
                Newsletter Plan <ArrowUpRight size={15} aria-hidden />
              </Link>
            )}
            <div className="ml-auto flex gap-2">
              <Button variant="secondary" onClick={onClose} disabled={pending}>{canEdit ? "Vazgeç" : "Kapat"}</Button>
              {canEdit && <Button type="submit" form={formId} loading={pending}>Kaydet</Button>}
            </div>
          </div>
        }
      >
        <form id={formId} onSubmit={save} noValidate>
          <fieldset disabled={!canEdit || pending} className="flex flex-col gap-4">
            <Field label={isNewsletter ? "Tema" : "Başlık"}>
              <TextInput
                value={draft.title}
                maxLength={isNewsletter ? 300 : 200}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </Field>

            {(isNew || !isNewsletter) && (
              <div>
                <span className="mb-1 block text-[12.5px] font-medium text-muted">Tür</span>
                <div role="radiogroup" aria-label="Tür" className={cn("grid gap-1.5 sm:flex", kinds.length === 4 ? "grid-cols-2" : "grid-cols-3")}>
                  {kinds.map((k) => {
                    const on = k.key === draft.kind;
                    return (
                      <label
                        key={k.key}
                        style={kindVars(k.key)}
                        className={cn(
                          "relative flex h-10 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control border px-2 text-[13.5px] font-medium transition-colors duration-150 sm:flex-auto pointer-coarse:h-11",
                          "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ring",
                          on ? "border-[var(--k-solid)] bg-[var(--k-lane)] text-[var(--k-ink)]" : "border-hairline bg-surface text-muted hover:border-line hover:bg-surface-muted",
                        )}
                      >
                        <input
                          type="radio" name={`${formId}-kind`} value={k.key} checked={on}
                          onChange={() => pickKind(k.key)} className="absolute inset-0 cursor-pointer opacity-0"
                        />
                        <IconTile icon={KIND_ICONS[k.key]} hex={k.hex} size="sm" className={cn(kinds.length !== 4 && "max-sm:hidden")} />
                        {k.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <FieldGrid>
              <Field
                label={isNewsletter ? "Gönderim" : "Tarih"}
                error={dayTaken ? "Bu günün bülteni var" : null}
              >
                <TextInput type="date" value={draft.date} onChange={(e) => patch({ date: e.target.value })} />
              </Field>
              {!isNewsletter && (
                <Field label="Hazırlık başlangıcı">
                  <TextInput type="date" value={draft.prep_date} onChange={(e) => patch({ prep_date: e.target.value })} />
                </Field>
              )}
            </FieldGrid>

            {isNewsletter ? (
              draft.nlNotes && (
                <div>
                  <span className="mb-1 block text-[12.5px] font-medium text-muted">Not</span>
                  <p className="whitespace-pre-line rounded-control bg-surface-muted px-3 py-2.5 text-[13.5px] leading-relaxed text-ink">{draft.nlNotes}</p>
                </div>
              )
            ) : (
              <>
                <Field label="Özel gün">
                  <TextInput value={draft.special_day} maxLength={300} onChange={(e) => patch({ special_day: e.target.value })} />
                </Field>
                <Field label="Notlar">
                  <TextArea rows={5} value={draft.notes} maxLength={4000} onChange={(e) => patch({ notes: e.target.value })} />
                </Field>
              </>
            )}

            {error && <p role="alert" className="text-[13px] font-medium text-danger">{error}</p>}
          </fieldset>
        </form>
      </Overlay>
      {dialog}
    </>
  );
}
