"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { AppRole } from "@/lib/auth/permissions";
import { toActionErrorMessage, isMissingSchemaError } from "@/lib/utils/supabase-errors";
import { isISODate } from "@/lib/newsletter/model";
import { saveNewsletterWeek } from "@/lib/actions/newsletter";

/**
 * ANNUAL PLAN (20240380) — yıllık planın kayıtları.
 *
 * Sosyal medya · Kampanya · Koleksiyon → `year_plan_items`.
 * Newsletter → `newsletter_weeks` (Newsletter Plan'ın kendi tablosu ve kendi
 * kayıt eylemi); burada yalnız tema yazılır ve bülten başka güne
 * taşınır. Bülten SİLİNMEZ — içinde bloklar, ürünler, onay durumu var.
 */

const AUTH_REQUIRED = "Kimlik doğrulama gerekli.";
const SETUP_PENDING = "Yıllık plan için veritabanı güncellemesi bekleniyor (20240380).";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function getCtx(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: member } = await supabase
    .from("workspace_members")
    .select("workspace_id, role")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();
  if (!member) return null;
  return { userId: user.id, workspaceId: member.workspace_id as string, role: member.role as AppRole };
}

const dateStr = z.string().regex(DATE_RE, "Tarih geçersiz.");
const ItemSchema = z.object({
  plan_date: dateStr,
  kind: z.enum(["sosyal_medya", "kampanya", "koleksiyon"]),
  title: z.string().trim().min(1, "Başlık boş olamaz.").max(200),
  special_day: z.string().trim().max(300),
  prep_date: dateStr.nullable(),
  notes: z.string().max(4000),
}).strict();

export type YearPlanItemInput = z.infer<typeof ItemSchema>;
export type YearPlanResult = { ok: true; id: string } | { error: string };

/** 20240381 uygulanmadan pazartesi dışında bir gün yazılamaz (eski kısıt). */
const DAY_PENDING = "Pazartesi dışındaki günler için veritabanı güncellemesi bekleniyor (20240381).";
const DAY_TAKEN = "O günün bülteni zaten var.";

function fail(error: { message?: string; code?: string } | null): { error: string } {
  if (error?.code === "23514") return { error: DAY_PENDING };
  return { error: isMissingSchemaError(error) ? SETUP_PENDING : toActionErrorMessage(error) };
}

/** Kaydı açar (`id` yoksa) ya da günceller — taşımak da tarihi değiştirmektir. */
export async function saveYearPlanItem(id: string | null, input: YearPlanItemInput): Promise<YearPlanResult> {
  const parsed = ItemSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz alan." };
  if (id !== null && !z.string().uuid().safeParse(id).success) return { error: "Kayıt bulunamadı." };

  const supabase = await createClient();
  const ctx = await getCtx(supabase);
  if (!ctx) return { error: AUTH_REQUIRED };
  if (ctx.role === "viewer") return { error: "İzleyici rolü planı değiştiremez." };

  const values = { ...parsed.data, updated_by: ctx.userId };
  const res = id
    ? await supabase.from("year_plan_items").update(values).eq("id", id).eq("workspace_id", ctx.workspaceId).select("id")
    : await supabase.from("year_plan_items").insert({ ...values, workspace_id: ctx.workspaceId, created_by: ctx.userId }).select("id");
  if (res.error) return fail(res.error);
  const row = (res.data as { id: string }[] | null)?.[0];
  if (!row) return { error: "Kaydedilemedi." };
  revalidatePath("/annual-plan");
  return { ok: true, id: row.id };
}

/**
 * SÜRÜKLE-BIRAK — kaydın yalnız günü ve türü değişir. Bilerek ayrı bir eylem:
 * `saveYearPlanItem` bütün alanları yazar; ekran açıkken başkası notu
 * değiştirdiyse taşıma o notu eski hâliyle ezerdi.
 */
export async function moveYearPlanItem(
  id: string, to: { plan_date: string; kind: YearPlanItemInput["kind"] },
): Promise<YearPlanResult> {
  const parsed = ItemSchema.pick({ plan_date: true, kind: true }).safeParse(to);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz alan." };
  if (!z.string().uuid().safeParse(id).success) return { error: "Kayıt bulunamadı." };
  const supabase = await createClient();
  const ctx = await getCtx(supabase);
  if (!ctx) return { error: AUTH_REQUIRED };
  if (ctx.role === "viewer") return { error: "İzleyici rolü planı değiştiremez." };
  const { data, error } = await supabase
    .from("year_plan_items")
    .update({ ...parsed.data, updated_by: ctx.userId })
    .eq("id", id).eq("workspace_id", ctx.workspaceId).select("id");
  if (error) return fail(error);
  if (!data?.length) return { error: "Kayıt bulunamadı." };
  revalidatePath("/annual-plan");
  return { ok: true, id };
}

/** Bülteni başka güne taşır — tema, bloklar ve durum olduğu gibi kalır. */
export async function moveYearPlanNewsletter(from: string, to: string): Promise<YearPlanResult> {
  if (!isISODate(from) || !isISODate(to)) return { error: "Bülten tarihi geçersiz." };
  const supabase = await createClient();
  const ctx = await getCtx(supabase);
  if (!ctx) return { error: AUTH_REQUIRED };
  if (ctx.role === "viewer") return { error: "İzleyici rolü planı değiştiremez." };
  const { data, error } = await supabase
    .from("newsletter_weeks")
    .update({ send_date: to, updated_by: ctx.userId })
    .eq("workspace_id", ctx.workspaceId).eq("send_date", from).neq("status", "gonderildi")
    .select("id");
  if (error) return error.code === "23505" ? { error: DAY_TAKEN } : fail(error);
  const row = (data as { id: string }[] | null)?.[0];
  if (!row) return { error: "Gönderilmiş bülten taşınamaz." };
  revalidatePath("/annual-plan");
  revalidatePath("/newsletter");
  return { ok: true, id: row.id };
}

export async function deleteYearPlanItem(id: string): Promise<{ ok: true } | { error: string }> {
  if (!z.string().uuid().safeParse(id).success) return { error: "Kayıt bulunamadı." };
  const supabase = await createClient();
  const ctx = await getCtx(supabase);
  if (!ctx) return { error: AUTH_REQUIRED };
  if (ctx.role === "viewer") return { error: "İzleyici rolü planı değiştiremez." };
  const { data, error } = await supabase
    .from("year_plan_items").delete().eq("id", id).eq("workspace_id", ctx.workspaceId).select("id");
  if (error) return fail(error);
  /* RLS: yalnız yönetici ya da kaydı açan siler — satır dönmediyse yetki yok. */
  if (!data?.length) return { error: "Bu kaydı yalnız yönetici ya da kaydı açan silebilir." };
  revalidatePath("/annual-plan");
  return { ok: true };
}

/**
 * Bülten — tema yazar; `opts.to` verilirse bülteni o güne taşır. Taşıma yalnız
 * hedef gün BOŞSA ve bülten gönderilmemişse olur: dolu bir günün üstüne yazmak
 * ekibin planını silerdi.
 */
export async function saveYearPlanNewsletter(
  sendDate: string,
  theme: string,
  opts: { to?: string; createOnly?: boolean } = {},
): Promise<YearPlanResult> {
  const { to, createOnly = false } = opts;
  if (!isISODate(sendDate) || (to !== undefined && !isISODate(to))) return { error: "Bülten tarihi geçersiz." };
  const t = theme.trim();
  if (t.length > 300) return { error: "Tema çok uzun." };

  if (to && to !== sendDate) {
    const supabase = await createClient();
    const ctx = await getCtx(supabase);
    if (!ctx) return { error: AUTH_REQUIRED };
    if (ctx.role === "viewer") return { error: "İzleyici rolü planı değiştiremez." };

    const { data: rows, error } = await supabase
      .from("newsletter_weeks")
      .select("id, send_date, status")
      .eq("workspace_id", ctx.workspaceId)
      .in("send_date", [sendDate, to]);
    if (error) return fail(error);
    const list = (rows ?? []) as { id: string; send_date: string; status: string }[];
    if (list.some((r) => r.send_date === to)) return { error: DAY_TAKEN };
    const src = list.find((r) => r.send_date === sendDate);
    if (!src) return saveNewsletterWeek(to, { theme: t });
    if (src.status === "gonderildi") return { error: "Gönderilmiş bülten taşınamaz." };

    const upd = await supabase
      .from("newsletter_weeks")
      .update({ send_date: to, theme: t, updated_by: ctx.userId })
      .eq("id", src.id)
      .select("id");
    if (upd.error) {
      if (upd.error.code === "23505") return { error: DAY_TAKEN };
      return fail(upd.error);
    }
    revalidatePath("/annual-plan");
    revalidatePath("/newsletter");
    return { ok: true, id: src.id };
  }

  /* Yeni bülten eklerken o gün DOLUYSA yazılmaz — saveNewsletterWeek
     var olan bültenin temasını sessizce değiştirirdi. */
  if (createOnly) {
    const supabase = await createClient();
    const ctx = await getCtx(supabase);
    if (!ctx) return { error: AUTH_REQUIRED };
    const { data, error } = await supabase
      .from("newsletter_weeks").select("id").eq("workspace_id", ctx.workspaceId).eq("send_date", sendDate).maybeSingle();
    if (error) return fail(error);
    if (data) return { error: DAY_TAKEN };
  }

  const res = await saveNewsletterWeek(sendDate, { theme: t });
  if ("ok" in res) {
    revalidatePath("/annual-plan");
    revalidatePath("/newsletter");
  }
  return res;
}
