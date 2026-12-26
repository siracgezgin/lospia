import {
  DocGlyph, ExternalGlyph, FileGlyph, FilmGlyph, FolderGlyph, GlobeGlyph, ImageGlyph, LinkGlyph, MusicGlyph, NoteGlyph,
  PaletteGlyph, PdfGlyph, TableGlyph, ZipGlyph, type AppIcon,
} from "@/components/icons/glyphs";

/**
 * DOSYA TÜRÜ = GÖRSEL KİMLİK.
 *
 * Sıraç (2026-08-29): "Hepsi aynı duruyor. Sheet anlaşılmıyor, Word
 * anlaşılmıyor… kompozisyon kötü, anlaşılır durmuyor."
 *
 * AF Teamwork'te her şey aynı nötr kartla çiziliyordu: klasör de, yazı da,
 * tablo da, yüklenen PDF de. Drive'ın işi kolaylaştıran tek şeyi budur —
 * ikona bakınca ne olduğunu bilmek. Burası o eşlemenin TEK kaynağı: ikon +
 * renk + insan diliyle tür adı.
 *
 * Renkler kişi paletinden (lib/design/person-colors.ts) geliyor ki uygulama
 * tek renk ailesinde kalsın.
 */

export type FileKind = {
  icon: AppIcon;
  /** Kart kimlik rengi. */
  hex: string;
  /** Kartın alt satırında görünen tür adı. */
  label: string;
};

export const KIND_FOLDER: FileKind = { icon: FolderGlyph, hex: "#c08921", label: "Klasör" };
export const KIND_DOC: FileKind = { icon: DocGlyph, hex: "#1f63cb", label: "Yazı" };
export const KIND_SHEET: FileKind = { icon: TableGlyph, hex: "#1e713d", label: "Tablo" };

/** MIME (ya da dosya adı uzantısı) → kimlik. */
export function fileKindOf(mime: string | null | undefined, name: string | null | undefined): FileKind {
  const m = (mime ?? "").toLowerCase();
  const ext = (name ?? "").toLowerCase().split(".").pop() ?? "";

  if (m.startsWith("image/")) return { icon: ImageGlyph, hex: "#7a3bed", label: "Görsel" };
  if (m.startsWith("video/")) return { icon: FilmGlyph, hex: "#ce2a93", label: "Video" };
  if (m.startsWith("audio/")) return { icon: MusicGlyph, hex: "#ce2a93", label: "Ses" };
  if (m === "application/pdf" || ext === "pdf") return { icon: PdfGlyph, hex: "#d82717", label: "PDF" };

  if (["doc", "docx", "odt", "rtf"].includes(ext)) return { icon: DocGlyph, hex: "#1f63cb", label: "Word" };
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return { icon: TableGlyph, hex: "#1e713d", label: "Excel" };
  if (["ppt", "pptx", "key", "odp"].includes(ext)) return { icon: PdfGlyph, hex: "#dc751f", label: "Sunum" };
  if (["md", "markdown"].includes(ext)) return { icon: DocGlyph, hex: "#5a6e8b", label: "Markdown" };
  if (["txt", "log"].includes(ext)) return { icon: DocGlyph, hex: "#5a6e8b", label: "Metin" };
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return { icon: ZipGlyph, hex: "#766b16", label: "Arşiv" };

  return { icon: FileGlyph, hex: "#5a6e8b", label: ext ? ext.toUpperCase() : "Dosya" };
}

/** Dış bağlantı türü → kimlik. Drive/Canva/Figma… hepsi kendi rengiyle. */
export function linkKindOf(documentType: string | null | undefined): FileKind {
  switch (documentType) {
    /* Drive BAĞLANTISI klasör ikonuyla çiziliyordu: listede gerçek klasörle
       birebir aynı görünüyor, tıklayınca dışarı çıkıyordu (Sıraç, 2026-08-30:
       "drive'a tıklıyorum linke gidiyor ama ikonu dosya olarak kalmış").
       İkon nereye götürdüğünü söylemeli — dış bağlantı. */
    case "drive_link":   return { icon: ExternalGlyph, hex: "#1e713d", label: "Drive bağlantısı" };
    case "google_doc":   return { icon: DocGlyph, hex: "#1f63cb", label: "Google Doküman" };
    case "google_sheet": return { icon: TableGlyph, hex: "#1e713d", label: "Google E-Tablo" };
    case "canva":        return { icon: PaletteGlyph, hex: "#2b95a2", label: "Canva" };
    case "figma":        return { icon: PaletteGlyph, hex: "#7a3bed", label: "Figma" };
    case "pdf_link":     return { icon: PdfGlyph, hex: "#d82717", label: "PDF bağlantısı" };
    case "word_link":    return { icon: DocGlyph, hex: "#1f63cb", label: "Word bağlantısı" };
    case "excel_link":   return { icon: TableGlyph, hex: "#1e713d", label: "Excel bağlantısı" };
    case "website":      return { icon: GlobeGlyph, hex: "#0077a5", label: "Web sayfası" };
    case "internal_note": return { icon: NoteGlyph, hex: "#c08921", label: "Dahili not" };
    /* "Diğer dosyalar" ile aynı kurşuniydi — iki kutu yan yana ayırt
       edilmiyordu (Sıraç, 26.12.2026: "ayırt edilebilir olsun renkler"). */
    default:             return { icon: LinkGlyph, hex: "#1f8f9c", label: "Bağlantı" };
  }
}

/** 1536000 → "1,5 MB" */
export function humanSize(bytes: number | null | undefined): string {
  if (!bytes) return "";
  const mb = bytes / 1024 / 1024;
  if (mb >= 1) return `${mb.toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
