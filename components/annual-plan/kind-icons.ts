import { DressGlyph, MailGlyph, MegaphoneGlyph, SocialGlyph, type AppIcon } from "@/components/icons/glyphs";
import type { PlanKind } from "@/lib/year-plan/model";

/** Türün simgesi — sütun başlığı, telefon görünümü, kart ekleme ve kayıt
 *  penceresi aynı simgeyi kullanır; rengi PLAN_KINDS.hex'ten gelir. */
export const KIND_ICONS: Record<PlanKind, AppIcon> = {
  newsletter: MailGlyph,
  sosyal_medya: SocialGlyph,
  kampanya: MegaphoneGlyph,
  koleksiyon: DressGlyph,
};
