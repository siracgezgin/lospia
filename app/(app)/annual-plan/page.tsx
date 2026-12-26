import { redirectToSignIn } from "@/lib/auth/session-redirect";
import { requireModuleMember } from "@/lib/modules/context";
import { AccessDenied } from "@/components/modules/AccessDenied";
import { ModulePageHeader } from "@/components/modules/ModulePageHeader";
import { SetupRequiredNotice } from "@/components/modules/SetupRequiredNotice";
import { maybeDatabaseSetupRequired } from "@/lib/utils/supabase-errors";
import { istanbulTodayISO } from "@/lib/utils/today";
import { AnnualPlanView } from "@/components/annual-plan/AnnualPlanView";
import {
  defaultYear, YEAR_PLAN_SELECT, YEAR_RE,
  type PlanEntry, type PlanNewsletter, type YearPlanItem,
} from "@/lib/year-plan/model";

export const dynamic = "force-dynamic";
export const metadata = { title: "Annual Plan" };

/**
 * ANNUAL PLAN — yıllık plan takvimi (Sıraç, 26.12.2026: "Sol menüde bir
 * başlık açar mısın, oraya da şuradaki gibi bize yıllık bir takvim ekle,
 * planlamamı buradan yapabilirim.").
 *
 * Satır = ay, sütun = tür (Newsletter · Sosyal medya · Kampanya · Koleksiyon).
 * Newsletter sütunu Newsletter Plan'ın kendi tablosundan okunur; öteki üçü
 * `year_plan_items`. Yıl adreste: `?y=2027`.
 */
export default async function AnnualPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string }>;
}) {
  const { supabase, user, workspaceId, isAdmin, role, gate } = await requireModuleMember();
  if (gate === "login") redirectToSignIn();
  if (gate !== "ok" || !workspaceId || !user) return <AccessDenied />;

  const sp = await searchParams;
  const asked = sp.y && YEAR_RE.test(sp.y) ? Number(sp.y) : NaN;
  const today = istanbulTodayISO();
  const year = asked >= 2020 && asked <= 2100 ? asked : defaultYear(today);
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;

  const [itemsRes, nlRes] = await Promise.all([
    supabase
      .from("year_plan_items")
      .select(YEAR_PLAN_SELECT)
      .eq("workspace_id", workspaceId)
      .gte("plan_date", from)
      .lte("plan_date", to)
      .order("plan_date"),
    supabase
      .from("newsletter_weeks")
      .select("id, send_date, status, theme, subject, notes, blocks")
      .eq("workspace_id", workspaceId)
      .gte("send_date", from)
      .lte("send_date", to)
      .order("send_date"),
  ]);

  const setup = maybeDatabaseSetupRequired(itemsRes.error);
  if (setup.setupRequired) {
    return (
      <div className="w-full px-4 py-4 sm:px-6 lg:px-8">
        <ModulePageHeader title="Annual Plan" />
        <SetupRequiredNotice
          variant="block"
          title="Yıllık plan için veritabanı güncellemesi bekleniyor"
          message={setup.message ?? "Annual Plan için veritabanı güncellemesi bekleniyor (20240380)."}
          technicalDetail={isAdmin ? setup.technicalDetail : null}
        />
      </div>
    );
  }

  type NlRow = {
    id: string; send_date: string; status: string; theme: string | null; subject: string | null;
    notes: string | null; blocks: { title?: string }[] | null;
  };
  const newsletters: PlanNewsletter[] = ((nlRes.data ?? []) as NlRow[]).map((r) => {
    const theme = r.theme ?? "";
    const subject = r.subject ?? "";
    const blockTitle = (Array.isArray(r.blocks) ? r.blocks : []).find((b) => b?.title)?.title ?? "";
    return {
      id: r.id, send_date: r.send_date, status: r.status, theme, subject, notes: r.notes ?? "",
      label: theme || subject || blockTitle,
    };
  });

  const entries: PlanEntry[] = [
    ...newsletters.map((n) => ({ key: `nl-${n.id}`, kind: "newsletter" as const, date: n.send_date, label: n.label, newsletter: n })),
    ...((itemsRes.data ?? []) as YearPlanItem[]).map((i) => ({ key: i.id, kind: i.kind, date: i.plan_date, label: i.title, item: i })),
  ];

  return (
    <AnnualPlanView
      year={year}
      entries={entries}
      canEdit={role !== "viewer"}
      isAdmin={isAdmin}
      userId={user.id}
      today={today}
    />
  );
}
