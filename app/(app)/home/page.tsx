import Link from "next/link";

import { redirectToSignIn } from "@/lib/auth/session-redirect";
import { ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { AlertGlyph, CalendarGlyph, CheckGlyph, ClockGlyph, CloudGlyph, ListGlyph, SunGlyph, type AppIcon } from "@/components/icons/glyphs";
import { IconTile } from "@/components/icons/IconTile";
import { HUE } from "@/lib/design/hues";
import { startOfWeek, addDays, format } from "date-fns";
import { requireModuleMember } from "@/lib/modules/context";
import { getProfile } from "@/lib/supabase/server";
import { kimMatches } from "@/lib/planning/initials";
import { AccessDenied } from "@/components/modules/AccessDenied";
import { PhotoNudge } from "@/components/home/PhotoNudge";
import { categoryMeta } from "@/lib/planning/categories";
import { cn } from "@/lib/utils/cn";
import { isMissingSchemaError } from "@/lib/utils/supabase-errors";
import type { TaskPriority, TaskStatus } from "@/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Home Page" };

// Operasyon İstanbul saatiyle yaşar; sunucu (Vercel) UTC'dir — selamlama ve
// "bugün" hesabı bu yüzden Europe/Istanbul üzerinden yapılır.
const TZ = "Europe/Istanbul";

function istanbulNowParts(): { hour: number; todayIso: string; longDate: string } {
  const now = new Date();
  const hour = Number(
    new Intl.DateTimeFormat("tr-TR", { hour: "numeric", hourCycle: "h23", timeZone: TZ }).format(now),
  );
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
  const longDate = new Intl.DateTimeFormat("tr-TR", {
    day: "numeric", month: "long", year: "numeric", weekday: "long", timeZone: TZ,
  }).format(now);
  return { hour, todayIso, longDate };
}

function greetingFor(hour: number): string {
  if (hour < 6) return "İyi geceler";
  if (hour < 12) return "Günaydın";
  if (hour < 18) return "İyi günler";
  return "İyi akşamlar";
}

/** "2026-07-28" → "28 Tem" — kompakt satır içi tarih. */
function shortTrDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" }).format(d);
}

/** "2026-07-28" → "Salı" */
function weekdayTr(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return new Intl.DateTimeFormat("tr-TR", { weekday: "long" }).format(d);
}

type MyTask = {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority | null;
  due_date: string | null;
};

type HomeMeeting = {
  id: string;
  meeting_date: string;
  time_slot: string;
  category: string | null;
  title: string | null;
  /** Toplantı sonucu (20240338) — kolon migrate edilmemişse gelmez. */
  status?: string | null;
  /** Toplantının kendi katılımcıları — konu bazında kimse eklenmemiş olabilir. */
  participant_ids?: string[] | null;
  collaborator_ids?: string[] | null;
  /** Serbest metin "Kim" — ekip kişiyi çoğu zaman buraya kısaltmayla yazıyor. */
  kim?: string | null;
  /** TOPLANTI ÖNCESİ GÖRÜNSÜN diye gündem satırları (2026-09-07).
   *  `participant_ids`/`collaborator_ids` KİMİN konusu olduğunu söyler —
   *  Ana Sayfa önce bakan kişinin kendi konularını yazar. */
  planning_topics?: {
    text: string | null;
    position: number;
    done_at?: string | null;
    participant_ids?: string[] | null;
    collaborator_ids?: string[] | null;
    kim?: string | null;
  }[] | null;
};

/**
 * ANA SAYFA — "şu an neyi bilmem gerekiyor?"
 *
 * Sıraç (2026-08-29): "Kişiyi çok güzel karşılamalı, daha anlaşılır olmalı.
 * Neyi görmek gerekiyorsa ilk etapta onu görsün; sonra detayı merak eden zaten
 * ilgili başlığa girip görecek."
 *
 * Önceki hali doğru veriyi YANLIŞ AĞIRLIKLA gösteriyordu: tek uzun sütunda
 * gecikmiş işlerin TAMAMI (on iki satır) alt alta diziliyor, bugünün toplantısı
 * kenarda küçük bir kutuda kalıyor, sayfanın sağ yarısı bomboş duruyordu. Yani
 * ekranın en değerli yeri en az acil şeye ayrılmıştı.
 *
 * Yeni düzen üç kademe:
 *   1. BUGÜN — tam genişlikte tek şerit: bugünün toplantıları ve bugün teslim
 *      edilecek işler yan yana. Sabah bakılan tek yer burası.
 *   2. Gecikmiş · Bu hafta — yan yana iki sütun, her biri İLK ALTI satır.
 *      Gerisi "Tümü" ile listeye gider; ana sayfa bir arşiv değil.
 *   3. Haftanın kalanı — önümüzdeki toplantılar.
 *
 * KISAYOL IZGARASI YOK: modül dizini sayfanın altında ikinci kez
 * listeleniyordu — "zaten yanda var her şey".
 *
 * SAYAÇ YOK (CLAUDE.md sadelik kuralı). "3 gecikti" bir puan tablosudur;
 * kaç tane olduğu satırlara bakınca görülür.
 */
export default async function HomePage() {
  const { supabase, user, workspaceId, isAdmin, gate } = await requireModuleMember();
  if (gate === "login") redirectToSignIn();
  if (gate !== "ok" || !workspaceId || !user) return <AccessDenied />;

  const { hour, todayIso, longDate } = istanbulNowParts();
  /* Hafta penceresi BUGÜNDEN türer, `new Date()`ten değil.
     todayIso İstanbul saatiyle, startOfWeek(new Date()) ise SUNUCU saatiyle
     hesaplanıyordu. Vercel UTC'de olduğu için gece yarısı–03:00 arasında ikisi
     farklı güne düşüyor: hafta bir önceki haftaya kayıyor ve "bugünkü toplantı"
     hep 0 çıkıyordu (Aslı Hanım, 2026-08-24 00:32'de bunu gördü). */
  const monday = startOfWeek(new Date(`${todayIso}T12:00:00`), { weekStartsOn: 1 });
  const weekEnd = format(addDays(monday, 6), "yyyy-MM-dd");

  /* SORUMLULUK KURALI panonunkiyle AYNI: atanan ∪ KATILIMCI ∪ iş birliği
     (applyPersonFilter).

     Katılımcı adımının yorumu vardı ama kodu yoktu: sorgu yalnız assignee_id
     ve custom_fields.collaborators'a bakıyordu. Oysa çok kişili bir görevde
     assignee_id yalnız İLK sorumluya eşitlenir (bkz. lib/actions/completions);
     ikinci ve üçüncü sorumlu görevi Pano'da görüyor, Ana Sayfa'da HİÇ
     görmüyordu (Aslı Hanım, 2026-08-24: "bu kısımlar doğru çalışmıyor").

     Katılımcı satırları TEK turda çekilir (gömülü `workspace_members!inner`
     süzgeci): önce üyelik satırını, sonra katılımları sormak Ana Sayfa'ya iki
     bağımlı tur bindiriyordu. Sorgu patlarsa (tablo taşınmamış vb.) liste boş
     döner ve sayfa eski davranışına düşer — çökmez. */
  const participantTaskIdsPromise = (async () => {
    const { data, error } = await supabase
      .from("task_member_completions")
      .select("task_id, workspace_members!inner(user_id)")
      .eq("workspace_id", workspaceId)
      .eq("workspace_members.user_id", user.id);
    if (error) return [] as string[];
    return [...new Set(((data ?? []) as unknown as { task_id: string }[]).map((r) => r.task_id))];
  })();

  /* YEDEK HATIRLATMASI — yalnız yöneticiye, yalnız süresi geçtiyse.
     Sıraç (2026-08-29): "Haftada bir bu yedeği alıp indirmemiz gerekiyor."
     Ayarlar'daki şerit ancak oraya giren görür; ritmi ayakta tutan şey giriş
     ekranındaki tek satırlık hatırlatmadır. Üye bu sorguyu HİÇ çalıştırmaz. */
  const lastBackupQuery = isAdmin
    ? supabase
        .from("workspace_backups")
        .select("created_at")
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false })
        .limit(1)
    : Promise.resolve({ data: [] as { created_at: string }[] });

  const meetingSelect =
    "id, meeting_date, time_slot, category, title, status, participant_ids, collaborator_ids, kim, " +
    "planning_topics(text, position, done_at, participant_ids, collaborator_ids, kim)";
  const [participantTaskIds, meetingsRes0, profile, lastBackupRes] = await Promise.all([
    participantTaskIdsPromise,
    supabase
      .from("planning_meetings")
      /* Gündem BAŞLIKLA BİRLİKTE gelir. Aslı Hanım (2026-09-07): "Biz böylece
         toplantılarda, TOPLANTI ÖNCESİ burada konularımızı göreceğiz… Burada
         bugünkü toplantının konusu neyse burada yazsın görelim. İki konu mu
         var — biri sweatshirt, biri one of a kind mı?" Gömülü ilişki ek tur
         açmaz; başlık zaten çekiliyordu. */
      .select(meetingSelect)
      .eq("workspace_id", workspaceId)
      .gte("meeting_date", todayIso)
      .lte("meeting_date", weekEnd)
      .order("meeting_date", { ascending: true })
      .order("time_slot", { ascending: true })
      .order("position", { ascending: true }),
    // Kabuk aynı satırı zaten çekti — getProfile react/cache'li, ikinci
    // istek gitmez.
    getProfile(user.id),
    lastBackupQuery,
  ]);

  /* `status` kolonu 20240338 ile geldi ve prod'a migration'ı kullanıcı ELLE
     uyguluyor. Kolon yoksa PostgREST bütün sorguyu reddeder — o durumda ana
     sayfa toplantısız açılırdı. Bir kez kolonsuz denenir; takvim her hâlükârda
     görünür. */
  let meetingsRes: { data: unknown; error: { code?: string | null; message?: string | null } | null } = meetingsRes0;
  if (meetingsRes.error && isMissingSchemaError(meetingsRes.error)) {
    meetingsRes = await supabase
      .from("planning_meetings")
      .select(
        "id, meeting_date, time_slot, category, title, participant_ids, collaborator_ids, kim, " +
          "planning_topics(text, position, done_at, participant_ids, collaborator_ids, kim)",
      )
      .eq("workspace_id", workspaceId)
      .gte("meeting_date", todayIso)
      .lte("meeting_date", weekEnd)
      .order("meeting_date", { ascending: true })
      .order("time_slot", { ascending: true })
      .order("position", { ascending: true });
  }

  /* Kaç gün önce yedek alındı? Tablo henüz canlıya taşınmadıysa sorgu hata
     döner ve `data` boş gelir — hatırlatma o durumda da doğru davranır
     ("hiç alınmamış" gibi okunur). */
  const lastBackupIso =
    (lastBackupRes?.data?.[0] as { created_at?: string } | undefined)?.created_at ?? null;
  const backupAgeDays = lastBackupIso
    ? Math.floor(
        (new Date(`${todayIso}T12:00:00`).getTime() - new Date(lastBackupIso).getTime()) / 86_400_000,
      )
    : null;
  const backupDue = isAdmin && (backupAgeDays === null || backupAgeDays >= 7);

  const myTasksQuery = supabase
    .from("tasks")
    .select("id, title, status, priority, due_date")
    .eq("workspace_id", workspaceId)
    .or(
      [
        `assignee_id.eq.${user.id}`,
        `custom_fields->collaborators.cs.["${user.id}"]`,
        ...(participantTaskIds.length > 0 ? [`id.in.(${participantTaskIds.join(",")})`] : []),
      ].join(","),
    )
    .not("status", "in", "(done,archived)")
    .is("deleted_at", null)
    .is("archived_at", null)
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(200);
  if (!isAdmin) myTasksQuery.eq("visibility", "workspace");
  const myTasksRes = await myTasksQuery;

  /* Sorgu patlarsa SESSİZ kalmaz: "işim yok" ile "liste gelmedi" birbirinden
     ayırt edilebilir olmalı. */
  const tasksError = myTasksRes.error
    ? "İşleriniz getirilemedi. Sayfayı yenileyin; sorun sürerse yöneticinize bildirin."
    : null;
  const myTasks = (myTasksRes.data ?? []) as MyTask[];

  /* ZAMAN KOVALARI — sayfanın omurgası. Bir tasarımcı "hangisi bugüne ait?"
     sorusunu tarih okuyarak değil, başlığa bakarak cevaplasın. */
  const dueOf = (t: MyTask) => (t.due_date ? t.due_date.slice(0, 10) : null);
  type Bucket = { key: string; label: string; tone: "danger" | "brand" | "muted"; items: MyTask[] };
  const buckets: Bucket[] = ([
    { key: "late",  label: "Gecikmiş",   tone: "danger", items: myTasks.filter((t) => { const d = dueOf(t); return d !== null && d < todayIso; }) },
    { key: "today", label: "Bugün",      tone: "brand",  items: myTasks.filter((t) => dueOf(t) === todayIso) },
    { key: "week",  label: "Bu hafta",   tone: "muted",  items: myTasks.filter((t) => { const d = dueOf(t); return d !== null && d > todayIso && d <= weekEnd; }) },
    { key: "later", label: "Sonrası",    tone: "muted",  items: myTasks.filter((t) => { const d = dueOf(t); return d !== null && d > weekEnd; }) },
    { key: "undated", label: "Tarihsiz", tone: "muted",  items: myTasks.filter((t) => dueOf(t) === null) },
  ] as Bucket[]).filter((b) => b.items.length > 0);

  // Takvim tablosu migrate edilmemişse sessizce boş kalır — Ana Sayfa çökmez.
  const meetings = (meetingsRes.error ? [] : (meetingsRes.data ?? [])) as HomeMeeting[];

  /* ANA SAYFA SADECE SENİN TOPLANTILARINI YAZAR.
     Sıraç (2026-09-12, üç kez): "Toplantı konusu varsa ve kişi dahil edilmişse
     onda görünsün, diğer türlü bir anlamlı kalmıyor." — "halen öyle."

     İLK İKİ DENEMEM YETMEDİ. Önce yalnız KONU satırını kişiselleştirdim,
     toplantının kendisi herkese listelenmeye devam etti. Sonra toplantıyı da
     süzdüm ama "hiçbirinde adın geçmiyorsa hepsini göster" diye bir YEDEK KURAL
     bıraktım — tam da şikâyet edilen davranış buydu, dahil olmayan kişi yine
     üç toplantıyı görüyordu. Yedek kural kalktı.

     DAHİL SAYILMANIN ÜÇ YOLU var, çünkü ekip katılımcıyı üç ayrı yoldan
     giriyor: toplantının katılımcı/destekçi alanları, herhangi bir KONUNUN
     aynı alanları, ya da serbest metin "Kim" (Aslı'nın takvimindeki "Meral,
     SE" gibi). Üçüne birden bakılmazsa kişileri kısaltmayla yazan toplantılar
     kimsenin ana sayfasında görünmezdi.

     ADIN HİÇBİR YERDE GEÇMİYORSA PANEL BOŞ KALIR ve bunu açıkça yazar. Takvim
     tam listeyi göstermeye devam ediyor, "Günü aç" bağlantısı bir tık ötede —
     bilgi kaybolmuyor, yalnız Ana Sayfa kişisel kalıyor. */
  const viewerName = profile?.full_name ?? null;
  const isMineIds = (ids?: string[] | null) => (ids ?? []).includes(user.id);
  const inMeeting = (m: HomeMeeting) =>
    isMineIds(m.participant_ids) ||
    isMineIds(m.collaborator_ids) ||
    kimMatches(m.kim, viewerName) ||
    (m.planning_topics ?? []).some(
      (t) =>
        isMineIds(t.participant_ids) ||
        isMineIds(t.collaborator_ids) ||
        kimMatches(t.kim, viewerName),
    );
  const shown = meetings.filter(inMeeting);
  /* Gün karşılaştırması HER YERDE `slice(0, 10)` üzerinden. `meeting_date` bir
     DATE kolonu ama satır bazı kurulumlarda saat ekiyle dönebiliyor; eşitlik
     testi o durumda sessizce false kalıyor ve "Bugün" paneli boş açılıyordu.
     `MeetingRow` zaten aynı kırpmayı yapıyor — iki yerde iki kural olmasın. */
  const dayOf = (m: HomeMeeting) => String(m.meeting_date).slice(0, 10);
  const todayMeetings = shown.filter((m) => dayOf(m) === todayIso);
  const laterMeetings = shown.filter((m) => dayOf(m) > todayIso);

  const fullName = viewerName;
  const firstName = fullName?.trim().split(/\s+/)[0] ?? null;

  /* Ana sayfa bir arşiv değil: uzun kuyruklar kesilir, gerisi listeye gider. */
  const CAP = 6;
  const late = buckets.find((b) => b.key === "late")?.items ?? [];
  const today = buckets.find((b) => b.key === "today")?.items ?? [];
  const week = buckets.find((b) => b.key === "week")?.items ?? [];
  const rest = [
    ...(buckets.find((b) => b.key === "later")?.items ?? []),
    ...(buckets.find((b) => b.key === "undated")?.items ?? []),
  ];
  /* "Masanız temiz" EKRANDA NE VARSA ONA BAKAR. Ölçü `meetings` (haftanın
     bütün toplantıları) idi, oysa sayfa yalnız KİŞİNİN toplantılarını yazıyor:
     ekip toplantı doluyken ama bakan kişi hiçbirinde yokken boş ekran yerine
     içi "Bugün katıldığın toplantı yok" + "Bugün teslim edilecek iş yok"
     yazan yarım dolu bir kart açılıyordu — sayfanın yarısı boş duruyordu. */
  const nothingAtAll = !tasksError && myTasks.length === 0 && shown.length === 0;

  /* İkincil kutular TEK listede: hangisinin dolu olduğuna göre ızgaraya
     sırayla dizilirler. Böylece "bu hafta boş" diye sayfanın yarısı
     boşalmaz. Sıra önem sırasıdır: gecikmiş → bu hafta → toplantılar →
     sonrası. */
  const panels: { key: string; node: React.ReactNode }[] = [];
  if (late.length > 0) {
    panels.push({
      key: "late",
      node: (
        /* "Tümü" GERÇEKTEN o kümeyi açar: gecikenler Gecikenler merceğine,
           bu hafta Bu hafta merceğine gider. Üçü de "Bana atananlar"a
           gidiyordu; kullanıcı listede aradığı satırı tekrar süzmek zorunda
           kalıyordu. `person=` süzgeci de eklenir: mercek herkesin işini
           gösterir, kutu ise KİŞİNİN işini gösteriyordu. */
        <Panel title="Gecikmiş" icon={AlertGlyph} hex={HUE.red} tone="danger" href={`/list?view=overdue&person=${user.id}`}>
          <ul className="divide-y divide-hairline">
            {late.slice(0, CAP).map((t) => <TaskRow key={t.id} task={t} overdue />)}
          </ul>
          {late.length > CAP && <MoreLink href={`/list?view=overdue&person=${user.id}`} />}
        </Panel>
      ),
    });
  }
  if (week.length > 0) {
    panels.push({
      key: "week",
      node: (
        <Panel title="Bu hafta" icon={ListGlyph} hex={HUE.teal} href={`/list?view=this-week&person=${user.id}`}>
          <ul className="divide-y divide-hairline">
            {week.slice(0, CAP).map((t) => <TaskRow key={t.id} task={t} />)}
          </ul>
          {week.length > CAP && <MoreLink href={`/list?view=this-week&person=${user.id}`} />}
        </Panel>
      ),
    });
  }
  if (laterMeetings.length > 0) {
    panels.push({
      key: "meetings",
      node: (
        <Panel title="Haftanın kalanı" icon={CalendarGlyph} hex={HUE.red} href={`/planning?week=${todayIso}`}>
          <ul className="space-y-2 pt-1">
            {laterMeetings.slice(0, 8).map((m) => (
              <MeetingRow
                key={m.id}
                meeting={m}
                day={weekdayTr(m.meeting_date)}
                viewerId={user.id}
                viewerName={viewerName}
              />
            ))}
          </ul>
        </Panel>
      ),
    });
  }
  if (rest.length > 0) {
    panels.push({
      key: "rest",
      node: (
        <Panel title="Sonrası" icon={ClockGlyph} hex={HUE.slate} href={`/list?person=${user.id}`}>
          <ul className="divide-y divide-hairline">
            {rest.slice(0, CAP).map((t) => <TaskRow key={t.id} task={t} />)}
          </ul>
          {rest.length > CAP && <MoreLink href={`/list?person=${user.id}`} />}
        </Panel>
      ),
    });
  }

  return (
    <div className="w-full px-4 py-4 sm:px-6 lg:px-8">
      {/* Karşılama */}
      <header className="mb-5">
        <h1 className="text-[22px] font-semibold tracking-tight text-ink sm:text-2xl">
          {greetingFor(hour)}
          {firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-0.5 text-[13px] text-muted sm:text-sm">{longDate}</p>
      </header>

      {/* FOTOĞRAF DAVETİ — yalnız fotoğrafı olmayana. Kişi kendi rozetini
          görüp tek tıkla profiline gider (bkz. PhotoNudge). */}
      {!profile?.avatar_url && (
        <PhotoNudge name={fullName ?? "—"} colorHex={null} />
      )}

      {/* Yedek hatırlatması — tek satır, yalnız zamanı geldiğinde.
          Metin nereye gidileceğini SÖYLER ("Ayarlar → Yedekleme"): Ayarlar
          sekmesi URL'e yazılmadığı için sayfa ilk sekmede açılıyor ve
          "yedek nerede?" sorusu bağlantının ucunda kalıyordu.
          `truncate` KALDIRILDI: telefonda cümlenin yarısı kesiliyordu; satır
          artık sarmalanır ve ok her genişlikte yerinde durur. */}
      {backupDue && (
        <Link
          href="/settings"
          className="group anim-fade mb-4 flex items-center justify-between gap-3 rounded-card border border-hairline bg-surface px-4 py-3 shadow-card transition-shadow duration-150 hover:shadow-card-hover"
        >
          <span className="flex min-w-0 items-center gap-3 text-[13.5px] font-medium text-ink">
            <IconTile icon={CloudGlyph} hex={HUE.orange} size="lg" />
            <span className="min-w-0">
              {backupAgeDays === null
                ? "Sistemin yedeği hiç alınmadı."
                : `Son yedek ${backupAgeDays} gün önce alındı.`}{" "}
              <span className="font-normal text-muted">Ayarlar &rsaquo; Yedekleme&apos;den haftalık yedeği indirin.</span>
            </span>
          </span>
          <ArrowRight size={16} className="shrink-0 self-center text-subtle transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
        </Link>
      )}

      {/* Liste GELMEDİYSE bunu söyle: sessiz boş sayfa "işim yok" gibi
          okunuyordu. */}
      {tasksError && (
        <div
          role="alert"
          className="mb-4 rounded-card border border-danger/30 bg-danger-soft px-4 py-3 text-[13.5px] text-ink"
        >
          {tasksError}
        </div>
      )}

      {nothingAtAll ? (
        <div className="rounded-card border border-dashed border-line bg-surface px-6 py-12 text-center sm:py-14">
          <p className="text-[15px] font-semibold tracking-tight text-ink">Masanız temiz.</p>
          <p className="mx-auto mt-1 max-w-sm text-[13.5px] leading-relaxed text-muted">
            Size atanmış açık bir iş ve bu hafta için planlanmış bir toplantı yok.
            Yeni bir iş atandığında burada görünür.
          </p>
          {/* Boş ekran çıkmaz sokak olmasın: iki gerçek kapı. */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Link
              href="/board"
              className="inline-flex h-9 items-center rounded-control border border-line bg-surface px-3.5 text-[13.5px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-surface-muted pointer-coarse:h-11"
            >
              Pano&apos;ya git
            </Link>
            <Link
              href="/planning"
              className="inline-flex h-9 items-center rounded-control border border-line bg-surface px-3.5 text-[13.5px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-surface-muted pointer-coarse:h-11"
            >
              Calendar&apos;ı aç
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* ── 1. BUGÜN — sayfanın en değerli yeri ────────────────────── */}
          <section className="overflow-hidden rounded-card border border-hairline bg-surface shadow-card">
            <div className="flex items-center justify-between gap-2 border-b border-hairline px-5 py-3">
              <h2 className="flex items-center gap-2.5 text-[16px] font-semibold tracking-tight text-ink">
                <IconTile icon={SunGlyph} hex={HUE.gold} size="sm" />
                Bugün
              </h2>
              <span className="text-[12px] text-subtle">{weekdayTr(todayIso)}</span>
            </div>
            <div className="grid grid-cols-1 divide-y divide-hairline md:grid-cols-2 md:divide-x md:divide-y-0">
              {/* Toplantılar */}
              <div className="min-w-0 p-5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-[14px] font-semibold tracking-tight text-ink">
                    <CalendarGlyph size={18} className="text-[#d82717]" /> Toplantılar
                  </h3>
                  {/* Takvimin BUGÜNÜNE açılır (gün kartı), genel takvime değil.
                      Sıraç (2026-08-30): "Ana sayfaya da burayla ilişkili bir
                      şeyler ekleyelim ki giren kişi anlasın." Ana Sayfa
                      "bugün ne var?" diye soruyor; bağlantı da aynı günü
                      açmalı — kullanıcı haftada kendi gününü aramasın. */}
                  <SeeAll href={`/planning?v=gun&d=${todayIso}`} label="Günü aç" />
                </div>
                {todayMeetings.length === 0 ? (
                  /* "Toplantı yok" DEMİYOR: takvimde toplantı dururken bu yalan
                     olurdu. Panel kişisel, mesaj da öyle. */
                  <p className="text-[13.5px] text-subtle">
                    Bugün katıldığın toplantı yok.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {todayMeetings.map((m) => (
                      <MeetingRow key={m.id} meeting={m} viewerId={user.id} viewerName={viewerName} />
                    ))}
                  </ul>
                )}
              </div>

              {/* Bugün teslim */}
              <div className="min-w-0 p-5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-[14px] font-semibold tracking-tight text-ink">
                    <CheckGlyph size={18} className="text-[#1f8f9c]" /> Teslim edilecek
                  </h3>
                  <SeeAll href={`/list?person=${user.id}`} label="İşlerim" />
                </div>
                {today.length === 0 ? (
                  <p className="text-[13.5px] text-subtle">Bugün teslim edilecek iş yok.</p>
                ) : (
                  <ul className="divide-y divide-hairline">
                    {today.map((t) => (
                      <TaskRow key={t.id} task={t} />
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* ── 2 & 3. Kutular ──────────────────────────────────────────
              Sıraç (2026-08-29): "Ana sayfada neden eşit boyda, hizada değil?
              Sayfa boş gözükmemeli, yarısı boş gözükmemeli."

              Önceden her kademe kendi `lg:grid-cols-2` ızgarasındaydı: o
              kademede tek kutu varsa (bu hafta hiç iş yoksa) sağ yarı bomboş
              kalıyordu. Artık BÜTÜN ikincil kutular tek listede toplanıyor,
              ızgaraya sırayla diziliyor ve TEK kalan kutu satırın tamamını
              kaplıyor — hiçbir satır yarım kalmaz.

              `items-stretch` + `h-full`: yan yana iki kutu farklı sayıda satır
              taşısa da aynı boyda durur. */}
          {panels.length > 0 && (
            <div className={cn("grid items-stretch gap-4", panels.length > 1 && "lg:grid-cols-2")}>
              {panels.map((p, i) => (
                <div
                  key={p.key}
                  className={cn(
                    /* min-w-0 ŞART: ızgara hücresi varsayılan olarak
                       `min-width: auto` taşır, yani içeriğinin min-content
                       genişliğinin altına İNMEZ. Satır başlıkları `truncate`
                       (white-space: nowrap) olduğu için min-content = başlığın
                       tam genişliği; hücre telefonda ekranı aşıyor, başlık ve
                       tarih sağdan kırpılıyordu. html/body'deki `overflow-x:
                       clip` bunu sessizce gizlediği için yatay kaydırma bile
                       görünmüyordu (2026-08-29 mobil taraması). */
                    "h-full min-w-0",
                    // Tek sayıda kutu varsa SONUNCUSU tam genişlik alır.
                    panels.length % 2 === 1 && i === panels.length - 1 && "lg:col-span-2",
                  )}
                >
                  {p.node}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Başlıklı kutu — üç kademenin ortak çerçevesi. */
function Panel({
  title, icon, hex, tone = "muted", href, children,
}: {
  title: string;
  icon: AppIcon;
  hex: string;
  tone?: "danger" | "muted";
  href: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex h-full flex-col overflow-hidden rounded-card border border-hairline bg-surface shadow-card">
      <div className="flex items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <h2
          className={cn(
            "flex items-center gap-2.5 text-[16px] font-semibold tracking-tight",
            tone === "danger" ? "text-danger" : "text-ink",
          )}
        >
          <IconTile icon={icon} hex={hex} size="sm" />
          {title}
        </h2>
        <SeeAll href={href} label="Tümü" />
      </div>
      <div className="flex-1 px-5 py-3">{children}</div>
    </section>
  );
}

/** Tek görev satırı — "isim, iş, tarih." */
function TaskRow({ task, overdue = false }: { task: MyTask; overdue?: boolean }) {
  const due = task.due_date ? task.due_date.slice(0, 10) : null;
  return (
    <li>
      <Link
        href={`/tasks/${task.id}`}
        /* Kart İÇİNDEKİ satır tek kanaldan konuşur: yalnız zemin. Başlık da
           renk değiştirince aynı şey iki kez söyleniyor ve satır üstünde
           duruldukça "tıklanmış" gibi okunuyordu. */
        className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors duration-150 hover:bg-surface-hover"
      >
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink">
          {task.title}
        </span>
        {/* Acil bir DURUM değil, bir uyarı — tek rozet kuralı. */}
        {task.priority === "urgent" && (
          <span className="hidden shrink-0 rounded-md bg-urgent/10 px-1.5 py-0.5 text-[12px] font-medium text-urgent sm:inline">
            Acil
          </span>
        )}
        <span
          className={cn(
            "w-14 shrink-0 text-right text-[12px] tabular-nums",
            overdue ? "font-semibold text-danger" : "text-muted",
          )}
        >
          {due ? shortTrDate(due) : "—"}
        </span>
      </Link>
    </li>
  );
}

/** Kutu başlığındaki ince bağlantı. */
function SeeAll({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      /* tap-target: 19px'lik bir metin bağlantısı parmakla zor tutuluyordu;
         görünüm aynı kalır, hedef kaba işaretçide 40px olur. */
      className="tap-target group inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-brand transition-colors duration-150 hover:text-brand-strong"
    >
      {label}
      <ArrowRight size={12} className="transition-transform duration-150 ease-standard group-hover:translate-x-0.5" />
    </Link>
  );
}

/** Kesilen listenin altındaki devam satırı. */
function MoreLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="mt-1 flex min-h-9 items-center justify-center rounded-lg py-1.5 text-center text-[12.5px] font-medium text-brand transition-colors duration-150 hover:bg-surface-hover pointer-coarse:min-h-11"
    >
      Kalanları listede gör
    </Link>
  );
}

/** Tek toplantı satırı — saat · renk · başlık. "İsim, iş, tarih."
 *  Satırın tamamı o GÜNÜN takvim kartına gider: Ana Sayfa'da bir toplantı
 *  görüp "detayı nerede?" diye aramak gerekmesin. */
/**
 * Ana sayfadaki toplantı satırı — SAAT · BAŞLIK · GÜNDEM.
 *
 * Aslı Hanım (2026-09-07): "Biz böylece toplantılarda, TOPLANTI ÖNCESİ burada
 * konularımızı göreceğiz… Burada bugünkü toplantının konusu neyse burada
 * yazsın görelim. İki konu mu var — biri sweatshirt, biri one of a kind mı?"
 *
 * Konular başlığın ALTINDA tek satırda, "·" ile ayrık durur: sayı değil METİN
 * (sadelik kuralı — "3 konu" bir puandır, konuların adı bir tariftir).
 */
function MeetingRow(
  { meeting, day, viewerId, viewerName }:
  { meeting: HomeMeeting; day?: string; viewerId: string; viewerName: string | null },
) {
  const meta = categoryMeta(meeting.category);
  const iso = String(meeting.meeting_date).slice(0, 10);
  /* GÜNDEM ÖNCE KİŞİSELDİR.
     Sıraç (2026-09-12): "Toplantı konusu varsa ve kişi dahil edilmişse onda
     görünsün; diğer türlü bir anlamlı kalmıyor."

     Ana Sayfa "bugün ne yapacağım?" diye soruyor. Burada toplantının BÜTÜN
     gündemi yazıyordu: on kişilik bir toplantının dokuz konusu, bakan kişiyi
     ilgilendirmeyen dokuz satırdı ve kendi konusu onların arasında kayboluyordu.

     Kural: bakan kişi konulardan birine katılımcı ya da destekçi olarak
     EKLENMİŞSE yalnız KENDİ konuları yazılır. Hiçbirinde yoksa gündemin
     tamamı yazılır — Aslı Hanım'ın (2026-09-07) "toplantı öncesi konularımızı
     göreceğiz" isteği o durumda da karşılansın; bilgi hiç kaybolmuyor. */
  const rows = [...(meeting.planning_topics ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .filter((t) => !!t.text?.trim());
  /* Toplantı seviyesindeki kuralın AYNISI: yapısal alanlar + serbest metin. */
  const isMine = (t: (typeof rows)[number]) =>
    (t.participant_ids ?? []).includes(viewerId) ||
    (t.collaborator_ids ?? []).includes(viewerId) ||
    kimMatches(t.kim, viewerName);
  const mine = rows.filter(isMine);
  const personal = mine.length > 0;
  const agenda = (personal ? mine : rows).map((t) => t.text!.trim());
  /* Yeşil TÜRETİLİR — toplantının bütün konuları bitmişse (Sıraç, 2026-09-10:
     "tamamlanan şey başlık değil konular olmalı"). Kırmızı elle işaretlenir. */
  const filled = (meeting.planning_topics ?? []).filter((t) => (t.text ?? "").trim());
  const done = filled.length > 0 && filled.every((t) => !!t.done_at);
  const missed = meeting.status === "missed";
  return (
    <li>
      <Link
        href={`/planning?v=gun&d=${iso}`}
        className="-mx-2 flex min-h-9 gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] transition-colors duration-150 hover:bg-surface-hover pointer-coarse:min-h-11"
      >
      <span className="w-11 shrink-0 pt-px font-semibold tabular-nums text-ink">
        {meeting.time_slot.slice(0, 5)}
      </span>
      {done ? (
        <CheckCircle2 size={18} strokeWidth={2.5} className="mt-px shrink-0 text-success" aria-label="Tamamlandı" />
      ) : missed ? (
        <XCircle size={18} strokeWidth={2.5} className="mt-px shrink-0 text-danger" aria-label="Aksadı" />
      ) : (
        <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", meta.dot)} />
      )}
      <span className="min-w-0 flex-1">
        {/* Yapılan toplantı yeşil ve üstü çizili — takvimdekiyle aynı dil. */}
        <span className={cn(
          "block truncate",
          done ? "text-success/90" : missed ? "text-danger" : "text-ink",
        )}>
          {meeting.title?.trim() || meta.label}
        </span>
        {agenda.length > 0 && (
          /* Kendi konun KOYU yazılır, başkalarının gündemi sönük. Rozet ya da
             "sana ait" etiketi eklenmedi: ton farkı yeterli ve sadelik kuralı
             kart başına fazladan bir işaret istemiyor. */
          <span
            className={cn(
              "mt-0.5 block truncate text-[12.5px]",
              personal ? "font-medium text-ink" : "text-muted",
            )}
            title={agenda.join(" · ")}
          >
            {agenda.join(" · ")}
          </span>
        )}
      </span>
      {day && <span className="shrink-0 pt-px text-[12px] text-subtle">{day}</span>}
      </Link>
    </li>
  );
}
