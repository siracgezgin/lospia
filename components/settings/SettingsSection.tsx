import { IconTile } from "@/components/icons/IconTile";
import type { AppIcon } from "@/components/icons/glyphs";

/**
 * Ayarlar bölümü — TEK yüzey biçimi.
 *
 * SUNUCU bileşeni (bilerek "use client" yok): hiç etkileşimi yok ve istemci
 * sınırından geçen çocuklar RSC yükünde diziye dönüşüp React'in anahtar
 * denetimine takılıyordu ("Each child in a list should have a unique key").
 * Sunucuda kalınca çocuklar JSX'in doğal statik listesi olarak derleniyor.
 *
 * Sayfada iki ayrı düzen vardı: bazı bölümlerin başlığı kartın dışında,
 * bazıları içindeydi. Aynı sayfada iki görsel sistem, "dağınık" hissinin
 * yarısıydı.
 *
 * Katman sırası: zemin → BU YÜZEY → ince çizgi → içerik. Bölümün içindeki
 * listeler ve formlar ayrıca kart olmaz (kart içinde kart yok); satırlar
 * ince çizgiyle, açılır formlar yumuşak dolguyla ayrılır.
 */
export function SettingsSection({
  title, icon, hex, description, aside, children,
}: {
  title: string;
  /** Bölümün simgesi — Ayarlar uzun bir sayfa; göz bölümü simgeden bulur. */
  icon: AppIcon;
  hex: string;
  description?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-card border border-hairline bg-surface p-5 shadow-card sm:p-6">
      {/* SARMALAMAZ: `flex-wrap` ile sayaç dar kolonda alt satıra düşüp sola
          yapışıyordu. Metin bloğu daralır (min-w-0 flex-1), sayaç sağda kalır. */}
      <div className="mb-4 flex items-start justify-between gap-3">
        <IconTile icon={icon} hex={hex} className="size-9 rounded-[11px]" />
        <div className="min-w-0 flex-1 self-center">
          <h2 className="text-[16px] font-semibold tracking-tight text-ink">{title}</h2>
          {/* GENİŞLİK KAPAĞI YOK: `max-w-prose` (65ch ≈ 520px) açıklamayı kartın
              yarısı kadar bir yere sıkıştırıyordu; tek satıra rahat sığan cümle
              ikinci satıra düşüyordu (Sıraç, 2026-09-06). Tam genişlik kuralı —
              okunurluk sınırı zaten kartın kendi genişliği. */}
          {description && (
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{description}</p>
          )}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Bölüm başlığının yanındaki sayaç — listeyi TARİF eder (kaç kişi, kaç
 *  sezon); kimseyi puanlamaz. Sadelik kuralının serbest bıraktığı tek sayı. */
export function CountChip({ n, birim }: { n: number; birim: string }) {
  return (
    <span className="shrink-0 rounded-full bg-surface-sunken px-2.5 py-1 text-[12px] tabular-nums text-muted">
      {n} {birim}
    </span>
  );
}
