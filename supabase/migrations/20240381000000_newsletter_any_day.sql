-- ---------------------------------------------------------------------------
-- BÜLTEN HER GÜN GİDEBİLİR (Sıraç, 26.12.2026: "burada neden istediğim tarihi
-- seçemiyorum").
--
-- 20240369 gönderim gününü pazartesiye kilitlemişti (isodow = 1). Haftalık
-- ritim hâlâ pazartesi — ekran onu ÖNERİR — ama kampanya ya da özel gün
-- bülteni başka bir güne yazılabilmeli. Tekillik aynen durur: bir güne tek
-- bülten (newsletter_weeks_ws_date_uidx).
--
-- Kısıt ADIYLA değil içeriğiyle bulunur (satır içi tanımlandığı için adını
-- Postgres verdi). İdempotent: kısıt yoksa hiçbir şey yapmaz. Veri değişmez.
-- ---------------------------------------------------------------------------

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.newsletter_weeks'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%isodow%'
  loop
    execute format('alter table public.newsletter_weeks drop constraint %I', c.conname);
  end loop;
end $$;

comment on table public.newsletter_weeks is
  'Bülten planı — bir satır bir gönderim günü (öneri: pazartesi). Gönderim ve abone listesi panelde YOK (afcom-seo/27_bulten).';

notify pgrst, 'reload schema';
