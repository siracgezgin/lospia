-- ---------------------------------------------------------------------------
-- ANNUAL PLAN — yıllık plan takvimi (Sıraç, 26.12.2026)
--
--   "Sol menüde bir başlık açar mısın, oraya da şuradaki gibi bize yıllık bir
--    takvim ekle, planlamamı buradan yapabilirim." (Kampanya_Icerik_Takvimi
--    _2027_v4.pdf — satır = tür, sütun = ay, hücrede gün + kısa ad)
--
-- Dört satırdan ÜÇÜ bu tabloda: Sosyal medya · Kampanya · Koleksiyon.
-- NEWSLETTER SATIRI BURADA YOK: bülten zaten `newsletter_weeks`'te (bir satır
-- = bir pazartesi). Yıllık ekran o tabloyu okur ve ona yazar; aynı bülten iki
-- yerde ayrı ayrı tutulmaz.
--
-- Takvimin 2027 içeriği ayrı dosyadadır (scripts/sql/year_plan_2027.sql) ve
-- elle çalıştırılır — bu migration yalnız şemayı açar, veri yazmaz.
-- ---------------------------------------------------------------------------

create table if not exists public.year_plan_items (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  plan_date     date not null,
  kind          text not null check (kind in ('sosyal_medya', 'kampanya', 'koleksiyon')),
  title         text not null default '' check (char_length(title) <= 200),
  -- Kaydın bağlı olduğu özel gün (ör. "Kalandar gecesi, Karadeniz").
  special_day   text not null default '' check (char_length(special_day) <= 300),
  -- Hazırlığın başlaması gereken gün (çalışma planı / özel gün hazırlığı).
  prep_date     date,
  notes         text not null default '' check (char_length(notes) <= 4000),
  created_by    uuid references public.profiles(id) on delete set null,
  updated_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists year_plan_items_ws_date_idx
  on public.year_plan_items (workspace_id, plan_date);

comment on table public.year_plan_items is
  'Yıllık plan (Annual Plan) — sosyal medya, kampanya, koleksiyon. Bülten satırı newsletter_weeks''ten okunur.';

drop trigger if exists set_year_plan_items_updated_at on public.year_plan_items;
create trigger set_year_plan_items_updated_at
  before update on public.year_plan_items
  for each row execute function set_updated_at();

-- ── RLS — ekip okur ve yazar; silme yönetici ya da kaydı açan ─────────────
alter table public.year_plan_items enable row level security;

drop policy if exists "year_plan_items: member read" on public.year_plan_items;
create policy "year_plan_items: member read"
  on public.year_plan_items for select
  using (is_workspace_member(workspace_id));

drop policy if exists "year_plan_items: member insert" on public.year_plan_items;
create policy "year_plan_items: member insert"
  on public.year_plan_items for insert
  with check (is_workspace_member(workspace_id));

drop policy if exists "year_plan_items: member update" on public.year_plan_items;
create policy "year_plan_items: member update"
  on public.year_plan_items for update
  using (is_workspace_member(workspace_id))
  with check (is_workspace_member(workspace_id));

drop policy if exists "year_plan_items: admin or owner delete" on public.year_plan_items;
create policy "year_plan_items: admin or owner delete"
  on public.year_plan_items for delete
  using (is_workspace_admin(workspace_id) or created_by = auth.uid());

grant select, insert, update, delete on public.year_plan_items to authenticated;
grant all on public.year_plan_items to service_role;
