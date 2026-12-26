"use client";

// Haftanın Not Akışı — the board's left "Notlar" column feed. Shows the task
// notes of the SELECTED board week as compact cards (author, task, snippet,
// type, department, due date, targets) with "Gördüm / Üzerime aldım" actions.
// Info notes belong to their creation week only; open action/handoff/approval
// notes carry over week-to-week until claimed/closed (filtering happens in
// KanbanBoard so the feed follows the same week the task columns follow).

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Eye, HandHelping, ArrowUpRight } from "lucide-react";
import type { BoardNoteFeedItem, TaskNoteType } from "@/types";
import { NOTE_TYPE_LABELS } from "@/lib/notes/note-types";
import { acknowledgeTaskNote } from "@/lib/actions/notes";
import { formatDateTR } from "@/lib/utils/format-date";
import { cn } from "@/lib/utils/cn";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ClampedText } from "@/components/ui/ClampedText";
import { PersonAvatar } from "@/components/ui/PersonAvatar";
import type { DeptMeta } from "@/lib/utils/departments";

const VISIBLE_LIMIT = 6;

/* Not türü rozeti — tasarım token'larından. lib/notes/note-types.ts'teki
   NOTE_TYPE_BADGE ham Tailwind paleti (blue-50, amber-700…) taşıyor; lib bu
   pasın kapsamı dışında olduğu için eşleme burada yapıldı. Kartın TEK rozeti
   budur; departman rozeti kalktı, adı meta satırında düz metin olarak yazar
   ("başlık · tür · departman" kuralı). */
const NOTE_TYPE_TONE: Record<TaskNoteType, string> = {
  info:             "bg-info-soft text-info border border-info/30",
  action_required:  "bg-hold-soft text-hold border border-hold/30",
  handoff:          "bg-brand-soft text-brand-strong border border-brand-ring/50",
  approval_waiting: "bg-approval-soft text-approval border border-approval/30",
};

type AckRow = { note_id: string; user_id: string; action: string };

/* Kişi kimliği — panodaki görev kartlarıyla AYNI dil: fotoğrafı olanın
   fotoğrafı, olmayanın kendi renginde yuvarlak baş harfi (Sıraç, 2026-08-30:
   "isimler her yerde kart olmalı, harf olarak değil"). Notu yazan kişi burada
   düz metindi; aynı insan bir ekranda kart, diğerinde yazı olmasın. */
export type FeedPerson = { name: string; photoUrl: string | null; colorHex: string | null };

function shortDate(iso: string | null): string {
  if (!iso) return "";
  try {
    return formatDateTR(iso.slice(0, 10), { day: "numeric", month: "short" });
  } catch {
    return iso;
  }
}

function FeedCard({
  item,
  people,
  deptMeta,
  currentUserId,
  isViewer,
  acks,
  onMutated,
}: {
  item: BoardNoteFeedItem;
  people: Record<string, FeedPerson>;
  deptMeta: Record<string, DeptMeta>;
  currentUserId: string;
  isViewer: boolean;
  acks: AckRow[];
  onMutated?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const dept = item.departmentId ? deptMeta[item.departmentId] : undefined;
  const author = item.authorId ? people[item.authorId] : undefined;
  const actionable = item.noteType !== "info";
  const seenByMe = acks.some((a) => a.note_id === item.id && a.user_id === currentUserId && a.action === "seen");
  const claimedByMe = acks.some((a) => a.note_id === item.id && a.user_id === currentUserId && a.action === "claimed");
  const isClaimed = item.actionStatus === "claimed" || !!item.claimedByName || claimedByMe;

  function handleAck(action: "seen" | "claimed") {
    setError(null);
    startTransition(async () => {
      const res = await acknowledgeTaskNote(item.id, action);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      onMutated?.();
    });
  }

  return (
    // Hover'da yalnız gölge; kart yerinden oynamaz (translate yok).
    <div className="space-y-1.5 rounded-card border border-hairline bg-surface p-3 shadow-card transition-shadow duration-[180ms] ease-standard hover:shadow-card-hover">
      {/* Tek rozet: not türü */}
      <Badge size="xs" className={NOTE_TYPE_TONE[item.noteType]}>
        {NOTE_TYPE_LABELS[item.noteType]}
      </Badge>

      {/* Task link (title) */}
      <Link
        prefetch={false}
        href={`/tasks/${item.taskId}`}
        className="group/task flex items-start gap-1 text-[13.5px] font-semibold leading-snug tracking-tight text-ink transition-colors duration-150 hover:text-brand"
        title={item.taskTitle}
      >
        {/* Başlık KESİLMEZ: not akışı sütunu zaten kaydırılabilir, kesilen
            başlık kartı okunmaz kılıyordu. */}
        <span className="min-w-0 flex-1 break-words">{item.taskTitle}</span>
        <ArrowUpRight
          size={12}
          aria-hidden
          className="mt-0.5 shrink-0 text-subtle transition-colors duration-150 group-hover/task:text-brand"
        />
      </Link>

      {/* Not metni — uzunsa kesilir, devamı kartın içinde açılır. */}
      <ClampedText text={item.content} lines={3} className="text-[13px] leading-relaxed text-muted" />

      {/* Meta: YAZAR KİŞİ KARTI + ad · departman · teslim · muhatap.
          Kart 24px, metin min-w-0 ile sarılır — dar sütunda taşma olmaz. */}
      <div className="flex min-w-0 items-start gap-1.5">
        <PersonAvatar
          name={item.authorName}
          photoUrl={author?.photoUrl ?? null}
          colorHex={author?.colorHex ?? null}
          size="xs"
          title={item.authorName}
          className="mt-px"
        />
        <p className="min-w-0 flex-1 text-[12px] leading-snug text-subtle">
          <span className="font-medium text-muted">{item.authorName}</span>
          {dept && <span> · {dept.name}</span>}
          {item.taskDueDate && <span> · Teslim: {shortDate(item.taskDueDate)}</span>}
          {item.notifiedNames.length > 0 && (
            <span> · Muhatap: <span className="text-muted">{item.notifiedNames.join(", ")}</span></span>
          )}
        </p>
      </div>

      {/* Actions — only on actionable note types */}
      {actionable && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {isClaimed ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-brand-ring/50 bg-brand-soft px-1.5 py-0.5 text-[12px] font-medium text-brand-strong">
              <Check size={11} aria-hidden /> Üzerine alındı{item.claimedByName ? ` · ${item.claimedByName}` : claimedByMe ? " · siz" : ""}
            </span>
          ) : (
            !isViewer && item.authorId !== currentUserId && (
              <Button
                variant="secondary"
                size="sm"
                className="text-brand hover:text-brand-strong"
                onClick={() => handleAck("claimed")}
                disabled={pending}
              >
                <HandHelping size={13} aria-hidden /> Üzerime aldım
              </Button>
            )
          )}
          {seenByMe ? (
            <span className="inline-flex items-center gap-1 text-[12px] text-subtle">
              <Eye size={11} aria-hidden /> Görüldü
            </span>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => handleAck("seen")} disabled={pending}>
              <Eye size={13} aria-hidden /> Gördüm
            </Button>
          )}
          {error && <span className="text-[12px] text-danger">{error}</span>}
        </div>
      )}
    </div>
  );
}

export function WeeklyNoteFeed({
  items,
  people = {},
  deptMeta,
  currentUserId,
  isViewer,
  acks,
  onMutated,
}: {
  items: BoardNoteFeedItem[];
  /** profiles.id → kişi kimliği (fotoğraf + kendi rengi). */
  people?: Record<string, FeedPerson>;
  deptMeta: Record<string, DeptMeta>;
  currentUserId: string;
  isViewer: boolean;
  acks: AckRow[];
  /* Başarılı "Gördüm / Üzerime aldım" sonrası. acknowledgeTaskNote yalnız
     revalidatePath("/board") çağırıyor; Yönetici Pano ayrı bir rota olduğu için
     orada düğmeler hiçbir görünür sonuç üretmiyordu. */
  onMutated?: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = useMemo(
    () => (showAll ? items : items.slice(0, VISIBLE_LIMIT)),
    [items, showAll],
  );

  if (items.length === 0) {
    // Dar sütunda küçük, sakin boş durum: tek satır.
    return (
      <p className="anim-fade rounded-card border border-dashed border-line bg-surface/60 px-3 py-3 text-center text-[12.5px] text-subtle">
        Bu hafta yeni görev notu yok.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {visible.map((item) => (
        <FeedCard
          key={item.id}
          item={item}
          people={people}
          deptMeta={deptMeta}
          currentUserId={currentUserId}
          isViewer={isViewer}
          acks={acks}
          onMutated={onMutated}
        />
      ))}
      {items.length > VISIBLE_LIMIT && (
        <Button
          variant="ghost"
          size="sm"
          className={cn("self-start text-brand hover:text-brand-strong")}
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? "Daha az göster" : `Tüm notları gör (${items.length})`}
        </Button>
      )}
    </div>
  );
}
