import { cn } from "@/lib/utils/cn";
import { badgeGradient } from "@/lib/design/person-colors";
import type { AppIcon } from "./glyphs";

/**
 * SİMGE KUTUSU — bir modülün, kategorinin ya da türün kimliği: dolu renkli
 * köşeli kutu + beyaz iki tonlu simge.
 *
 * Aynı kutu sol menüde, sayfa başlığında, Operation Modules'te, giriş
 * kutucuklarında ve Annual Plan'ın sütun başlıklarında AYNI renk ve AYNI
 * simgeyle durur: kullanıcı bir kez öğrenir, her yerde tanır.
 *
 * KİŞİ YUVARLAK, NESNE KÖŞELİ. Kişi rozeti (PersonAvatar) dairedir; bu kutu
 * hiçbir zaman daire olmaz — ikisi yan yana durunca hangisinin insan olduğu
 * biçiminden okunur.
 */
const SIZES = {
  /** Sol menü, liste satırı. */
  sm: { box: "size-6 rounded-[7px]", glyph: "size-[15px]" },
  /** Sayfa başlığı, tablo sütunu, pencere başlığı. */
  md: { box: "size-8 rounded-[10px]", glyph: "size-5" },
  /** Dizin kartı. */
  lg: { box: "size-11 rounded-[13px]", glyph: "size-[27px]" },
  /** Giriş kutucuğu — telefonda bir kademe küçük. */
  xl: { box: "size-16 rounded-[19px] sm:size-[84px] sm:rounded-[25px]", glyph: "size-9 sm:size-12" },
} as const;

export function IconTile({ icon: Icon, hex, size = "md", className }: {
  icon: AppIcon;
  /** Kimlik rengi; kutunun geçişi bundan türer (bkz. badgeGradient). */
  hex: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const s = SIZES[size];
  const g = badgeGradient(hex);
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center text-white shadow-icon [--glyph-tone:0.55]", s.box, className)}
      style={{ backgroundImage: `linear-gradient(180deg, ${g.from}, ${g.to})` }}
    >
      <Icon className={s.glyph} strokeWidth={2} />
    </span>
  );
}
