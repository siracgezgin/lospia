"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { tr } from "date-fns/locale";
import { CalendarOff, CheckCircle2, Clock, Pencil, Plus, StickyNote, XCircle } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { IconButton } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { categoryMeta } from "@/lib/planning/categories";
import { WEEKDAY_LONG_TR, WEEKDAY_SHORT_TR, type RuntimeBand } from "@/lib/planning/bands";
import { BandEditor } from "./BandEditor";
import { istanbulLabel, AWAY_LABEL, HOME_LABEL } from "@/lib/planning/timezones";
import { KimBadges } from "./KimBadges";
import type { PlanningMeetingWithTopics, PlanningTopic } from "@/types";
import { STRIP_INTERACTIVE } from "./cell-style";

interface Props {
  weekDays: string[];
  byCell: Map<string, PlanningMeetingWithTopics[]>;
  topicRows: Map<string, (PlanningTopic | null)[]>;
  extraSlots: string[];
  memberNames: Record<string, string>;
  /** profiles.id → fotoğraf; kişi rozetleri yuvarlak kart. */
  memberPhotos?: Record<string, string | null>;
  /** Kişi rengi (profiles.id → hex) — baş harf rozetleri kendi renginde. */
  personHex?: Record<string, string>;
  isAdmin: boolean;
  todayIso: string;
  /** `_topicIndex` verilirse düzenleyici YALNIZ o konuyu açar (H1). */
  onOpen: (_iso: string, _slot: string, _dayIndex: number, _topicIndex?: number) => void;
  /** Sol sütun — masaüstündeki ızgarayla AYNI kaynak (20240326). */
  bands: RuntimeBand[];
  /** GÜN ÖLÇEĞİ: tek gün çizilir — hafta seçici gizlenir ve liste masaüstünde
   *  de görünür. Bu bileşen dar ekran için doğdu (lg:hidden) ama gün görünümü
   *  tam olarak aynı şeyi istiyor: bir günün şeritleri alt alta. İkinci bir
   *  kopya yazmak yerine aynı gövde iki yerden kullanılır. */
  singleDay?: boolean;
}

/**
 * Aynı takvimin dar ekran görünümü (lg altı).
 *
 * 7 gün × 4 şerit ızgarası telefonda 1500px genişliğinde bir kaydırma
 * labirentine dönüşüyordu. Burada gün SEÇİLİR, o günün şeritleri alt alta
 * okunur — bilgi aynı, gezinme parmakla mümkün.
 */
export function PlanningDayList({
  weekDays, byCell, topicRows, extraSlots, memberNames, memberPhotos = {}, personHex = {}, isAdmin, todayIso,
  onOpen, bands, singleDay = false,
}: Props) {
  const todayIdx = weekDays.indexOf(todayIso);
  const [dayIdx, setDayIdx] = useState(todayIdx >= 0 ? todayIdx : 0);
  const iso = weekDays[dayIdx] ?? weekDays[0];

  /* ŞERİT DÜZENLEME dar ekranda hiç yoktu: "Saat ekle" ve şeridin kalemi
     yalnız masaüstü ızgarasındaydı (2026-08-29: "Saat ekle nerede?").
     Telefondan bakan biri yeni bir saat açamıyor, var olanın adını ya da
     saatini değiştiremiyordu — oysa şerit haftanın iskeleti.
     `null` kapalı · `"new"` yeni saat · başka bir değer o şeridin SAATİ.
     Kimlik olarak `band.id` KULLANILMAZ: tablo henüz doldurulmamışken kod
     varsayılanlarının hepsinde id `null`'dır ve tek kaleme basınca bütün
     şeritler açılırdı. Saat listede tekildir (masaüstü ızgarası da satır
     anahtarını böyle kuruyor). */
  const [editingBand, setEditingBand] = useState<string | null>(null);

  /* "Büyük gözüksün" (Aslı Hanım üzerinden Nisa, 2026-08-30). Bu gövde telefon
     için doğdu; gün ölçeğinde masaüstünde tek başına duruyor ve aynı ölçüyle
     minicik kalıyordu. Aynı bileşen, bir kademe iri: saat çifti, şerit adı,
     başlık ve konu satırları büyür; hafta/ay/yıl HİÇ ETKİLENMEZ. */
  const big = singleDay;
  const z = {
    slot:    big ? "text-[15px]" : "text-[12px]",
    slotAway:big ? "text-[13px]" : "text-[12px]",
    band:    big ? "text-[13px]" : "text-[12px]",
    title:   big ? "text-[17px]" : "text-[13.5px]",
    /* KONU SATIRI DA BÜYÜR. Yukarıdaki not "başlık ve konu satırları büyür"
       diyordu ama konu satırı 13.5px'e sabitlenmişti: gün kartında 17px'lik
       bir başlığın altına minicik konular diziliyordu — aynı kartın içinde iki
       ayrı ölçek. (Eski `content` anahtarı kaldırıldı; not metni artık
       yazılmıyor, o ölçü hiçbir yerde okunmuyordu.) */
    topic:   big ? "text-[15px]" : "text-[13.5px]",
    topicNo: big ? "text-[13px]" : "text-[12px]",
    topicPad:big ? "px-4 py-2.5" : "px-3 py-2",
    pad:     big ? "px-4 py-3.5" : "px-3 py-2",
    gap:     big ? "space-y-3" : "space-y-2.5",
  };
  /* Saat çevirimi (NY → İstanbul) haftanın ilk gününe göre yapılır —
     masaüstü ızgarasıyla aynı kaynak. */
  const weekRefDay = weekDays[0];

  /* Saatler KRONOLOJİK — masaüstü ızgarasıyla aynı sıra. Şerit dışı saat
     (elle girilmiş 11:11) listenin dibine düşmez, yerine oturur. */
  const slots = [...bands.map((b) => b.slot), ...extraSlots].sort((a, b) => {
    const mins = (v: string) => {
      const m = /^(\d{1,2}):(\d{2})/.exec(v);
      return m ? +m[1] * 60 + +m[2] : 24 * 60 + 1;
    };
    return mins(a) - mins(b);
  });

  /** O günde ÇİZİLECEK saatler. Üyeye boş şerit gösterilmez (düzenleyemez);
   *  yöneticide hepsi durur, çünkü boş şerit onun ekleme yeridir. */
  const hasContent = (slot: string) =>
    (byCell.get(`${iso}|${slot}`) ?? []).some((m) => m.title || m.content)
    || (topicRows.get(`${iso}|${slot}`) ?? []).some(Boolean);
  const visibleSlots = isAdmin ? slots : slots.filter(hasContent);

  return (
    <div className={singleDay ? undefined : "lg:hidden"}>
      {/* Gün seçici — HAFTANIN TAMAMI tek bakışta, yedi sütun.
          Önce yatay kayan bir şeritti (7 × 64px = 484px, 390px'lik telefonu
          aşıyordu): hafta sonu ekranın dışında kalıyor, üstelik SEÇİLİ gün
          kenarda yarım görünüyordu — kullanıcı hangi günde olduğunu görmek
          için kaydırmak zorundaydı. Izgara hem kaydırmayı bitiriyor hem de
          "bu hafta" sorusuna bakışta cevap veriyor. Hücre dar ekranda ~46px,
          dokunma hedefi yüksekliğiyle (52px) rahat kalır. */}
      {!singleDay && (
      <div
        role="tablist"
        aria-label="Haftanın günleri"
        className="mb-3 grid grid-cols-7 gap-1"
      >
        {weekDays.map((d, i) => {
          const active = i === dayIdx;
          const isToday = d === todayIso;
          const hasItems = slots.some((s) => (byCell.get(`${d}|${s}`) ?? []).some((m) => m.title || m.content)
            || (topicRows.get(`${d}|${s}`) ?? []).some(Boolean));
          return (
            <button
              key={d}
              role="tab"
              aria-selected={active}
              aria-current={isToday ? "date" : undefined}
              onClick={() => setDayIdx(i)}
              className={cn(
                "flex min-h-[52px] min-w-0 flex-col items-center justify-center rounded-card border px-0.5 py-1.5 transition-colors duration-150 active:scale-[0.97]",
                active
                  ? "border-brand bg-brand text-white"
                  : isToday
                    ? "border-brand-ring bg-brand-soft/60 text-brand-strong hover:bg-brand-soft"
                    : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
              )}
            >
              <span className="text-[12px] font-semibold uppercase tracking-[0.06em]">
                {WEEKDAY_SHORT_TR[i]}
              </span>
              <span className="text-[13.5px] font-semibold tabular-nums">
                {format(parseISO(d), "d")}
              </span>
              {/* Dolu gün noktası — sayı değil, "burada bir şey var" işareti. */}
              <span
                className={cn("mt-0.5 h-1 w-1 rounded-full", hasItems ? (active ? "bg-white/70" : "bg-brand/60") : "bg-transparent")}
                aria-hidden
              />
            </button>
          );
        })}
      </div>
      )}

      {/* Gün adı TARİHTEN türer, dizinden değil: gün ölçeğinde dizi tek
          elemanlı olduğu için `dayIdx` hep 0'dı ve hangi gün olursa olsun
          "Pazartesi" yazıyordu. WEEKDAY_LONG_TR Pazartesi=0 sıralı. */}
      <p className={cn("mb-2 px-0.5 font-medium text-muted", big ? "mb-3 text-[16px] font-semibold tracking-tight text-ink" : "text-[12.5px]")}>
        {WEEKDAY_LONG_TR[(parseISO(iso).getDay() + 6) % 7]} · {format(parseISO(iso), "d MMMM yyyy", { locale: tr })}
      </p>

      <div className={z.gap}>
        {/* BOŞ GÜN ARTIK KONUŞUR. Üye görünümünde toplantısı olmayan gün
            bomboş bir beyazlıktı: ekranın yüklenmediği mi, o gün gerçekten
            boş mu olduğu anlaşılmıyordu. */}
        {visibleSlots.length === 0 && (
          <EmptyState
            compact
            icon={CalendarOff}
            title="Bu gün için toplantı yok."
            description={isAdmin ? undefined : "Takvimi yöneticiler düzenler."}
            className="rounded-card border border-dashed border-line bg-surface/60"
          />
        )}

        {visibleSlots.map((slot) => {
          const band = bands.find((b) => b.slot === slot);
          const cell = byCell.get(`${iso}|${slot}`) ?? [];
          const meta = categoryMeta(band?.category ?? cell[0]?.category ?? "other");
          const title = cell.map((m) => m.title).filter(Boolean).join(" · ");
          /* Haftalık ızgarayla AYNI kaynak: konuların notu + eskiden
             toplantıya yazılmış metin (20240351). */
          const content = [
            ...cell.flatMap((m) => (m.topics ?? []).map((t) => t.note)),
            ...cell.map((m) => m.content),
          ].filter(Boolean).join("\n");
          const ids = [...new Set(cell.flatMap((m) => m.participant_ids ?? []))];
          /* SONUÇ, masaüstü ızgarasıyla BİREBİR AYNI hesap (bkz. TitleCell).
             Buradaki değer `null` sabitiydi: tik/çarpı hiç çizilmiyor, yeşil
             zemin hiç açılmıyordu. Yani aynı toplantı haftada "tamamlandı"
             görünürken gün kartında nötr duruyordu — iki ekran aynı şeye iki
             farklı cevap veriyordu.
             Yeşil TÜRETİLİR (bütün konular bitmişse), kırmızı elle işaretlenen
             "aksadı" durumudur; konu satırları kendi işaretlerini ayrıca
             taşımaya devam eder. */
          const cellTopics = cell.flatMap((m) => m.topics ?? []).filter((t) => (t.text ?? "").trim());
          const outcome: "done" | "missed" | null =
            cell.some((m) => m.status === "missed")
              ? "missed"
              : cellTopics.length > 0 && cellTopics.every((t) => !!t.done_at)
                ? "done"
                : null;
          const kim = cell.map((m) => m.kim).filter(Boolean).join(", ");
          const collabIds = [...new Set(cell.flatMap((m) => m.collaborator_ids ?? []))];
          const topics = (topicRows.get(`${iso}|${slot}`) ?? []).filter(Boolean) as PlanningTopic[];
          const ist = istanbulLabel(iso, slot);

          if (isAdmin && band && editingBand === slot) {
            return (
              <div key={slot} className="overflow-hidden rounded-card border border-brand-ring bg-surface">
                <BandEditor
                  band={band}
                  refDay={weekRefDay}
                  takenSlots={bands.filter((b) => b.slot !== band.slot).map((b) => b.slot)}
                  onClose={() => setEditingBand(null)}
                />
              </div>
            );
          }

          /* Başlık gövdesi — yöneticide düğme (toplantıyı açar), üyede düz
             kutu. Salt-okur tarafta devre dışı bir düğme çizmek "tıklanabilir
             ama çalışmıyor" hissi veriyordu. */
          const head = (
            <>
              {/* Saat çifti — kayıtlı New York saati ve İstanbul karşılığı
                  (Aslı Hanım, 2026-08-28). */}
              <span className={cn("mt-px shrink-0 rounded-md bg-ink/[0.07] text-center leading-tight", big ? "px-2.5 py-1" : "px-1.5 py-0.5")}>
                {/* Üstteki saat KAYITLI saattir ve New York'undur; etiketsiz
                    bırakılınca altındaki "IST 16:00" ile hangisinin hangisi
                    olduğu karışıyordu (masaüstü ızgarasında ikisi de etiketli).
                    Aynı satır, aynı sözlük: NY üstte, IST altta. */}
                <span className={cn("block font-semibold tabular-nums text-ink/75", z.slot)}>
                  <span className={cn("mr-1 font-semibold uppercase tracking-[0.06em] text-ink/45", z.slotAway)}>{HOME_LABEL}</span>
                  {slot}
                </span>
                {ist && (
                  <span className={cn("block font-medium tabular-nums text-ink/50", z.slotAway)}>
                    <span className="mr-1 uppercase tracking-[0.06em]">{AWAY_LABEL}</span>{ist}
                  </span>
                )}
              </span>
              {outcome === "done" && (
                <CheckCircle2 size={22} strokeWidth={2.5} className="mt-px shrink-0 text-success" aria-label="Tamamlandı" />
              )}
              {outcome === "missed" && (
                <XCircle size={22} strokeWidth={2.5} className="mt-px shrink-0 text-danger" aria-label="Aksadı — sonraki güne eklenmeli" />
              )}
              <span className="min-w-0 flex-1">
                {/* `??` DEĞİL `||`: adı boş bırakılmış bir şerit (ad alanı
                    isteğe bağlı) `??` ile boş dize döndürüyor ve başlığın
                    üstünde BOŞ bir satır bırakıyordu. Aynı dosyadaki kalem
                    düğmesi zaten `||` kullanıyor — iki yerde iki kural vardı. */}
                <span className={cn("block font-semibold uppercase tracking-[0.08em] opacity-70", z.band, meta.title)}>
                  {band?.label || meta.label}
                </span>
                {/* Tamamlanan toplantı YEŞİL + ÜSTÜ ÇİZİLİ — masaüstü
                    ızgarasıyla aynı dil (Sıraç, 2026-09-08). */}
                <span className={cn(
                  "block font-semibold leading-snug tracking-tight",
                  z.title,
                  outcome === "done" ? "text-success/90" : meta.title,
                  outcome === "missed" && "text-danger",
                )}>
                  {title || "—"}
                </span>
                <KimBadges ids={ids} kim={kim} collaboratorIds={collabIds} memberNames={memberNames} memberPhotos={memberPhotos} className="ml-0 mt-1" personHex={personHex} />
                {/* NOT METNİ YAZILMAZ, VARLIĞI SÖYLENİR — haftalık ızgarayla
                    aynı kural (Aslı Hanım, 18.09.2026: "Notları görmek
                    istemiyorum, konunun üzerine tıklarsam şurada görmek
                    istiyorum"). Gün görünümü de takvimin bir yüzü; aynı
                    toplantı burada gündemi açıp orada açmazsa iki ekran iki
                    şey söylemiş olurdu. Not toplantı penceresinde duruyor. */}
                {content && (
                  <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-ink/45" title={content}>
                    <StickyNote size={11} className="shrink-0" aria-hidden />
                    Notu var
                  </span>
                )}
              </span>
            </>
          );
          const headCls = cn(
            "flex w-full items-start gap-2 text-left", z.pad,
            outcome === "done" ? "bg-success/12" : outcome === "missed" ? "bg-danger/8" : meta.cell,
            isAdmin && band && "pr-12",
          );

          return (
            <section
              key={slot}
              className="relative overflow-hidden rounded-card border border-hairline bg-surface"
            >
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => onOpen(iso, slot, dayIdx)}
                  className={cn(headCls, STRIP_INTERACTIVE)}
                >
                  {head}
                </button>
              ) : (
                <div className={headCls}>{head}</div>
              )}

              {/* Şeridi düzenle — toplantı açan gövdeden AYRI bir düğme.
                  İç içe <button> geçersiz HTML'dir, bu yüzden kardeş olarak
                  ve mutlak konumda durur. Yalnız yöneticide çizilir. */}
              {isAdmin && band && (
                <IconButton
                  size="sm"
                  aria-label={`${band.label || meta.label} şeridini düzenle`}
                  title="Şeridi düzenle — ad, saat, renk"
                  onClick={() => setEditingBand(slot)}
                  className="absolute right-1.5 top-1.5 text-ink/50 hover:bg-surface/70"
                >
                  <Pencil size={14} />
                </IconButton>
              )}

              {topics.length > 0 ? (
                <ol className="divide-y divide-hairline">
                  {topics.map((t, i) => {
                    /* KONU SATIRI KENDİ KONUSUNU AÇAR. Aslı Hanım (2026-09-07):
                       "Ama konuya tıklayınca hepsini açıyor. Konuyu açmıyor
                       ki." Masaüstü ızgarasıyla aynı davranış — telefonda da
                       tek konu tek konudur. */
                    const body = (
                      <>
                        <span className={cn("mt-px shrink-0 font-semibold tabular-nums text-subtle", z.topicNo)}>
                          {i + 1}.
                        </span>
                        <span className={cn(
                          "min-w-0 flex-1 leading-snug", z.topic,
                          t.done_at ? "text-success/90 line-through decoration-success/40"
                          : t.missed_at ? "text-danger"
                          : "text-ink/90",
                        )}>
                          {t.text}
                          {t.task_id && (
                            <CheckCircle2 size={12} className="ml-1 inline shrink-0 text-success" aria-label="Göreve atandı" />
                          )}
                          <KimBadges ids={t.participant_ids} kim={t.kim} collaboratorIds={t.collaborator_ids} memberNames={memberNames} memberPhotos={memberPhotos} personHex={personHex} />
                          {/* Yalnız o günden FARKLI teslim tarihi yazılır. */}
                          {t.due_date && t.due_date.slice(0, 10) !== iso && (
                            <span className="ml-1 whitespace-nowrap text-[12px] tabular-nums text-subtle">
                              {format(parseISO(t.due_date), "d MMM", { locale: tr })}
                            </span>
                          )}
                        </span>
                      </>
                    );
                    return (
                      <li key={t.id}>
                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => onOpen(iso, slot, dayIdx, t.position ?? i)}
                            title="Yalnız bu konuyu aç"
                            className={cn("flex w-full items-start gap-2 text-left transition-colors duration-150 hover:bg-surface-hover active:bg-ink/[0.04]", z.topicPad)}
                          >
                            {body}
                          </button>
                        ) : (
                          <div className={cn("flex items-start gap-2", z.topicPad)}>{body}</div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                isAdmin && (
                  <button
                    type="button"
                    onClick={() => onOpen(iso, slot, dayIdx)}
                    className="flex min-h-[40px] w-full items-center justify-center gap-1 border-t border-hairline py-2 text-[12.5px] font-medium text-subtle transition-colors duration-150 hover:bg-surface-hover hover:text-brand"
                  >
                    <Plus size={13} aria-hidden /> Konu ekle
                  </button>
                )
              )}

            </section>
          );
        })}

        {/* SAAT EKLE — listenin sonunda, masaüstü ızgarasındaki düğmenin
            karşılığı. Şerit haftanın iskeletidir; telefondan bakan biri de
            yeni bir saat açabilmeli (2026-08-29: "Saat ekle nerede?"). */}
        {isAdmin && (
          editingBand === "new" ? (
            <div className="overflow-hidden rounded-card border border-brand-ring bg-surface">
              <BandEditor
                band={{ id: null, slot: "13:00", category: "other", label: "", topicRows: 3, columns: [] }}
                refDay={weekRefDay}
                takenSlots={bands.map((b) => b.slot)}
                onClose={() => setEditingBand(null)}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditingBand("new")}
              /* Çerçeveli (ikincil) düğme: hover'da marka rengine geçmez —
                 brand-soft seçili öğenin dili, burada "seçildi" yanılsaması
                 yaratıyordu. Kenar bir kademe koyulaşır, zemin yumuşar. */
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-card border border-dashed border-line bg-surface/60 py-2.5 text-[13px] font-medium text-subtle transition-colors duration-150 hover:border-line-strong hover:bg-surface-muted hover:text-ink"
            >
              <Clock size={14} aria-hidden /> Saat ekle
            </button>
          )
        )}
      </div>
    </div>
  );
}
