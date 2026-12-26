"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  FolderPlus, Upload, Trash2, Loader2, Download, ChevronLeft, ChevronRight, Home,
  Lock, Users, Pencil, Plus, FileText, Table2, Link2 as LinkIcon,
  List as ListIcon, LayoutGrid, Check, X, MoreHorizontal, FolderOpen,
  Search, FolderInput, Eye, Folder as FolderIcon, AlertCircle, SearchX, Send, Mail,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useAnchoredMenu } from "@/lib/utils/use-anchored-menu";
import { useConfirm } from "@/components/ui/useConfirm";
import { Button, IconButton } from "@/components/ui/Button";
import { Field, SelectInput, TextArea, TextInput } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/EmptyState";
import { Overlay } from "@/components/ui/Overlay";
import { PersonAvatar } from "@/components/ui/PersonAvatar";
import { personTone } from "@/lib/design/person-colors";
import { Tile, TileGrid } from "@/components/ui/TileGrid";
import { getModuleEntry } from "@/lib/modules/registry";
import { SortHeader } from "@/components/ui/SortHeader";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { MemberMultiSelect, type Member } from "@/components/planning/MemberMultiSelect";
import {
  KIND_FOLDER, KIND_DOC, KIND_SHEET, fileKindOf, linkKindOf, humanSize,
  type FileKind,
} from "@/lib/office/file-kind";
import {
  saveFolder, deleteFolder, prepareDocumentUpload, registerDocumentFile, moveDocument,
  getDocumentDownloadUrl, deleteDocumentFile, sendDocumentByEmail,
  importUploadedSheet, importUploadedDoc,
  type ShareItemType,
} from "@/lib/actions/document-files";
/* Dosyanın baytları Server Action'dan GEÇMİYOR (bkz. prepareDocumentUpload):
   tarayıcı kendi oturumuyla doğrudan Storage'a yazıyor, RLS aynen devrede. */
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";
import { shrinkForUpload } from "@/lib/utils/shrink-upload";
import { createTeamworkDoc, deleteOperationDocument, setOperationDocumentVisibility } from "@/lib/actions/documents";
import {
  createSheetInFolder, deleteOperationSpreadsheet, renameOperationSpreadsheet,
  setOperationSpreadsheetVisibility,
} from "@/lib/actions/sheets";

export type DocFolder = {
  id: string;
  parent_id: string | null;
  name: string;
  visibility: "all" | "admin";
  section?: "teamwork" | "library";
  created_by?: string | null;
  created_at?: string | null;
};

export type DocItem = {
  id: string;
  title: string;
  folder_id: string | null;
  preview: string;
  created_by: string | null;
  updated_at: string;
  /** "all" = tüm üyeler görür · "admin" = yalnız yönetici (20240334). */
  visibility?: "all" | "admin";
};

export type SheetItem = {
  id: string;
  title: string;
  folder_id: string | null;
  created_by: string | null;
  updated_at: string;
  visibility?: "all" | "admin";
};

export type LinkItem = {
  id: string;
  title: string;
  folder_id: string | null;
  url: string | null;
  document_type: string;
  updated_at: string;
  /* Bağlantıyı EKLEYEN kişi. Uzun süre taşınmıyordu ve bunun iki görünür
     sonucu vardı: (1) üye kendi eklediği bağlantıyı düzenleyip silemiyordu —
     ⋯ menüsü boş çıkıyordu, (2) "Sahibi" sütunu bağlantı satırlarında hep
     "—" yazıyordu. */
  created_by?: string | null;
  /** Görünürlük — menüdeki satırın doğru yönü göstermesi için. */
  visibility?: "all" | "admin";
};

export type DocFile = {
  id: string;
  title: string;
  folder_id: string | null;
  file_name: string | null;
  file_size: number | null;
  file_mime: string | null;
  created_by: string | null;
  created_at: string;
  visibility?: "all" | "admin";
  /** Görsel dosyalar için imzalı önizleme adresi (sunucuda üretilir). */
  thumbUrl?: string | null;
};

/** Öğenin cinsi — süzgeç ve menü kuralları buna bakar. */
type ItemType = "folder" | "doc" | "sheet" | "link" | "file";

/** Izgara ve listenin ORTAK biçimi — her tür buna indirgenir. */
type DriveItem = {
  key: string;
  /** Aksiyon meşguliyetini eşlemek için kaydın kendi kimliği. */
  id: string;
  type: ItemType;
  kind: FileKind;
  name: string;
  /** Kartın/satırın ikinci satırı için ek not (klasörde "3 öğe"). */
  note?: string;
  ownerId: string | null;
  date: string | null;
  size?: number | null;
  thumbUrl?: string | null;
  href?: string;
  external?: boolean;
  onOpen?: () => void;
  /** Bulunduğu klasör — "Taşı" penceresinde bulunduğu yer işaretlenir. */
  parentId: string | null;
  /** Arama sonucunda öğenin yolu ("AF Teamwork / Sözleşmeler"). */
  path?: string;
  /** Yerinde önizlenebilir mi (görsel · PDF)? */
  previewable?: boolean;
  /** Tıklanınca uygulamanın kendi düzenleyicisinde açılan YÜKLENMİŞ dosya —
   *  ilk açılışta bir tablo/yazı kaydına aktarılır. ⋯ menüsü bu eylemi ADIYLA
   *  yazar ki tıklamanın ne yapacağı tıklamadan ÖNCE bilinsin. */
  opensAs?: "sheet" | "doc";
  /** Yalnız yöneticiye açık — kartta kilit simgesiyle gösterilir. */
  restricted?: boolean;
  folder?: DocFolder;
};

/* ── TÜR KUTULARI ─────────────────────────────────────────────────────────
   "Excel yazılı kutu olsun, içine girince excel dosyaları olsun… resimler için
   de ayrı bir bölüm. Her şey kendi yerinde olsun." (Aslı Hanım, 2026-09-07)

   `image` ayrı bir ItemType DEĞİL, yüklenen dosyanın bir türüdür; bu yüzden
   kutu üyeliği ItemType'a değil aşağıdaki `match` fonksiyonuna bakar. */
export type BucketKey = "sheet" | "doc" | "image" | "file" | "link";

/**
 * BİR ÖĞE HANGİ KUTUYA AİT — TEK KURAL.
 *
 * Sıraç (2026-09-16), Kısmet'in mesajını aktararak: "AFCOM excelimizi
 * operasyon sistemine yüklemeye çalışıyorum ama birkaç yöntem denedim
 * başarısız oldum."
 *
 * SEBEBİ BU FONKSİYONUN ESKİ HÂLİYDİ. Kutu üyeliği DEPOLAMA TÜRÜNE bakıyordu:
 * "Excel" kutusu yalnız sistemin kendi tablolarını (`type === "sheet"`)
 * topluyordu. Yüklenen bir .xlsx ise `type === "file"` olduğu için "Dosyalar"
 * kutusuna düşüyordu. Yani "Excel" yazan kutu, kullanıcının Excel dosyasını
 * İÇERMİYORDU; Kısmet doğru yere bakıp yanlış sonuç alıyordu.
 *
 * Artık ölçüt TÜR ETİKETİ: `fileKindOf` bir .xlsx'e zaten "Excel", bir .docx'e
 * "Word" diyor — listedeki ikon da oradan geliyor. Kutu da aynı kaynağı
 * kullanınca "Excel" kutusunda hem sistemin tabloları hem yüklenmiş Excel
 * dosyaları yan yana durur; kutunun adı ne vaat ediyorsa o çıkar.
 *
 * Aslı Hanım (2026-09-07) zaten bunu istemişti: "AF Teamwork'e girdim, orada
 * EXCEL YAZILI KUTU olsun; içine girince excel dosyaları olsun."
 */
export function bucketOfKind(type: DriveItem["type"], kindLabel: string): BucketKey | null {
  if (type === "folder") return null;
  if (type === "link") return "link";
  if (type === "sheet") return "sheet";
  if (type === "doc") return "doc";
  // type === "file" — yüklenen dosya. Etiketi nereye aitse oraya.
  if (kindLabel === "Görsel") return "image";
  if (kindLabel === "Excel") return "sheet";
  if (kindLabel === "Word") return "doc";
  return "file";
}

/* "Dosyalar" bir ÜST KÜME adıydı ama artık-kalan kutusunu adlandırıyordu:
   Excel'ini nereye koyacağını arayan kişi haklı olarak oraya bakıyordu. Kutu
   adı kapsamını söylemeli — içinde PDF, sunum ve sınıflanmayan yüklemeler var.

   `unit` sayacın kelimesidir. Beş kutuda da "N dosya" yazıyordu; "Bağlantılar ·
   4 dosya" ekranda YANLIŞ bir cümledir. */
const BUCKETS: {
  key: BucketKey;
  label: string;
  hint: string;
  /** Sayacın adı — "3 tablo", "4 bağlantı". */
  unit: string;
  match: (_i: DriveItem) => boolean;
}[] = [
  { key: "sheet", label: "Excel", hint: "Tablolar ve yüklenen Excel dosyaları", unit: "tablo", match: (i) => bucketOfKind(i.type, i.kind.label) === "sheet" },
  { key: "doc", label: "Word", hint: "Yazılar ve yüklenen Word dosyaları", unit: "yazı", match: (i) => bucketOfKind(i.type, i.kind.label) === "doc" },
  { key: "image", label: "Görseller", hint: "Fotoğraf ve çizimler", unit: "görsel", match: (i) => bucketOfKind(i.type, i.kind.label) === "image" },
  { key: "file", label: "Diğer dosyalar", hint: "PDF, sunum ve diğer yüklemeler", unit: "dosya", match: (i) => bucketOfKind(i.type, i.kind.label) === "file" },
  { key: "link", label: "Bağlantılar", hint: "Drive, Canva, Figma…", unit: "bağlantı", match: (i) => bucketOfKind(i.type, i.kind.label) === "link" },
];

const BUCKET_BY_KEY = new Map(BUCKETS.map((b) => [b.key, b]));

const NEWSLETTER = getModuleEntry("newsletter");

/* Kutu kimliği (ikon + renk) LİSTEDEKİ SİMGELERLE AYNI KAYNAKTAN gelir
   (lib/office/file-kind.ts). Kutuya elle renk yazsaydık "Excel" kutusu yeşil,
   içindeki tablo simgesi başka bir yeşil olurdu. */
const BUCKET_IDENTITY: Record<BucketKey, { icon: LucideIcon; hex: string }> = {
  sheet: { icon: KIND_SHEET.icon, hex: KIND_SHEET.hex },
  doc: { icon: KIND_DOC.icon, hex: KIND_DOC.hex },
  image: { icon: fileKindOf("image/png", "a.png").icon, hex: fileKindOf("image/png", "a.png").hex },
  file: { icon: fileKindOf(null, "a.bin").icon, hex: fileKindOf(null, "a.bin").hex },
  link: { icon: linkKindOf(null).icon, hex: linkKindOf(null).hex },
};

/** ⋯ menüsünün bir satırı. */
type MenuAction = {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
};

/** Yükleme kuyruğunun durumu — ilerleme, iptal ve dosya başına hata. */
type UploadState = {
  total: number;
  done: number;
  name: string;
  errors: string[];
  finished: boolean;
};

/** Yerinde önizleme penceresi. */
type PreviewState = {
  id: string;
  name: string;
  mode: "image" | "pdf";
  url: string | null;
  loading: boolean;
  error: string | null;
  /** Süresi dolmuş imza BİR KEZ tazelenir; ikinci hatada döngüye girmesin. */
  resigned?: boolean;
};

/* DOSYA BOYUTU TAVANI YOK (03.10.2026, Sıraç: "sınırı kaldıralım").
   Burada bir sayı tutmuyoruz: baytlar tarayıcıdan doğrudan Storage'a gidiyor,
   yani tek gerçek tavan Supabase'in proje ayarındaki değer. İstemciye ikinci
   bir sayı yazmak, bu oturumda üç kez yaşadığımız tuzağı kurardı — birbirinden
   habersiz iki sınır, arada sessizce reddedilen bir aralık. Depo reddederse
   `uploadErrorText` bunu Türkçe söyler. */

/**
 * YÜKLEME BAYRAĞI HAKKINDA (2026-09-05).
 *
 * `NEXT_PUBLIC_FEATURE_UPLOADS_ENABLED` GÖREV EKLERİNİ kapatır
 * (modules/uploads) — AF Teamwork'ün dosya katmanını DEĞİL. Buradaki yükleme
 * kendi sunucu aksiyonuna ve kendi özel `documents` bucket'ına dayanır
 * (20240312), bayraktan bağımsız çalışır. Bu yüzden "Yükle" düğmesi bayrağa
 * bakmaz: bayrak kapalıyken de ölü değildir. Kapatılırsa modülün ana işlevi
 * (Drive) çalışmaz hâle gelirdi.
 */

/* ARAÇ ÇUBUĞUNUN RENKLERİ — hiçbiri elle yazılmaz, hepsi tür kimliğinden
   türetilir (lib/office/file-kind.ts). Klasör · Yazı · Tablo kendi
   sabitlerinden; "Bağlantı" genel bağlantı kimliğinden; "Yükle" ise yüklenen
   dosyaların görsel kimliğinden — böylece listedeki ikonla araç çubuğundaki
   düğme AYNI rengi taşır ve renk tek yerden değişir. */
const LINK_HEX = linkKindOf(null).hex;
const UPLOAD_HEX = fileKindOf("image/png", null).hex;

/**
 * TÜR SÜZGECİ — KUTULARIN SÖZLÜĞÜ, KUTULARIN ÖLÇÜTÜ.
 *
 * Süzgeçte "Yazı (Word)" yazıyordu ama ölçütü `i.type === "doc"` idi: yüklenen
 * bir .docx'in `type`'ı `"file"` olduğu için, parantezinde "(Word)" vaat eden
 * seçenek tam da WORD DOSYALARINI ELİYORDU. "Tablo (Excel)" aynı şekilde
 * .xlsx'leri gizliyordu. Aynı anda ekranda dört ayrı ad dolaşıyordu: kutu
 * "Word", tür sütunu "Yazı", düğme "Yeni yazı", süzgeç "Yazı (Word)".
 *
 * Artık seçenekler KUTU tanımından türer (tek terminoloji) ve süzgeç de
 * kutunun ölçütünü — `bucketOfKind` — kullanır. "Word" süzgeci hem uygulamada
 * yazılan yazıyı hem yüklenmiş .docx'i gösterir; kutuya girince görülen ne ise
 * süzgeçte kalan da odur.
 */
type FilterKey = "all" | "folder" | BucketKey;

const TYPE_FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "Tüm türler" },
  { key: "folder", label: "Klasör" },
  ...BUCKETS.map((b) => ({ key: b.key as FilterKey, label: b.label })),
];

/** Yüklenen dosya bir HESAP TABLOSU mu? Uzantıya da bakılır: bazı tarayıcılar
 *  .xlsx'i `application/octet-stream` diye yolluyor ve yalnız MIME'a güvenen
 *  kural o dosyaları kaçırırdı. */
function isSpreadsheetFile(mime: string | null, name: string | null): boolean {
  const m = (mime ?? "").toLowerCase();
  const n = (name ?? "").toLowerCase();
  /* ESKİ .xls AKTARILAMIYOR — o yüzden AÇILMAYA HİÇ KALKIŞILMAZ. Tarayıcı bir
     .xls'e `application/vnd.ms-excel` diyor, bu da dosyayı aktarım yoluna
     sokuyordu; sunucu "Dosyayı .xlsx olarak kaydedip yeniden yükleyin" diye
     reddediyor ve kullanıcı dosyayı BOZUK sanıyordu. Ada bakıp yolu kapatınca
     tıklama doğal olarak indirmeye düşer, dosya Excel'de açılır.
     Word tarafında doğrusu zaten yapılmış: `isWordFile` `application/msword`u
     kasıtlı olarak listelemiyor, .doc bu yüzden indirmeye düşüyor. */
  if (n.endsWith(".xls")) return false;
  return (
    m.includes("spreadsheetml") || m === "application/vnd.ms-excel" || m === "text/csv" ||
    n.endsWith(".xlsx") || n.endsWith(".xlsm") || n.endsWith(".csv")
  );
}

/** Yüklenen dosya bir WORD belgesi mi? Excel'deki gibi uzantıya da bakılır. */
function isWordFile(mime: string | null, name: string | null): boolean {
  const m = (mime ?? "").toLowerCase();
  const n = (name ?? "").toLowerCase();
  return m.includes("wordprocessingml") || n.endsWith(".docx");
}

/**
 * DEPO HATASI → TÜRKÇE.
 *
 * Baytlar tarayıcıdan DOĞRUDAN Storage'a gidiyor (Vercel'in 4,5 MB'lık gövde
 * sınırı yüzünden); dolayısıyla hata da doğrudan `@supabase/storage-js`ten
 * geliyor ve sunucudaki `toActionErrorMessage` bu yolda devrede değil. Panelde
 * "Failed to fetch", "HTTP 504 error", "Invalid JWT" gibi ham İngilizce
 * cümleler çıkıyordu: kullanıcı ne olduğunu da ne yapacağını da bilmiyordu.
 *
 * Tanımadığımız hatayı GİZLEMİYORUZ — ne yapılacağını söyleyen cümlenin
 * arkasına olduğu gibi ekliyoruz; yoksa destek isteyen kişinin elinde hiçbir
 * iz kalmaz. Dönen metin "dosya.xlsx: …" satırının devamı olarak okunur.
 */
function uploadErrorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (!raw.trim()) return "yüklenemedi.";
  const m = raw.toLowerCase();
  if (m.includes("failed to fetch") || m.includes("networkerror") || m.includes("load failed") || m.includes("network request failed"))
    return "bağlantı koptu, yüklenemedi. Tekrar deneyin.";
  if (m.includes("abort")) return "yükleme yarıda kesildi. Tekrar deneyin.";
  /* Sayı YAZILMAZ: tavan artık Supabase'in proje ayarında ve buradan
     görünmüyor. Sabit bir sayı yazmak, ayar değiştiğinde yalan söylerdi. */
  if (m.includes("exceeded the maximum allowed size") || m.includes("payload too large") || m.includes("413"))
    return "depo bu dosyayı kabul etmedi: boyut tavanını aşıyor.";
  if (m.includes("row-level security") || m.includes("unauthorized") || m.includes("403"))
    return "bu klasöre yükleme yetkiniz yok.";
  if (m.includes("jwt") || m.includes("401")) return "oturumunuzun süresi dolmuş. Sayfayı yenileyip tekrar deneyin.";
  if (m.includes("already exists") || m.includes("duplicate")) return "aynı adla bir dosya zaten var. Adını değiştirip tekrar deneyin.";
  if (m.includes("timeout") || m.includes("timed out") || /\b5\d\d\b/.test(raw))
    return "depo şu an yanıt vermiyor, birkaç dakika sonra tekrar deneyin.";
  return `yüklenemedi (${raw}).`;
}

/** Türkçe liste: "klasör, yazı ya da tablo". Boş durum metni ekrandaki
 *  düğmelerden türetildiği için sayı önceden bilinmiyor. */
function joinTr(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} ya da ${parts[parts.length - 1]}`;
}

/** Dosya PENCEREDE açılabiliyor mu? Yalnız görsel ve PDF — onlarda
 *  düzenlenecek bir şey yok, bakmak yeterli. Tablo pencereye HİÇ uğramaz,
 *  doğrudan tam ekran düzenleyiciye gider (bkz. onOpen). */
function previewModeOf(mime: string | null, name: string | null): "image" | "pdf" | null {
  const m = (mime ?? "").toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m === "application/pdf") return "pdf";
  if ((name ?? "").toLowerCase().endsWith(".pdf")) return "pdf";
  return null;
}

/** İndirme — imzalı adrese `download` parametresi eklenir ki tarayıcı dosyayı
 *  yeni sekmede AÇMAK yerine kaydetsin. `window.open` bekleme sonrası çağrılınca
 *  Safari'de açılır pencere engelleyicisine takılıyordu. */
function saveAs(url: string, name: string) {
  let href = url;
  try {
    const u = new URL(url);
    u.searchParams.set("download", name);
    href = u.toString();
  } catch {
    /* Adres çözümlenemezse ham hâliyle denenir. */
  }
  const a = document.createElement("a");
  a.href = href;
  a.rel = "noopener";
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Bırakılan şeyi ayıklar: KLASÖR bırakıldığında tarayıcı boyutu 0 olan sahte
 * bir File verir; eskiden bu "dosya boş, atlandı" diye geçiyordu ve kullanıcı
 * neden olmadığını anlamıyordu. Klasörler ayrı toplanır, adlarıyla söylenir.
 *
 * `getAsFile()` SENKRON çağrılmalı: ilk `await`ten sonra DataTransfer boşalır.
 */
function splitDropped(dt: DataTransfer): { files: File[]; folderNames: string[] } {
  const files: File[] = [];
  const folderNames: string[] = [];
  const items: DataTransferItem[] = dt.items ? Array.from(dt.items) : [];
  const canInspect = items.length > 0 && typeof items[0].webkitGetAsEntry === "function";
  if (!canInspect) return { files: dt.files ? Array.from(dt.files) : [], folderNames };
  for (const item of items) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry();
    const file = item.getAsFile();
    if (entry?.isDirectory) {
      folderNames.push(entry.name);
      continue;
    }
    if (file) files.push(file);
  }
  return { files, folderNames };
}

/**
 * SAĞ TIK = ⋯ MENÜSÜ. Drive'da beklenen hareket sağ tıklamaktır; telefonda
 * ise sağ tık yoktur, karşılığı satırın/kartın ⋯ düğmesidir. İkisi de AYNI
 * menüyü açsın diye sağ tık o düğmeye basar — ayrı bir menü kopyası yok.
 * Menüsü olmayan öğede tarayıcının kendi menüsü kalır.
 */
function openMenuOnContext(e: React.MouseEvent<HTMLElement>) {
  /* BAĞLANTININ ÜSTÜNDE tarayıcının kendi menüsü kalır: yazı ve tablo satırları
     birer <a>'dır, "bağlantıyı yeni sekmede aç" elinden alınmamalı. Menü
     satırın boşluğuna, ikona ya da ⋯ düğmesine sağ tıklayınca açılır. */
  if ((e.target as HTMLElement | null)?.closest("a")) return;
  const btn = e.currentTarget.querySelector<HTMLButtonElement>("[data-drive-menu] button");
  if (!btn || btn.disabled) return;
  e.preventDefault();
  btn.click();
}

interface Props {
  folders: DocFolder[];
  files: DocFile[];
  docs?: DocItem[];
  sheets?: SheetItem[];
  /** Dış bağlantılar (Drive, Canva, Figma…) — artık ayrı bölüm değil, klasörün
   *  içinde bir öğe (2026-08-29). */
  links?: LinkItem[];
  memberNames: Record<string, string>;
  /** profiles.id → fotoğraf; klasör kartındaki "kim oluşturdu" rozeti için. */
  memberAvatars?: Record<string, string | null>;
  /** Oturumdaki kişi — KENDİ eklediğini yönetebilsin diye (20240334). */
  currentUserId?: string | null;
  isAdmin: boolean;
  rootLabel?: string;
  /** Araç çubuğunun başına konur (ör. "← Geri"). Ayrı bir satır açmamak için:
   *  kökteyken kırıntı yolu boş kalıyor ve tek başına bir ev simgesi satırı
   *  duruyordu (2026-08-29: "şu gereksiz ikon boşluk ne öyle"). */
  /** Bağlantı formunu açar; formu sayfa sahibi (DocumentsView) yönetir. */
  onNewLink?: (_folderId: string | null) => void;
  onEditLink?: (_id: string) => void;
}

/**
 * AF Teamwork — DRIVE.
 *
 * Sıraç (2026-08-29): "Mantık Drive'daki gibi olsun. Klasör oluşturalım,
 * klasörün içinde Excel de Word de oluşturulabilsin. Resim, MD, TXT gibi vs
 * eklenebilir; ona göre tasarlansın her şey."
 *
 * Izgarada YALNIZ İÇERİK var (klasör · yazı · tablo · bağlantı · dosya) ve her
 * tür kendi ikonu ve rengiyle çizilir (lib/office/file-kind.ts). Üretim
 * düğmeleri araç çubuğunda AÇIK durur (Klasör · Word · Excel · Bağlantı ·
 * Yükle) ve her biri, üreteceği şeyin listedeki ikonuyla aynı rengi taşır.
 *
 * İKİNCİL EYLEMLER TEK ⋯ MENÜSÜNDE: telefonda hover yok, dolayısıyla karta
 * gelince beliren ikonlarla klasör silinemiyor, dosya indirilemiyordu. Menü her
 * cihazda görünür, her satırı adıyla yazar.
 *
 * DRIVE'IN GERİ KALANI (2026-09-05). Ekran "bakılabilir" ama "kullanılabilir"
 * değildi: dosya tek tek seçilerek yükleniyordu (sürükle-bırak yok, ilerleme
 * yok, 25 MB sınırı ancak sunucudan dönen hatayla anlaşılıyordu), yüklenen
 * dosya BAŞKA KLASÖRE TAŞINAMIYORDU (sunucu aksiyonu `moveDocument` yazılmış
 * ama hiçbir yerden çağrılmıyordu), arama ve tür süzgeci yoktu, görsele
 * tıklayınca önizleme yerine indirme başlıyordu.
 */
export function DriveBrowser({
  folders, files, docs = [], sheets = [], links = [], memberNames, memberAvatars = {}, currentUserId = null, isAdmin,
  rootLabel = "AF Teamwork", onNewLink, onEditLink,
}: Props) {
  const { ask, dialog } = useConfirm();
  /* TEK BÖLÜM. Bir süre "AF Teamwork" ve "Kütüphane" diye iki bölüm vardı;
     Sıraç (2026-08-29): "Bu ayrıma neden gerek duyduk, biz zaten her şeyi
     burada verelim dedik." Kütüphane bir BÖLÜM değil, bir KLASÖR olmalı —
     Drive'da da öyle. `section` alanı veritabanında duruyor, hep 'teamwork'. */
  const section = "teamwork" as const;
  const router = useRouter();
  /* AÇIK KLASÖR ADRESTE TUTULUR (?f=<id>).
     Önce yalnız bileşen durumundaydı: bir klasörün içindeyken sayfayı
     yenileyince kullanıcı köke atılıyordu ve klasör bağlantısı da
     paylaşılamıyordu (Sıraç, 2026-09-06). Adres tek doğruluk kaynağı olunca
     yenileme, geri/ileri ve bağlantı paylaşımı kendiliğinden çalışıyor. */
  const searchParams = useSearchParams();
  /* ADRESTEN GELEN DEĞER DIŞARIDAN GELİR: silinmiş, taşınmış ya da kişinin
     göremediği bir klasörün kimliği elle yazılmış olabilir. Eskiden olduğu
     gibi kabul ediliyordu ve ekran yalan söylüyordu — liste boş çıkıyor,
     kırıntı çubuğu kimliği çözemediği için yalnız "AF Teamwork" yazıyordu,
     yani kullanıcı kökte sanıyor ama kökün içeriğini görmüyordu. Kutu
     anahtarı (`b=`) nasıl yok sayılıyorsa bu da yok sayılır: köke düşülür. */
  const rawFolder = searchParams.get("f");
  const cwd = rawFolder && folders.some((f) => f.id === rawFolder) ? rawFolder : null;
  /* TEK YAZICI. Kutu ve klasör AYNI adres satırında yaşıyor; ikisini iki ayrı
     `router.push` ile yazmak olmuyor — her ikisi de aynı `searchParams`
     anlık görüntüsünden türediği için İKİNCİSİ BİRİNCİYİ EZİYOR. Kutudan
     çıkarken (kök halkası) hem `b` hem `f` silinmeliydi; iki çağrıyla yalnız
     biri siliniyordu. */
  const navigate = useCallback((next: { bucket?: BucketKey | null; folder?: string | null }) => {
    const p = new URLSearchParams(searchParams.toString());
    if ("bucket" in next) { if (next.bucket) p.set("b", next.bucket); else p.delete("b"); }
    if ("folder" in next) { if (next.folder) p.set("f", next.folder); else p.delete("f"); }
    const qs = p.toString();
    /* scroll:false — klasör değiştirmek sayfanın başına atmasın; Drive'da da
       liste yerinde kalır. */
    router.push(qs ? `?${qs}` : "?", { scroll: false });
  }, [router, searchParams]);
  const setCwd = useCallback((id: string | null) => navigate({ folder: id }), [navigate]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Yeni klasörün adı yazılıyor — kart, klasörlerin başında yerinde açılır. */
  const [naming, setNaming] = useState(false);
  /** Kartın içinde adı düzenlenen klasörün id'si. */
  const [renaming, setRenaming] = useState<string | null>(null);
  /** Kart görünümü DIŞINDA (liste · arama) ya da klasör olmayan öğede adı
   *  değiştirilen kayıt — küçük bir pencerede sorulur. */
  const [renameTarget, setRenameTarget] = useState<DriveItem | null>(null);
  /* Mail penceresinin hedefi. Klasörler paylaşılmaz (bir kap, bir dosya
     değil); kayıt türleri paylaşılır. */
  const [shareTarget, setShareTarget] = useState<DriveItem | null>(null);

  /* Paylaşım penceresinin kişi listesi. Ayrı bir sorgu YOK: kabuk zaten
     memberNames/memberAvatars'ı taşıyor (liste ve kart sahibi için). Adı
     olmayan kaydı dışarıda bırakıyoruz — seçicide boş satır çizmenin
     karşılığı yok. */
  const shareMembers = useMemo<Member[]>(
    () =>
      Object.entries(memberNames)
        .filter(([, name]) => !!name && name !== "—")
        .map(([id, name]) => ({ id, name, photoUrl: memberAvatars[id] ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name, "tr")),
    [memberNames, memberAvatars],
  );
  /** Arama kutusu — boş değilse TÜM ağaçta arar (Drive gibi). */
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<FilterKey>("all");
  /* TÜR KUTULARI — AF Teamwork'ün girişi.
     Aslı Hanım (2026-09-07): "Her tasarım aynı ve KART şeklinde olmalı. Mesela
     AF Teamwork'e girdim, orada EXCEL YAZILI KUTU OLSUN, içine girince excel
     dosyaları olsun; bunlar klasörleşmiş de olabilir kendi içinde. Ek olarak
     RESİMLER İÇİN DE AYRI BİR BÖLÜM, onlar da kendi içinde klasörleşmiş
     olabilir. HER ŞEY KENDİ YERİNDE OLSUN."
     null = giriş (kutular). Bir kutu seçilince yalnız o türün klasörleri ve
     dosyaları görünür; klasör gezinmesi kutunun içinde sürer.

     KUTU DA ADRESTE (?b=<anahtar>). Klasör `?f=` ile adrese taşınmıştı ama
     kutu bileşen DURUMUNDA kalmıştı ve ikisi ayrışıyordu: "Excel" kutusundayken
     sayfayı yenileyen (ya da bağlantıyı paylaşan) kullanıcı kutu seçiciye
     düşüyor, tarayıcının "geri" düğmesi de kutudan çıkarmıyordu. Proje kuralı
     net: görünüm derinliği adreste yaşar.

     Adresten gelen değer DIŞARIDAN gelir — elle yazılmış ya da eski bir
     bağlantıdan gelmiş olabilir. Tanınmayan anahtar YOK SAYILIR ve giriş
     ekranına düşülür; yoksa ekran boş listeyi "burası boş" diye gösterip
     yalan söylerdi. */
  const rawBucket = searchParams.get("b");
  const bucket: BucketKey | null =
    rawBucket && BUCKET_BY_KEY.has(rawBucket as BucketKey) ? (rawBucket as BucketKey) : null;
  /* İÇERİK EKRANI mı, KUTU SEÇİCİ mi?
     Şeyda Nisa (12.09.2026): "Rapor klasörünü açtığımda tike tıklıyorum,
     klasör oluşuyor ama klasör gelmiyor." Kayıt açılıyordu; ekran yanlış
     bölümü çiziyordu. Kural tek: İÇERİDEYSEK içerik çizilir — kutu seçili
     olsun ya da olmasın. */
  const inFolderOrBucket = bucket !== null || !!cwd;
  const [upload, setUpload] = useState<UploadState | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  /** "Taşı" penceresinde duran öğe. */
  const [moving, setMoving] = useState<DriveItem | null>(null);
  const [dragOver, setDragOver] = useState(false);
  /** "İptal"e basıldı — kuyruk sıradaki dosyada duracak. Ref işi yapıyor ama
   *  düğmenin de cevap vermesi gerek; yoksa basılıp basılmadığı belli olmuyor. */
  const [cancelling, setCancelling] = useState(false);
  const dragDepth = useRef(0);
  const cancelUpload = useRef(false);
  /* Görünüm — Drive'ın iki modu:
       KART (VARSAYILAN): klasörler KART, dosyalar LİSTE.
       LİSTE: her şey TEK tabloda — klasörler de dosyalarla aynı listede. */
  const [view, setView] = useState<"grid" | "list">("grid");
  const fileRef = useRef<HTMLInputElement>(null);
  const [, startWork] = useTransition();

  const searching = query.trim().length > 0;
  const needle = query.trim().toLocaleLowerCase("tr");

  /** Klasör başına içerik sayısı — her klasör için tek tek saymak yerine tek
   *  turda. Bu bir TARİF (kaç öğe var), kimseyi puanlamaz. */
  const childCount = useMemo(() => {
    const m = new Map<string, number>();
    const bump = (id: string | null | undefined) => {
      if (id) m.set(id, (m.get(id) ?? 0) + 1);
    };
    for (const x of files) bump(x.folder_id);
    for (const x of docs) bump(x.folder_id);
    for (const x of sheets) bump(x.folder_id);
    for (const x of links) bump(x.folder_id);
    for (const x of folders) bump(x.parent_id);
    return m;
  }, [files, docs, sheets, links, folders]);

  /** Klasör kimliğinden okunur yol — arama sonucunda "nerede?" sorusu için. */
  const pathOf = useMemo(() => {
    /* Yollar PEŞİN hesaplanır. Eskiden tembel bir önbellek vardı ama o Map
       render bittikten SONRA doldurulduğu için React'in kuralını çiğniyordu;
       klasör sayısı küçük olduğundan hepsini baştan kurmak daha ucuz. */
    const byId = new Map(folders.map((f) => [f.id, f]));
    const paths = new Map<string, string>();
    for (const start of folders) {
      const parts: string[] = [];
      const seen = new Set<string>();
      let cur: string | null = start.id;
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const f: DocFolder | undefined = byId.get(cur);
        if (!f) break;
        parts.unshift(f.name);
        cur = f.parent_id;
      }
      paths.set(start.id, [rootLabel, ...parts].join(" / "));
    }
    /* ÇÖZÜLEMEYEN KLASÖR KÖK DEĞİLDİR. Bilinmeyen bir kimlik `rootLabel`a
       düşüyordu: arama sonucundaki satır, aslında göremediğimiz bir klasörün
       içindeyken "AF Teamwork" kökünde duruyormuş gibi yazıyordu. */
    return (id: string | null): string => (id ? paths.get(id) ?? "Bilinmeyen klasör" : rootLabel);
  }, [folders, rootLabel]);

  /** İmzalı adres alır; hem indirme hem önizleme aynı kapıdan geçer. */
  const download = useCallback(
    (id: string) => {
      setError(null);
      setBusy(`dl-${id}`);
      startWork(async () => {
        try {
          const res = await getDocumentDownloadUrl(id);
          if ("error" in res) { setError(res.error); return; }
          saveAs(res.url, res.name);
        } catch (e) {
          setError(e instanceof Error ? e.message : "İndirme bağlantısı alınamadı.");
        } finally {
          setBusy(null);
        }
      });
    },
    [startWork],
  );

  /**
   * Yüklenen Excel'i TAM EKRAN düzenleyicide açar — tek tıkla.
   *
   * İlk açılışta dosya sistemin tablo modeline aktarılır ve tabloya bağlanır
   * (`source_document_id`); sonraki her açılış aynı tabloya gider. Kullanıcı
   * açısından "dosya açılıyor", teknik olarak bir kez aktarım.
   *
   * Aktarım uzun sürebilir (yüzlerce görsel); satır bu sırada MEŞGUL görünür,
   * yoksa kullanıcı tıklamanın işe yaramadığını sanıp tekrar tıklardı.
   */
  const openImported = useCallback(
    (id: string, kind: "sheet" | "doc") => {
      setError(null);
      setBusy(`open-${id}`);
      startWork(async () => {
        try {
          const res = kind === "sheet"
            ? await importUploadedSheet(id)
            : await importUploadedDoc(id);
          if ("error" in res) { setError(res.error); return; }
          /* KAYIP, KULLANICI GÖRMEDEN GEÇİLMEZ. Uyarı `setError` ile Drive'ın
             şeridine yazılıyor, hemen ardından `router.push` çalışıyordu:
             gezinme bu bileşeni söküyor, şerit de onunla gidiyordu — cümle
             ekranda bir kare bile durmuyordu. Geri dönüp tekrar tıklamak da
             kurtarmıyor; ikinci tıkta aktarım yeniden yapılmadığı için uyarı
             listesi boş dönüyor, yani o bilgi BİR DAHA ASLA görülemiyordu.
             Uyarı artık gezinmeden ÖNCE söylenir. Yol yine kesilmiyor: onay
             penceresinin ana düğmesi dosyayı açar. */
          const href = kind === "sheet" ? `/sheets/${res.id}` : `/documents/${res.id}`;
          /* ONAY YALNIZ İLK AKTARIMDA. Uyarılar kayda yazıldığı için ikinci
             tıkta da geliyor (`reused`); pencereyi ona da açmak, bir kez
             görseli düşmüş her dosyayı SONSUZA DEK iki tıka çıkarırdı —
             üstelik o tıklarda başlık yalan söylerdi, çünkü o an bir aktarım
             yapılmıyor. Kayıttaki uyarı kaybolmuyor: tablo/yazı ekranında
             gösterilmek üzere `import_notes` alanında duruyor. */
          if (res.warnings.length > 0 && !res.reused) {
            setBusy(null);
            const go = await ask({
              /* "Dosya açıldı" diyordu ama o anda hiçbir şey açılmamıştı:
                 altındaki düğmeler "Tabloyu aç" / "Burada kal". Yapılan iş
                 AKTARIMDIR; başlık onu söyler. */
              title: "Dosya aktarıldı — bir kısmı taşınamadı",
              message: `${res.warnings.join(" ")}\n\nYüklediğiniz dosya olduğu gibi duruyor; satırın ⋯ menüsünden indirebilirsiniz.`,
              confirmLabel: kind === "sheet" ? "Tabloyu aç" : "Yazıyı aç",
              cancelLabel: "Burada kal",
            });
            if (!go) return;
          }
          router.push(href);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Dosya açılamadı.");
        } finally {
          setBusy(null);
        }
      });
    },
    [startWork, router, ask],
  );

  /** Görsel/PDF'i YERİNDE açar. Görselin imzalı adresi sunucudan hazır gelir
   *  (thumbUrl, 1 saat) — o zaman ek istek atılmaz. */
  const openPreview = useCallback((f: DocFile) => {
    const mode = previewModeOf(f.file_mime, f.file_name ?? f.title);
    if (!mode) return;
    const name = f.file_name ?? f.title;

    if (f.thumbUrl) {
      setPreview({ id: f.id, name, mode, url: f.thumbUrl, loading: false, error: null });
      return;
    }
    setPreview({ id: f.id, name, mode, url: null, loading: true, error: null });
    void (async () => {
      try {
        const res = await getDocumentDownloadUrl(f.id);
        setPreview((p) => {
          if (!p || p.id !== f.id) return p;
          if ("error" in res) return { ...p, loading: false, error: res.error };
          return { ...p, loading: false, url: res.url };
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : "Önizleme açılamadı.";
        setPreview((p) => (p && p.id === f.id ? { ...p, loading: false, error: message } : p));
      }
    })();
  }, []);

  /**
   * TEK ÖĞE LİSTESİ. Klasör, yazı, tablo, bağlantı ve dosya aynı biçime
   * indirgenir; liste de ızgara da bunu çizer. Arama açıkken kaynak TÜM ağaç,
   * kapalıyken yalnız içinde bulunulan klasördür.
   */
  const items = useMemo<{ folders: DriveItem[]; files: DriveItem[] }>(() => {
    const inScope = <T,>(rows: T[], parentOf: (_r: T) => string | null) =>
      searching ? rows : rows.filter((r) => parentOf(r) === cwd);

    const folderItems: DriveItem[] = inScope(folders, (f) => f.parent_id).map((f) => {
      const n = childCount.get(f.id) ?? 0;
      return {
        key: `f-${f.id}`,
        id: f.id,
        type: "folder" as const,
        kind: KIND_FOLDER,
        name: f.name,
        /* "Klasör" yazmıyoruz — simge zaten söylüyor. Yerine KİM ve NE ZAMAN
           oluşturdu. Öğe sayısı listenin "Tarih" sütununa düşen yedek bilgi. */
        note: n > 0 ? `${n} öğe` : "boş",
        ownerId: f.created_by ?? null,
        date: f.created_at ?? null,
        parentId: f.parent_id,
        restricted: f.visibility === "admin",
        onOpen: () => { setQuery(""); setCwd(f.id); },
        folder: f,
      };
    });

    const docItems: DriveItem[] = inScope(docs, (d) => d.folder_id).map((d) => ({
      key: `d-${d.id}`, id: d.id, type: "doc" as const, kind: KIND_DOC, name: d.title,
      ownerId: d.created_by, date: d.updated_at, href: `/documents/${d.id}`,
      parentId: d.folder_id, restricted: d.visibility === "admin",
    }));

    const sheetItems: DriveItem[] = inScope(sheets, (s) => s.folder_id).map((x) => ({
      key: `s-${x.id}`, id: x.id, type: "sheet" as const, kind: KIND_SHEET, name: x.title,
      ownerId: x.created_by, date: x.updated_at, href: `/sheets/${x.id}`,
      parentId: x.folder_id, restricted: x.visibility === "admin",
    }));

    const linkItems: DriveItem[] = inScope(links, (l) => l.folder_id).map((l) => ({
      key: `l-${l.id}`, id: l.id, type: "link" as const, kind: linkKindOf(l.document_type), name: l.title,
      ownerId: l.created_by ?? null, date: l.updated_at,
      href: l.url ?? undefined, external: !!l.url,
      parentId: l.folder_id, restricted: l.visibility === "admin",
      /* Adresi olmayan bağlantı (dahili not) tıklanınca hiçbir şey yapmıyordu;
         artık kendi formunu açar. */
      onOpen: l.url ? undefined : onEditLink ? () => onEditLink(l.id) : undefined,
    }));

    const fileItems: DriveItem[] = inScope(files, (f) => f.folder_id).map((d) => {
      const name = d.file_name ?? d.title;
      const mode = previewModeOf(d.file_mime, name);
      const sheetFile = isSpreadsheetFile(d.file_mime, name);
      const wordFile = isWordFile(d.file_mime, name);
      return {
        key: `x-${d.id}`,
        id: d.id,
        type: "file" as const,
        kind: fileKindOf(d.file_mime, name),
        name,
        ownerId: d.created_by,
        date: d.created_at,
        size: d.file_size,
        thumbUrl: d.thumbUrl ?? null,
        parentId: d.folder_id,
        /* Ok tuşlarıyla gezinme PENCEREDEKİ öğeler arasındadır; tablo
           pencereye girmediği için o dizide yer almaz. */
        previewable: mode !== null,
        restricted: d.visibility === "admin",
        /* Tıklamanın ne yapacağı ⋯ menüsünde de YAZAR. Menüde dosyayı AÇAN
           hiçbir satır yoktu ("İndir" vardı); kullanıcı .xlsx'e tıklıyor,
           ekran bir anda tam ekran tablo düzenleyicisine geçiyordu. */
        opensAs: sheetFile ? ("sheet" as const) : wordFile ? ("doc" as const) : undefined,
        /* NE OLARAK EKLENDİYSE ÖYLE AÇILIR (Sıraç, 2026-09-16: "Excel olarak
           eklediğimiz dosyalar nasıl eklendiyse öyle açılmalı ve kullanılmalı,
           yarım ekran değil Excel gibi tam ekran").

           EXCEL → tam ekran tablo düzenleyici. WORD → tam ekran yazı
           düzenleyici. Önce yarım ekran bir önizleme açılıp "Tablo olarak
           düzenle" + "Tabloyu aç" isteniyordu: üç adım, ikisi gereksiz.
           Dosya zaten düzenlenmek için yüklendi. İlk tıkta aktarılır, sonraki
           her tıkta AYNI kayıt açılır (source_document_id, 20240345).

           Görsel/PDF önizlemede kalır — onlarda düzenlenecek bir şey yok ve
           pencere doğru araç. Gerisi indirilir. */
        onOpen: () =>
          sheetFile ? openImported(d.id, "sheet")
          : wordFile ? openImported(d.id, "doc")
          : mode ? openPreview(d)
          : download(d.id),
      };
    });

    let folderOut = folderItems;
    let fileOut = [...docItems, ...sheetItems, ...linkItems, ...fileItems];

    /* KUTU SÜZGECİ. Seçili kutunun dışındaki öğeler düşer; klasörlerden ise
       yalnız o kutuda İÇERİĞİ OLANLAR kalır. Aksi hâlde "Görseller"e girip
       içinde tek görsel olmayan klasörlere tıklamak gerekirdi — "her şey
       kendi yerinde" tam tersi olurdu.
       Alt klasörler de sayılır: içerik iki kat aşağıdaysa üstteki klasör yine
       görünmeli, yoksa oraya ulaşmanın yolu kalmaz. */
    if (bucket) {
      const def = BUCKET_BY_KEY.get(bucket);
      if (def) {
        const all = [...docItems, ...sheetItems, ...linkItems, ...fileItems];
        /* Klasör üyeliği HAM satırlardan hesaplanır: yukarıdaki listeler
           `inScope` ile içinde bulunulan klasöre daraltıldığı için, kutuya ait
           bir öğe başka klasördeyse orada görünmez ve klasör yanlışlıkla boş
           sayılırdı. */
        const direct = new Set<string>();
        const noteFolder = (folderId: string | null) => { if (folderId) direct.add(folderId); };
        /* Kutu üyeliği TEK yerden (bucketOfKind) — klasör süzgeci ile kutu
           içeriği ayrışmasın. Eskiden burada ayrı bir kural vardı ve yüklenen
           Excel'ler "Dosyalar" sayıldığı için Excel kutusunda o klasör hiç
           görünmüyordu. */
        if (bucket === "doc") docs.forEach((d) => noteFolder(d.folder_id));
        if (bucket === "sheet") sheets.forEach((x) => noteFolder(x.folder_id));
        if (bucket === "link") links.forEach((l) => noteFolder(l.folder_id));
        files.forEach((f) => {
          const kind = fileKindOf(f.file_mime, f.file_name ?? f.title).label;
          if (bucketOfKind("file", kind) === bucket) noteFolder(f.folder_id);
        });
        const keep = new Set<string>();
        const parentOf = new Map(folders.map((f) => [f.id, f.parent_id]));
        for (const fid of direct) {
          let cur: string | null = fid;
          const guard = new Set<string>();
          while (cur && !guard.has(cur)) {
            guard.add(cur);
            keep.add(cur);
            cur = parentOf.get(cur) ?? null;
          }
        }
        /* BOŞ KLASÖR HER KUTUDA GÖRÜNÜR. Süzgeç yalnız "içeriği var ama bu
           türden değil" klasörleri eler; yeni açılmış boş bir klasör aksi hâlde
           doğduğu anda kaybolur ve içine dosya konamazdı. */
        const hasAnyChild = new Set<string>();
        for (const d of docs) if (d.folder_id) hasAnyChild.add(d.folder_id);
        for (const x of sheets) if (x.folder_id) hasAnyChild.add(x.folder_id);
        for (const l of links) if (l.folder_id) hasAnyChild.add(l.folder_id);
        for (const f2 of files) if (f2.folder_id) hasAnyChild.add(f2.folder_id);
        for (const f2 of folders) if (f2.parent_id) hasAnyChild.add(f2.parent_id);
        folderOut = folderOut.filter((f) => keep.has(f.id) || !hasAnyChild.has(f.id));
        fileOut = all.filter((i) => def.match(i));
      }
    }

    /* Süzgeç KUTU ÖLÇÜTÜYLE aynı: "Word" seçilince uygulamada yazılan yazı da
       yüklenmiş .docx de kalır. Eskiden ölçüt depolama türüydü (`i.type`) ve
       "Yazı (Word)" seçeneği yüklenen bütün Word dosyalarını eliyordu. */
    if (typeFilter !== "all") {
      folderOut = typeFilter === "folder" ? folderOut : [];
      fileOut = typeFilter === "folder"
        ? []
        : fileOut.filter((i) => bucketOfKind(i.type, i.kind.label) === typeFilter);
    }
    if (needle) {
      const hit = (i: DriveItem) => i.name.toLocaleLowerCase("tr").includes(needle);
      folderOut = folderOut.filter(hit).map((i) => ({ ...i, path: pathOf(i.parentId) }));
      fileOut = fileOut.filter(hit).map((i) => ({ ...i, path: pathOf(i.parentId) }));
    }

    /* SIRA — Drive'ın sırası (2026-08-29: "üstte klasörler olsun, altta
       dosyalar, o da son eklenme tarihine göre").
         • Klasör: ADA göre — yeri sabit kalsın.
         • Dosya: TARİHE göre, en yeni önce. */
    const byName = (a: DriveItem, b: DriveItem) => a.name.localeCompare(b.name, "tr");
    const byNewest = (a: DriveItem, b: DriveItem) => (b.date ?? "").localeCompare(a.date ?? "");
    return { folders: folderOut.sort(byName), files: fileOut.sort(byNewest) };
  }, [
    folders, docs, sheets, links, files, cwd, searching, needle, typeFilter, bucket,
    childCount, pathOf, download, openPreview, openImported, setCwd, onEditLink,
  ]);

  /* ÖNİZLEMEDE GEZİNME. Klasörde otuz görsel varken her birini görmek için
     pencereyi kapatıp yenisine tıklamak gerekiyordu (Sıraç, 2026-09-06:
     "önceki sonraki için ikonlar yok"). Sıra EKRANDAKİ sırayla aynıdır —
     süzgeç ve arama neyi gösteriyorsa gezinme de onun içinde kalır. */
  const previewSiblings = useMemo(
    () => items.files.filter((i) => i.previewable).map((i) => i.id),
    [items.files],
  );
  const previewIndex = preview ? previewSiblings.indexOf(preview.id) : -1;

  /* KÜÇÜK RESİM ŞERİDİ (Aslı Hanım, 2026-11-05: "fotoğrafları bu düzene benzer
     şekilde görelim" — örnek: büyük görsel, altında bütün kareler yan yana).
     Yalnız görseller; PDF'in küçük resmi yok. Sıra yine ekrandaki sıra. */
  const previewStrip = useMemo(
    () => items.files.filter((i) => i.previewable && i.thumbUrl),
    [items.files],
  );
  const activeThumb = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeThumb.current?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [preview?.id]);

  const openPreviewById = useCallback((id: string) => {
    const row = files.find((f) => f.id === id);
    if (row) openPreview(row);
  }, [files, openPreview]);

  const stepPreview = useCallback((delta: number) => {
    if (previewIndex < 0) return;
    const next = previewSiblings[previewIndex + delta];
    if (next) openPreviewById(next);
  }, [previewIndex, previewSiblings, openPreviewById]);

  /* Ok tuşları — Drive'da da böyle. Pencere açıkken dinlenir. */
  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") { e.preventDefault(); stepPreview(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); stepPreview(1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview, stepPreview]);

  const resultCount = items.folders.length + items.files.length;
  const filtering = searching || typeFilter !== "all";

  /* GİRİŞ KARTLARININ ALT SATIRI — "24 dosya". Bu sayı bir kişiyi ya da işi
     PUANLAMAZ, listeyi TARİF eder; sadelik kuralının serbest bıraktığı taraf
     (CLAUDE.md: "kategori ağacındaki ürün adedi → serbest"). */
  const bucketCounts = useMemo(() => {
    const out: Record<BucketKey, number> = { sheet: 0, doc: 0, image: 0, file: 0, link: 0 };
    out.doc = docs.length;
    out.sheet = sheets.length;
    out.link = links.length;
    /* Yüklenen dosyalar da ETİKETİNE göre dağılır — sayı, kutuya girince
       görülecek şeyle birebir aynı olmalı. */
    for (const f of files) {
      const kind = fileKindOf(f.file_mime, f.file_name ?? f.title).label;
      const k = bucketOfKind("file", kind);
      if (k) out[k]++;
    }
    return out;
  }, [docs, sheets, links, files]);
  /* BOŞ DURUM METNİ EKRANDAKİ DÜĞMELERDEN TÜRER. Sabit cümle beş düğmeyi
     birden sayıyordu ("klasör, yazı ya da tablo oluşturun; bağlantı
     ekleyin…"); oysa üretim düğmeleri kutuya göre çiziliyor — "Görseller"
     kutusunda yazı da tablo da bağlantı da YOK. Kullanıcı olmayan düğmeyi
     arıyordu. Koşullar aşağıdaki düğmelerin koşullarıyla BİREBİR aynı. */
  const createNames = useMemo(() => {
    const out = ["klasör"];
    if (bucket === null || bucket === "doc") out.push("yazı");
    if (bucket === null || bucket === "sheet") out.push("tablo");
    if (onNewLink && (bucket === null || bucket === "link")) out.push("bağlantı");
    return out;
  }, [bucket, onNewLink]);

  /** Ağaçta hiç içerik yoksa arama satırı gereksiz gürültüdür. */
  const hasAnything = folders.length + docs.length + sheets.length + links.length + files.length > 0;

  /** Kökten buraya kadar olan yol — üstteki kırıntı çubuğu. */
  const trail = useMemo(() => {
    const out: DocFolder[] = [];
    const seen = new Set<string>();
    let id = cwd;
    const byId = new Map(folders.map((f) => [f.id, f]));
    while (id && !seen.has(id)) {
      seen.add(id);
      const f = byId.get(id);
      if (!f) break;
      out.unshift(f);
      id = f.parent_id;
    }
    return out;
  }, [cwd, folders]);

  /** "Taşı" penceresinin hedef listesi — kendi altına taşımak engellenir. */
  const moveTargets = useMemo<{ id: string | null; label: string; depth: number }[]>(() => {
    if (!moving) return [];
    const blocked = new Set<string>();
    if (moving.type === "folder") {
      blocked.add(moving.id);
      let grew = true;
      while (grew) {
        grew = false;
        for (const f of folders) {
          if (f.parent_id && blocked.has(f.parent_id) && !blocked.has(f.id)) {
            blocked.add(f.id);
            grew = true;
          }
        }
      }
    }
    const out: { id: string | null; label: string; depth: number }[] = [
      { id: null, label: rootLabel, depth: 0 },
    ];
    const walk = (parent: string | null, depth: number) => {
      const kids = folders
        .filter((f) => f.parent_id === parent)
        .sort((a, b) => a.name.localeCompare(b.name, "tr"));
      for (const f of kids) {
        if (blocked.has(f.id)) continue;
        out.push({ id: f.id, label: f.name, depth });
        walk(f.id, depth + 1);
      }
    };
    walk(null, 1);
    return out;
  }, [moving, folders, rootLabel]);

  function run(
    key: string,
    fn: () => Promise<{ error?: string } | unknown>,
    /* `after` artık SONUCU alır: yeni klasör oluşturulduğunda id'sine ihtiyaç
       var (kökte oluşturulan klasöre hemen giriliyor — aşağıdaki namingTile). */
    after?: (_res: unknown) => void,
  ) {
    setError(null);
    setBusy(key);
    startWork(async () => {
      // try/catch şart: sunucu aksiyonu THROW ederse (kolon yok, ağ koptu…)
      // hata sessizce yutuluyor, kullanıcı hiçbir şey görmüyordu.
      try {
        const res = (await fn()) as { error?: string };
        if (res && "error" in res && res.error) { setError(res.error); return; }
        after?.(res);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Beklenmeyen bir hata oluştu.");
      } finally {
        setBusy(null);
      }
    });
  }

  /**
   * YÜKLEME KUYRUĞU — çoklu seçim, sürükle-bırak, ilerleme, iptal.
   *
   * Önceden `files[0]` alınıyordu: on dosya seçilse biri yükleniyordu; 25 MB
   * sınırı ancak sunucudan dönen hatayla anlaşılıyor, bu sırada dosya ağa
   * çıkmış oluyordu; yükleme sürerken hiçbir şey görünmüyordu.
   *
   * Dosyalar SIRAYLA gider: kaçıncıda olunduğu yazılabilsin, bir dosyanın
   * hatası diğerlerini düşürmesin ve "İptal" kalan kuyruğu durdurabilsin.
   */
  const uploadFiles = useCallback(
    async (picked: File[], rejected: string[] = []) => {
      if (picked.length === 0 && rejected.length === 0) return;
      setError(null);
      /* Dosyalar AÇIK OLAN klasöre iner. Arama ya da tür süzgeci açıkken
         yüklenen dosya listeye hiç düşmüyor, "kaybolmuş" gibi görünüyordu. */
      setQuery("");
      setTypeFilter("all");
      const errors: string[] = [...rejected];
      const queue: File[] = [];
      for (const f of picked) {
        if (f.size === 0) { errors.push(`${f.name}: dosya boş, atlandı.`); continue; }
        queue.push(f);
      }
      if (queue.length === 0) {
        setUpload({ total: 0, done: 0, name: "", errors, finished: true });
        return;
      }
      cancelUpload.current = false;
      setCancelling(false);
      const supabase = createBrowserSupabase();
      const target = cwd;
      let done = 0;
      setUpload({ total: queue.length, done, name: queue[0].name, errors: [...errors], finished: false });
      for (const file of queue) {
        if (cancelUpload.current) {
          errors.push(`${queue.length - done} dosya iptal edildi.`);
          break;
        }
        setUpload({ total: queue.length, done, name: file.name, errors: [...errors], finished: false });
        try {
          /* 0) Fotoğraf küçülür — tek başına yüklenen de, Excel · Word içine
                gömülü olan da (lib/utils/shrink-upload.ts). AF: "Bana sadece
                görüp ne olduğunu anlamaya ihtiyacım var." Küçültülemezse
                orijinal yüklenir. */
          const hazir = await shrinkForUpload(file, (k, t) =>
            setUpload({
              total: queue.length,
              done,
              name: `${file.name} · fotoğraflar küçültülüyor ${k}/${t}`,
              errors: [...errors],
              finished: false,
            }),
          );
          const yuklenecek = hazir.file;
          /* 1) Sunucu yolu ÜRETİR — depodaki nesnenin TÜRÜNÜ de o söyler.
                Tarayıcı .xlsx/.docx'te `file.type`ı boş ya da "octet-stream"
                bırakıyor; imzalı adres o türle servis edilince PDF önizleme
                penceresi belgeyi çizmek yerine indirme başlatıyordu. Türetme
                tek yerde kalsın diye uzantıdan çıkarmayı sunucu yapıyor
                (resolveFileMime). */
          const prep = await prepareDocumentUpload(yuklenecek.name, target, yuklenecek.type);
          if ("error" in prep) {
            errors.push(`${file.name}: ${prep.error}`);
            done += 1;
            continue;
          }
          /* 2) Baytlar tarayıcıdan DOĞRUDAN depoya. Server Action gövdesinden
                geçseydi Vercel'in 4,5 MB'lık istek sınırına takılırdı. */
          const { error: upErr } = await supabase.storage
            .from(prep.bucket)
            .upload(prep.path, yuklenecek, {
              contentType: prep.contentType,
              upsert: false,
            });
          if (upErr) {
            errors.push(`${file.name}: ${uploadErrorText(upErr)}`);
            done += 1;
            continue;
          }
          /* 3) Dosya yerinde — kaydı aç. */
          const res = await registerDocumentFile({
            path: prep.path,
            name: yuklenecek.name,
            size: yuklenecek.size,
            mime: yuklenecek.type || null,
            folder_id: target,
            section,
          });
          if ("error" in res) errors.push(`${file.name}: ${res.error}`);
        } catch (e) {
          errors.push(`${file.name}: ${uploadErrorText(e)}`);
        }
        done += 1;
      }
      // Hata varsa panel açık kalır (kullanıcı okusun); temizse kendiliğinden kapanır.
      setUpload(errors.length > 0 ? { total: queue.length, done, name: "", errors, finished: true } : null);
      setCancelling(false);
      router.refresh();
    },
    [cwd, router, section],
  );

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    void uploadFiles(picked);
  }

  /* Ayrı fonksiyon: ok işlevi doğrudan `onPick={...}` içinde yazılınca lint
     bunu "render sırasında ref okuma" sanıyordu. */
  function openFilePicker() {
    fileRef.current?.click();
  }

  const uploading = upload !== null && !upload.finished;

  /** Sürüklenen şey DOSYA mı? (Kart sürüklemesi yükleme başlatmasın.) */
  const dragHasFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes("Files");

  /** Bu öğe üzerinde bir iş sürüyor mu? Meşguliyet anahtarları `önek-id`. */
  const isItemBusy = (it: DriveItem) => busy !== null && busy.endsWith(`-${it.id}`);

  /** SAHİPLİK — yönetici her şeyi, üye KENDİ EKLEDİĞİNİ yönetir.
   *  Sıraç (2026-08-30): "Üye kendi eklediği yazıyı, klasörü vs silebilme
   *  yetkisi olsun." Aynı kural RLS'te de yazılı (20240334); buradaki kontrol
   *  yalnız yapamayacağı bir seçeneği hiç göstermemek için. */
  const canManage = (it: DriveItem) =>
    isAdmin || (!!currentUserId && !!it.ownerId && it.ownerId === currentUserId);

  /**
   * GÖRÜNÜRLÜK SATIRI — klasör, yazı, tablo, bağlantı ve dosyada AYNI cümle.
   *
   * "Yalnız yöneticiye kapat" Türkçede TERS okunuyordu: "X'e kapatmak" X'in
   * erişimini KESMEK demektir, oysa satırın yaptığı tam tersi — kaydı yalnız
   * yöneticiye açık hâle getirmek (Sıraç: "yöneticiye göster gizle kısmı çok
   * anlaşılmıyor"). Üstelik iki etiket iki ayrı gramerdeydi: biri hedef durumu
   * ("Tüm üyelere göster"), diğeri bir fiili söylüyordu.
   *
   * İki satır artık tek kalıpta ve tek fiil çiftinde: aç / gizle. Yönü
   * ÜYELER belirliyor (uygulamanın geri kalanının sözlüğü de bu —
   * lib/utils/visibility.ts: "Tüm üyeler"), böylece cümle hangi tarafın
   * göreceğini tersine çevirmeden söylüyor. Kaydın ŞU ANKİ durumu menüde
   * değil, satırın kendisinde yazıyor: ikonun köşesindeki kilit (bkz.
   * ItemName) artık liste, arama ve kart — her yerde çiziliyor.
   */
  const visibilityAction = (
    it: DriveItem,
    apply: (_next: "all" | "admin") => Promise<{ error?: string } | unknown>,
    key: string,
  ): MenuAction => ({
    /* KLASÖRDE CÜMLE FARKLI: gizlemek artık İÇİNDEKİLERİ de kapatıyor
       (20240358 — kapalı klasörün içi de kapalıdır). Menü bunu söylemezse
       yönetici davranışın değiştiğini bilmez. Ters yön aynı kalır: klasörü
       açmak, kendi görünürlüğü zaten "tüm üyeler" olan içeriği geri getirir. */
    label: it.restricted
      ? "Tüm üyelere aç"
      : it.type === "folder" ? "Klasörü ve içini gizle" : "Üyelerden gizle",
    icon: it.restricted ? Users : Lock,
    onSelect: () => run(key, () => apply(it.restricted ? "all" : "admin")),
  });

  /** "Taşı" satırı — klasör de dosya da başka bir klasöre gider. */
  const moveAction = (it: DriveItem): MenuAction => ({
    label: "Taşı",
    icon: FolderInput,
    onSelect: () => setMoving(it),
  });

  function applyMove(it: DriveItem, target: string | null) {
    setMoving(null);
    if (it.parentId === target) return;
    if (it.type === "folder" && it.folder) {
      const f = it.folder;
      run(`mv-${f.id}`, () =>
        saveFolder(f.id, {
          name: f.name,
          parent_id: target,
          visibility: f.visibility,
          section: f.section ?? section,
        }),
      );
      return;
    }
    run(`mv-${it.id}`, () => moveDocument(it.id, target));
  }

  /** Kart görünümü dışında (liste · arama) ve tabloda ad değiştirme. */
  function applyRename(it: DriveItem, raw: string) {
    const name = raw.trim();
    if (!name || name === it.name) { setRenameTarget(null); return; }
    if (it.type === "folder" && it.folder) {
      const f = it.folder;
      run(
        `rn-${f.id}`,
        () =>
          saveFolder(f.id, {
            name,
            parent_id: f.parent_id,
            visibility: f.visibility,
            section: f.section ?? section,
          }),
        () => setRenameTarget(null),
      );
      return;
    }
    if (it.type === "sheet") {
      run(`rn-${it.id}`, () => renameOperationSpreadsheet(it.id, name), () => setRenameTarget(null));
    }
  }

  /** Öğeye göre ⋯ menüsünün satırları — liste ve ızgara AYNI menüyü kullanır.
   *  Boş dizi = menü çizilmez (kişinin dokunamadığı öğe). */
  function itemActions(it: DriveItem): MenuAction[] {
    const id = it.id;
    /* Ad kutusu klasörün KENDİ KARTINDA açılır — ama o kart yalnız KART
       görünümünde ve klasörün bulunduğu dizinde çizilir. Liste görünümünde ya
       da arama sonucundayken aynı satır küçük bir pencerede sorulur; eskiden
       kullanıcı zorla kart görünümüne atılıyor, araması siliniyordu. */
    const renameInPlace = !searching && view === "grid";

    /* ARAMA SONUCU — "bu dosya neredeydi?" sorusunun eylemi. Yol satırın
       altında yazıyor ama tıklanamıyordu (kart/satırın kendisi zaten bir
       bağlantı; içine ikinci bir bağlantı konamaz). Herkese açık: kaydı
       yönetemeyen de klasörüne gidebilmeli. */
    const locate: MenuAction[] = searching
      ? [{
          label: "Bulunduğu klasöre git",
          icon: FolderOpen,
          onSelect: () => { setQuery(""); setTypeFilter("all"); setCwd(it.parentId); },
        }]
      : [];

    /* MAİL İLE GÖNDER — KLASÖR DÂHİL her kayıtta. Yetki istemez: kaydı
       GÖREBİLEN paylaşabilir de; görünürlüğü RLS zaten süzüyor. "Yönetebilen"
       şartı koysaydık üye kendi yüklediği raporu bile yollayamazdı.

       Klasör önce dışarıda bırakılmıştı ("tek bir bağlantısı yok" diye); oysa
       paylaşılmak istenen tam da klasörün kendisi oluyor (Sıraç, 12.09.2026:
       "burda paylaş olsun"). Klasörde mail, içindeki her dosya için ayrı
       imzalı indirme bağlantısı taşır. */
    const shareAction: MenuAction = {
      label: "Paylaş",
      icon: Mail,
      onSelect: () => setShareTarget(it),
    };


    if (it.type === "folder" && it.folder) {
      const f = it.folder;
      if (!canManage(it)) return [...locate, shareAction];
      return [
        ...locate,
        shareAction,
        {
          label: "Yeniden adlandır",
          icon: Pencil,
          onSelect: () => (renameInPlace ? setRenaming(f.id) : setRenameTarget(it)),
        },
        moveAction(it),
        /* Cümle burada ELLE KOPYALANMIŞTI ve düzeltme iki yerde yapılmak
           zorundaydı. Klasör de aynı kapıdan geçer; yalnız uygulayan çağrı
           farklı (klasörün görünürlüğü `saveFolder` ile yazılıyor). */
        visibilityAction(
          it,
          (next) =>
            saveFolder(f.id, {
              name: f.name,
              parent_id: f.parent_id,
              visibility: next,
              section: f.section ?? section,
            }),
          `f-${f.id}`,
        ),
        /* ONAY ŞART. Klasör tek tıkla siliniyordu — geri alınamaz bir işlem
           için hiçbir soru sorulmuyordu (2026-08-29). */
        {
          label: "Sil",
          icon: Trash2,
          danger: true,
          onSelect: async () => {
            if (!(await ask({
              title: "Klasör silinsin mi?",
              message: `"${f.name}" kalıcı olarak silinir.\n\nYalnız BOŞ klasör silinebilir; içinde bir şey varsa işlem reddedilir.`,
            }))) return;
            run(`d-${f.id}`, () => deleteFolder(f.id));
          },
        },
      ];
    }

    if (it.type === "file") {
      const out: MenuAction[] = [...locate];
      if (it.previewable) out.push({ label: "Önizle", icon: Eye, onSelect: () => it.onOpen?.() });
      /* AÇMA EYLEMİ ADIYLA DURUR. Yüklenen bir Excel/Word'e tıklamak ekranı
         tam ekran düzenleyiciye götürüyor ama menüde bunu söyleyen tek satır
         yoktu — kullanıcı tıklamadan önce ne olacağını bilmiyordu. */
      if (it.opensAs) {
        out.push({
          label: it.opensAs === "sheet" ? "Tablo olarak aç" : "Yazı olarak aç",
          icon: it.opensAs === "sheet" ? Table2 : FileText,
          onSelect: () => it.onOpen?.(),
        });
      }
      /* HANGİ İNDİRME? Aktarılabilen bir dosyanın (xlsx/docx) iki hâli var:
         geldiği günkü ORİJİNAL ve üstünde çalışılan tablo/yazı kaydı. Bu satır
         hep orijinali veriyordu ama adı bunu söylemiyordu; kullanıcı güncel
         hâli indirdiğini sanıyordu. Güncel hâlin indirmesi kendi satırındadır
         (tablo öğesinin ⋯ menüsü). */
      out.push({
        label: it.opensAs ? "Orijinali indir" : "İndir",
        icon: Download,
        onSelect: () => download(id),
      });
      out.push(shareAction);
      if (!canManage(it)) return out;
      out.push(moveAction(it));
      out.push(visibilityAction(it, (next) => setOperationDocumentVisibility(id, next), `v-${id}`));
      out.push({
        label: "Sil",
        icon: Trash2,
        danger: true,
        onSelect: async () => {
          if (!(await ask({ message: `"${it.name}" dosyası kalıcı olarak silinsin mi?` }))) return;
          run(`x-${id}`, () => deleteDocumentFile(id));
        },
      });
      return out;
    }

    if (it.type === "link") {
      /* AYRINTILAR HERKESE AÇIK. Bağlantının açıklaması, notu, ilgili görevi ve
         departmanı YALNIZ "Düzenle" penceresinde yazıyor; o satır da
         yönetemeyene hiç çizilmediği için üye, arkadaşının eklediği bağlantıda
         ne yazdığını hiçbir yoldan göremiyordu — satıra tıklamak doğrudan dış
         siteye götürüyor. Pencere yetkisiz kişide zaten SALT OKUNUR açılıyor
         (DocumentsView), yani kapıyı açmak bir yetki genişletmesi değil. */
      const detail: MenuAction[] = onEditLink
        ? [canManage(it)
            ? { label: "Düzenle", icon: Pencil, onSelect: () => onEditLink(id) }
            : { label: "Ayrıntılar", icon: Eye, onSelect: () => onEditLink(id) }]
        : [];
      if (!canManage(it)) return [...locate, ...detail, shareAction];
      const out: MenuAction[] = [...locate, shareAction, ...detail];
      out.push(moveAction(it));
      out.push(visibilityAction(it, (next) => setOperationDocumentVisibility(id, next), `v-${id}`));
      out.push({
        label: "Sil",
        icon: Trash2,
        danger: true,
        onSelect: async () => {
          if (!(await ask({ message: `"${it.name}" bağlantısı silinsin mi?` }))) return;
          run(`lk-${id}`, () => deleteOperationDocument(id));
        },
      });
      return out;
    }

    if (it.type === "sheet") {
      /* İNDİRME EKSİKTİ. Yüklenen Excel bir tabloya aktarıldıktan sonra
         ÜSTÜNDE ÇALIŞILAN hâl hiçbir yerden dışarı çıkmıyordu: klasördeki tek
         indirme kapısı dosya satırıydı, o da geldiği günkü orijinali veriyor.
         Rota zaten vardı (/sheets/[id]/export), menüde karşılığı yoktu.
         Görebilen indirir — "yönetebilen" şartı üyeyi kendi tablosunu dışarı
         almaktan alıkoyardı; erişimi RLS zaten süzüyor. */
      const out: MenuAction[] = [
        ...locate,
        {
          label: "İndir (.xlsx)",
          icon: Download,
          /* Ad zaten ".xlsx" ile bitiyor olabilir (yüklenen dosyadan aktarılan
             tablo adını dosyadan alır) — iki uzantı yazmayalım. */
          onSelect: () => saveAs(`/sheets/${id}/export?format=xlsx`, `${it.name.replace(/\.xlsx?$/i, "")}.xlsx`),
        },
        shareAction,
      ];
      if (!canManage(it)) return out;
      /* Tabloda "Taşı" YOK: `operation_spreadsheets.folder_id`'yi güncelleyen
         bir sunucu aksiyonu henüz yazılmadı; olmayan bir eylemi menüye
         koymaktansa hiç göstermemek doğru. Ad ise değişebilir
         (renameOperationSpreadsheet) — Drive'ın gerisiyle aynı satır. */
      out.push({ label: "Yeniden adlandır", icon: Pencil, onSelect: () => setRenameTarget(it) });
      out.push(visibilityAction(it, (next) => setOperationSpreadsheetVisibility(id, next), `v-${id}`));
      out.push({
        label: "Sil",
        icon: Trash2,
        danger: true,
        onSelect: async () => {
          if (!(await ask({ message: `"${it.name}" tablosu kalıcı olarak silinsin mi?` }))) return;
          run(`sh-${id}`, () => deleteOperationSpreadsheet(id));
        },
      });
      return out;
    }

    if (!canManage(it)) return [...locate, shareAction];
    if (it.type === "doc") {
      /* Yazıda "Yeniden adlandır" YOK: başlık gövdeyle birlikte kaydedilir
         (saveTeamworkDoc), gövdesiz çağrı yazının içeriğini siler. Ad, yazının
         kendi editöründe değişir — olmayan bir eylemi menüye koymuyoruz. */
      return [
        ...locate,
        shareAction,
        moveAction(it),
        visibilityAction(it, (next) => setOperationDocumentVisibility(id, next), `v-${id}`),
        {
          label: "Sil",
          icon: Trash2,
          danger: true,
          onSelect: async () => {
            if (!(await ask({ message: `"${it.name}" yazısı kalıcı olarak silinsin mi?` }))) return;
            run(`doc-${id}`, () => deleteOperationDocument(id));
          },
        },
      ];
    }
    return locate;
  }

  /** Satırın/kartın ⋯ menüsü; eylem yoksa hiç çizilmez. */
  function renderMenu(it: DriveItem) {
    const actions = itemActions(it);
    if (actions.length === 0) return null;
    return <ItemMenu label={`${it.name} — seçenekler`} actions={actions} busy={isItemBusy(it)} />;
  }

  /* YENİ KLASÖR — kartın yerinde. Sayfanın tepesinde tam genişlikte bir kutu
     açılıyordu; yeniden adlandırma nasıl klasörün kendi kartında yapılıyorsa,
     yeni klasör de klasörlerin başında kendi boyunda bir kart olarak açılır. */
  const namingTile = naming ? (
    <FolderNameTile
      key="new-folder"
      initialName=""
      placeholder="Klasör adı"
      busy={busy === "folder"}
      onSave={(name) =>
        run(
          "folder",
          /* Varsayılan "all": klasör açan kişi aksini söylemedikçe ekip görür. */
          () => saveFolder(null, { name, parent_id: cwd, visibility: "all", section }),
          (res) => {
            setNaming(false);
            /* KÖKTE açılan klasöre HEMEN GİR. Kök ekranı kutu seçicidir ve
               klasör listesi çizmez; giriş olmasaydı kullanıcı klasörü
               oluşturup hiçbir yerde göremezdi. Bir kutunun İÇİNDEYKEN
               oluşturulan klasör zaten listede beliriyor, orada kalıyoruz. */
            const id = (res as { id?: string } | null)?.id;
            if (!cwd && id) setCwd(id);
          },
        )
      }
      onCancel={() => setNaming(false)}
    />
  ) : null;

  /* Arama açıkken kart/liste ayrımı kalkar: sonuçlar tek listede, yolu yazılı
     olarak durur — "hangi klasördeydi?" sorusunun cevabı orada. */
  const flat = searching || view === "list";
  const listItems = flat ? [...items.folders, ...items.files] : items.files;

  return (
    <section
      className="relative space-y-3"
      onDragEnter={(e) => {
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        dragDepth.current += 1;
        setDragOver(true);
      }}
      onDragOver={(e) => {
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!dragHasFiles(e)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragOver(false);
      }}
      onDrop={(e) => {
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragOver(false);
        const { files: dropped, folderNames } = splitDropped(e.dataTransfer);
        void uploadFiles(
          dropped,
          folderNames.map((n) => `${n}: klasör yüklenemez — içindeki dosyaları seçin.`),
        );
      }}
    >
      {/* SÜRÜKLE-BIRAK. Dosya yüklemenin tek yolu "Yükle" düğmesiydi; Drive'da
          alışılmış hareket dosyayı pencereye bırakmaktır. */}
      {dragOver && (
        <div className="anim-fade-down pointer-events-none absolute inset-0 z-30 grid place-items-center rounded-card border-2 border-dashed border-brand-ring bg-brand-soft/80 backdrop-blur-[1px]">
          <span className="flex items-center gap-2 rounded-control bg-surface px-3 py-2 text-[13px] font-semibold text-ink shadow-pop">
            <Upload size={15} aria-hidden />
            {trail.length > 0 ? `"${trail[trail.length - 1].name}" klasörüne bırakın` : `${rootLabel} köküne bırakın`}
          </span>
        </div>
      )}

      {/* KIRINTI YOLU — ortak bileşen (components/ui/Breadcrumbs).
          Burada bir zamanlar kendi zinciri vardı ve BOZUKTU: kutu etiketinden
          sonra zincirin ORTASINA bir ev ikonu giriyordu — "AF Teamwork ›
          Excel › 🏠 › Excel Tabloları" (Sıraç, 12.09.2026). O ikon kutu
          bağlantısıyla AYNI işi yapıyordu (setCwd(null)): hem gereksizdi hem
          zinciri okunamaz kılıyordu.
          Kökte tek halkaya iner ve HİÇ ÇİZİLMEZ — satır da yer kaplamaz. */}
      <Breadcrumbs
        ariaLabel="Klasör yolu"
        items={[
          { label: rootLabel, onSelect: () => { navigate({ bucket: null, folder: null }); setQuery(""); } },
          ...(bucket
            ? [{ label: BUCKET_BY_KEY.get(bucket)?.label ?? "", onSelect: () => setCwd(null) }]
            : []),
          ...trail.map((f) => ({ label: f.name, onSelect: () => setCwd(f.id) })),
        ]}
      />

      {/* ARAMA · TÜR · GÖRÜNÜM. Süzgeç kuralı (CLAUDE.md): başlık · tür —
          fazlası satırın içinde yazar. Arama TÜM ağaçta çalışır; bulunan
          öğenin yolu satırın altında durur. */}
      {/* `hasAnything` YALNIZ ARAMA VE SÜZGECİ kapatır, üretim düğmelerini
          DEĞİL. Düğmeler bu satıra taşınınca boş çalışma alanında hepsi birden
          kayboluyordu: hiç dosya yokken klasör de açamıyordunuz, yani ilk
          dosyayı koymanın yolu kalmıyordu. Satır her zaman çizilir; içindeki
          arama/süzgeç aramaya değecek bir şey olduğunda belirir. */}
      <div className="flex flex-wrap items-center gap-2">
        {hasAnything && (
          <>
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search
              size={14}
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle"
            />
            <TextInput
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              /* Esc = aramadan çık. `type="search"` bazı tarayıcılarda kutuyu
                 kendiliğinden temizliyor, bazılarında hiçbir şey yapmıyordu. */
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setQuery(""); } }}
              aria-label="Dosya ve klasörlerde ara"
              placeholder="Ara — tüm klasörlerde"
              className="h-9 pl-8 pr-8 pointer-coarse:h-11"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Aramayı temizle"
                title="Aramayı temizle"
                className="tap-target absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-control text-subtle transition-colors duration-150 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring"
              >
                <X size={14} aria-hidden />
              </button>
            )}
          </div>

          <SelectInput
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as FilterKey)}
            aria-label="Tür süzgeci"
            className="h-9 w-[8.5rem] shrink-0 text-[13px] pointer-coarse:h-11"
          >
            {TYPE_FILTERS.map((t) => (
              <option key={t.key} value={t.key}>{t.label}</option>
            ))}
          </SelectInput>

          {/* Görünüm — Drive'daki gibi kart / liste.
              GİRİŞTE ÇİZİLMEZ (Sıraç, 2026-09-10: "/documents ana sayfasında
              kart ve liste görünümü seçeneği olmasın; Excel'e filan girince
              olabilir tabi"). Girişte zaten liste yok — seçecek bir görünüm
              olmadan duran bir kontrol, çalışmıyor sanılıyordu.

              ARAMADA DA ÇİZİLMEZ. Düğmeler `disabled={searching}` ile kapalı
              duruyor, gerekçe yalnız fare balonunda yazıyordu — telefonda
              okunmuyor. Üstelik kökte bu grup normalde HİÇ YOK: arama kutusuna
              yazılan ilk harfle iki düğme GRİ DOĞARAK beliriyordu. Arama
              sonucu tek liste; seçilecek bir görünüm olmadığına göre kontrol
              de olmamalı. Gerekçe sonucun başlığında yazıyor. */}
          {inFolderOrBucket && !searching && (
          <div
            role="group"
            aria-label="Görünüm"
            /* `ml-auto` YOK. Eskiden bu grup satırın tek sağa yaslananıydı;
               üretim düğmeleri de bu satıra gelince İKİSİ birden sağa itmeye
               çalıştı ve görünüm düğmeleri ortada asılı kaldı (Sıraç,
               12.09.2026: "ortadaki görünüm kartı neden böyle ortada kalmış?").
               Satırda sağa yaslamayı YALNIZ üretim grubu yapar; bu düğmeler
               süzgecin hemen yanında, ait oldukları yerde durur. */
            className="inline-flex h-9 shrink-0 items-center rounded-control border border-line bg-surface p-0.5 pointer-coarse:h-11"
          >
            <button
              type="button"
              onClick={() => setView("grid")}
              title="Kart görünümü"
              aria-label="Kart görünümü"
              aria-pressed={view === "grid"}
              className={cn(
                "inline-flex h-full items-center rounded-[6px] px-2.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring",
                view === "grid" ? "bg-surface-sunken text-ink" : "text-subtle hover:text-ink",
              )}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              onClick={() => setView("list")}
              title="Liste görünümü"
              aria-label="Liste görünümü"
              aria-pressed={view === "list"}
              className={cn(
                "inline-flex h-full items-center rounded-[6px] px-2.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring",
                view === "list" ? "bg-surface-sunken text-ink" : "text-subtle hover:text-ink",
              )}
            >
              <ListIcon size={15} />
            </button>
          </div>
          )}
          </>
        )}

          {/* ÜRETİM DÜĞMELERİ — beşi de AÇIK, menü arkasında değil.
              Sıraç (2026-08-29): "Bunları ayrı ayrı verelim sağ üstte, açık
              olsun ve anlaşılır olsun. Klasör sarımsı, Excel yeşil, Word mavi."
              Renkler uydurulmadı: listedeki dosya ikonlarının rengiyle AYNI
              kaynaktan (lib/office/file-kind.ts) geliyor.

              TELEFONDA DA YAZI VAR. Etiketler `sm` altında gizleniyordu ve
              geriye üstü artı rozetli beş renkli ikon kalıyordu; dokunmatik
              cihazda `title` balonu açılmadığı için hangisinin ne yaptığını
              okumanın YOLU YOKTU. Adlar da tek kalıba çekildi: ikisi eylem
              ("Yeni yazı"), ikisi isim-only ("Klasör", "Bağlantı") idi ve
              isim-only olanlar bir tür başlığı gibi okunuyordu.

              KENDİ SATIRINDAN BU SATIRA TAŞINDI (12.09.2026). Eskiden kırıntı
              yolunun satırındaydılar; kökte kırıntı yolu hiç çizilmediği için o
              satır boş bir şerit olarak kalıyor ve ekranın tepesinde
              karşılıksız yer kaplıyordu (Sıraç: "neden üst üste? Ara kısmının
              hizasında sağ tarafta gelebilirler, hem o gereksiz üst boşluk da
              kalkar"). Artık arama ve süzgeçle aynı hizada, sağa yaslı.
              `ml-auto`: görünüm düğmeleri girişte çizilmiyor, o yüzden sağa
              yaslamayı bu grup kendi üstlenmeli. */}
          {/* `flex-wrap`: etiketler telefonda da yazıldığı için beş düğme tek
              satıra sığmıyor; sığmayan alta iner, ekrandan taşmaz. */}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
            {/* KLASÖR herkese açık: üye de kendi çalışma alanını kurabilmeli.
                Açtığı klasörü yalnız kendisi yönetir (canManage + RLS 20240334). */}
            <CreateButton
              icon={FolderPlus}
              label="Yeni klasör"
              short="Klasör"
              hex={KIND_FOLDER.hex}
              /* KÖKTE DE AÇIK (Sıraç, 12.09.2026: "yeni klasör oluşturulamıyor,
                 yönetici olmasına rağmen; oluştur diyince gri bir imge oluyor").
                 Düğme bir süre `bucket === null` iken KAPALIYDI: gerekçe, kökte
                 açılan boş klasörün hiçbir kutuya ait olmadığı için hiçbir yerde
                 görünmemesiydi. O gerekçe iki ayrı düzeltmeyle ortadan kalktı —
                 boş klasör artık her kutuda görünüyor (bkz. kutu süzgeci) ve kök
                 ekranı da kendi klasörlerini çiziyor (aşağıdaki "Klasörler"
                 bölümü). Devre dışı düğme, çözülmüş bir sorunun kalıntısıydı ve
                 yöneticiyi bile klasör açmaktan alıkoyuyordu. */
              title="Yeni klasör"
              /* Süzgeç de sıfırlanır: "Yüklenen dosya" süzgeci açıkken klasör
                 açılınca yeni klasör listeye hiç düşmüyordu. */
              onPick={() => { setQuery(""); setTypeFilter("all"); setRenaming(null); setNaming(true); }}
            />
            {/* ÜRETİM DÜĞMELERİ KUTUYA GÖRE. Excel kutusundayken "Word"e
                basmak, açıldığı anda görünmeyen bir yazı üretiyordu — "her şey
                kendi yerinde" tam olarak bunun olmaması demek. Kutu seçilmemişse
                (giriş) hepsi açık kalır.

                ADLARI "YENİ …" OLDU (2026-09-16). Düğme "Excel" yazıyordu ve
                yanında "Yükle" yoktu; Excel dosyasını sisteme koymak isteyen
                Kısmet haklı olarak buna bastı ve BOŞ BİR "Adsız tablo" üretti.
                Bir düğme ne YAPTIĞINI söylemeli, hangi dosya TÜRÜNE benzediğini
                değil: "Yeni tablo" üretir, "Yükle" var olanı koyar. */}
            {(bucket === null || bucket === "doc") && (
            <CreateButton
              icon={FileText}
              label="Yeni yazı"
              short="Yazı"
              title="Boş bir Word yazısı oluştur"
              hex={KIND_DOC.hex}
              busy={busy === "newdoc"}
              onPick={() =>
                run("newdoc", async () => {
                  const res = await createTeamworkDoc({ title: "Adsız yazı", folder_id: cwd, section });
                  if ("error" in res) return res;
                  router.push(`/documents/${res.id}`);
                  return {};
                })
              }
            />
            )}
            {(bucket === null || bucket === "sheet") && (
            <CreateButton
              icon={Table2}
              label="Yeni tablo"
              short="Tablo"
              title="Boş bir Excel tablosu oluştur"
              hex={KIND_SHEET.hex}
              busy={busy === "newsheet"}
              onPick={() =>
                run("newsheet", async () => {
                  const res = await createSheetInFolder({ title: "Adsız tablo", folder_id: cwd, section });
                  if ("error" in res) return res;
                  router.push(`/sheets/${res.id}`);
                  return {};
                })
              }
            />
            )}
            {onNewLink && (bucket === null || bucket === "link") && (
              <CreateButton
                icon={LinkIcon}
                label="Yeni bağlantı"
              short="Bağlantı"
                title="Dış bağlantı ekle (Drive, Canva, Figma…)"
                /* Renk ELLE YAZILMAZ: listedeki bağlantı ikonunun rengiyle aynı
                   kaynaktan gelir (lib/office/file-kind.ts). */
                hex={LINK_HEX}
                onPick={() => onNewLink(cwd)}
              />
            )}
            {/* YÜKLE HER YERDE DURUR — kök, her kutu, her klasör.
                Sıraç (2026-09-16): "Buradaki her klasörde yükleme butonu
                olmalı." Kısmet AFCOM Excel'ini yükleyemeden vazgeçmişti.

                Düğme Word, Excel ve Bağlantılar kutularında GİZLİYDİ; gerekçe
                yorumda şöyle yazıyordu: "Word/Excel kutusuna dosya yüklemek
                onu o kutuda görünmez kılardı." Gerekçe DOĞRUYDU ama çözüm
                yanlış yerdeydi — görünmezliğin sebebi kutunun yanlış
                ölçütle eşleşmesiydi (bkz. bucketOfKind). O düzeldi: yüklenen
                .xlsx artık Excel kutusunda duruyor. Dolayısıyla düğmeyi
                saklamanın sebebi kalmadı.

                DERS: bir düğmeyi gizleyerek kapatılan her kapı, kök neden
                çözülünce AÇILMALI (bkz. klasör oluşturma, 2026-08-30). Aksi
                halde ekran, artık var olmayan bir kısıtı anlatmaya devam eder. */}
            <CreateButton
              icon={Upload}
              label="Dosya yükle"
              short="Yükle"
              /* ARTI ROZETİ YOK: bu düğme yeni bir şey ÜRETMEZ, var olanı
                 koyar. Telefonda yazı da olmayınca diğer dördüyle aynı dili
                 konuşuyordu — 2026-09-16'daki "Excel'e basıp boş tablo
                 üretme" kazasının telefondaki karşılığı tam olarak budur. */
              badge={false}
              title="Bilgisayarındaki dosyayı yükle — Excel, Word, PDF, görsel… birden fazla seçebilir ya da sürükleyip bırakabilirsin"
              hex={UPLOAD_HEX}
              busy={uploading}
              onPick={openFilePicker}
            />
            {/* `multiple`: on dosya seçilip biri yükleniyordu. */}
            <input ref={fileRef} type="file" multiple className="hidden" onChange={onPick} />
          </div>
      </div>
      {/* ── GİRİŞ: TÜR KUTULARI ──────────────────────────────────────────
          Aslı Hanım (2026-09-07): "AF Teamwork'e girdim, orada EXCEL YAZILI
          KUTU olsun; içine girince excel dosyaları olsun, bunlar klasörleşmiş
          de olabilir kendi içinde. Ek olarak RESİMLER İÇİN DE AYRI BİR BÖLÜM…
          HER ŞEY KENDİ YERİNDE OLSUN."
          Kartlar Collection/CRM ile AYNI `Tile` primitifi — modülden modüle
          aynı hareket. Arama açıkken kutular gizlenir: arama bütün ağaçta
          gezer, kutuya girmeyi beklemez. */}
      {!inFolderOrBucket && !searching && (
        <div className="anim-fade mt-1">
          <div className="mb-4">
            <h2 className="text-lg font-semibold tracking-tight text-ink sm:text-xl">Ne arıyorsunuz?</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              Bir kutuya girin — içeride o türün klasörleri ve dosyaları var.
            </p>
          </div>
          <TileGrid>
            {BUCKETS.map((b) => {
              const n = bucketCounts[b.key] ?? 0;
              const id = BUCKET_IDENTITY[b.key];
              return (
                <Tile
                  key={b.key}
                  onClick={() => { navigate({ bucket: b.key, folder: null }); setQuery(""); setTypeFilter("all"); }}
                  title={b.label}
                  /* İPUCU HER ZAMAN ALTTA. Tek `meta` satırı hem sayacı hem
                     ipucunu taşıyamıyordu: kutuya ilk dosya girer girmez
                     "PDF, sunum…" gidip yerine "12 dosya" geliyordu — yani
                     kutu kullanılmaya başlandığı anda ne olduğunu söylemeyi
                     bırakıyordu. İkisini tek satırda birleştirmek de olmaz;
                     telefonda iki sütuna düşen kutucukta metin kırpılır. */
                  metaNode={
                    <>
                      {/* Kırpılan ipucu fareyle üzerine gelince tam okunur —
                          `meta` string olsaydı Tile bunu kendi yapıyordu. */}
                      <span className="block truncate" title={b.hint}>{b.hint}</span>
                      <span className="block truncate text-subtle">
                        {n > 0 ? `${n} ${b.unit}` : "boş"}
                      </span>
                    </>
                  }
                  icon={id.icon}
                  colorHex={id.hex}
                />
              );
            })}
            {/* NEWSLETTER PLAN (06.11.2026) — dosya kutusu değil, kendi rotası
                olan bir ekran; adı ve ikonu registry'den (tek isim kuralı). */}
            <Tile
              href={NEWSLETTER.href}
              title={NEWSLETTER.title}
              metaNode={<span className="block truncate" title="Haftalık bülten planı">Haftalık bülten planı</span>}
              icon={NEWSLETTER.icon}
            />
          </TileGrid>

          {/* Kökte YALNIZ ad kutusu çizilir; klasör LİSTESİ çizilmez.
              Sıraç (12.09.2026, ekran görüntüsüyle): "altta klasörler kalkmalı."
              Kök ekranı "Ne arıyorsunuz?" sorusunu soran bir KUTU SEÇİCİDİR;
              altına klasör listesi eklemek o soruyu bulandırıyordu. Klasörler
              zaten kutuların içinde görünüyor (boş klasör her kutuda çıkar).

              Peki kökte açılan klasör kaybolmuyor mu? Hayır: kaydedilir
              kaydedilmez İÇİNE GİRİLİYOR (aşağıda `setCwd`). Kullanıcı
              "oluşturdum ama yok" durumunda kalmıyor, doğrudan dosya
              koyabileceği yerde duruyor. */}
          {naming && (
            <div className="mt-7">
              <Section title="Yeni klasör">
                <TileGrid row>{namingTile}</TileGrid>
              </Section>
            </div>
          )}
        </div>
      )}

      {/* YÜKLEME DURUMU — kaçıncı dosya, hangi dosya, iptal ve hatalar. */}
      {upload && (
        <div
          role="status"
          aria-live="polite"
          className="anim-fade-down rounded-card border border-hairline bg-surface px-3 py-2.5 shadow-card"
        >
          {!upload.finished ? (
            <>
              <div className="flex items-center gap-2 text-[13px]">
                <Loader2 size={14} className="shrink-0 animate-spin text-brand" aria-hidden />
                <span className="shrink-0 font-medium text-ink tabular-nums">
                  Yükleniyor {Math.min(upload.done + 1, upload.total)}/{upload.total}
                </span>
                <span className="min-w-0 flex-1 truncate text-muted" title={upload.name}>
                  {upload.name}
                </span>
                {/* İptal SIRADAKİ dosyada geçerli: yarım kalan yükleme yarıda
                    kesilip depoda öksüz kayıt bırakmasın. */}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={cancelling}
                  onClick={() => { cancelUpload.current = true; setCancelling(true); }}
                >
                  {cancelling ? "İptal ediliyor…" : "İptal"}
                </Button>
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-sunken">
                <div
                  className="h-full rounded-full bg-brand transition-[width] duration-300 ease-standard"
                  style={{ width: `${Math.round((upload.done / Math.max(1, upload.total)) * 100)}%` }}
                />
              </div>
            </>
          ) : (
            <div className="flex items-start gap-2">
              <AlertCircle size={15} className="mt-0.5 shrink-0 text-danger" aria-hidden />
              <div className="min-w-0 flex-1 space-y-1 text-[12.5px] leading-relaxed text-danger">
                <p className="font-semibold">Bazı dosyalar yüklenemedi</p>
                <ul className="space-y-0.5">
                  {upload.errors.map((m, i) => (
                    <li key={`${i}-${m}`} className="break-words">{m}</li>
                  ))}
                </ul>
              </div>
              <IconButton size="sm" aria-label="Kapat" onClick={() => setUpload(null)}>
                <X size={15} aria-hidden />
              </IconButton>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="anim-fade-down rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-[12.5px] font-medium text-danger">
          {error}
        </p>
      )}

      {/* GİRİŞTE DOSYA LİSTESİ YOK. Sıraç (2026-09-09): "AF Teamwork
          kısmındaki alttaki olan kısım kalksın."
          Kutucukların altında ayrıca kök klasörler ve dosyalar diziliyordu —
          "her şey kendi yerinde" derken kurulan ayrımı ilk ekranda bozuyordu:
          kullanıcı hem kutuları hem karışık listeyi aynı anda görüyordu.
          Giriş artık YALNIZ kutular; içerik kutunun içinde. Arama açıkken liste
          yine çizilir — arama bütün ağaçta gezer, kutuya girmeyi beklemez. */}
      {/* `|| naming` KALDIRILDI: kökte yeni klasör açılırken ad kutusu artık
          yukarıdaki "Klasörler" bölümünde çiziliyor. Koşul dursaydı aynı kutu
          iki kere görünürdü. Kutu içindeyken `bucket !== null` zaten doğru. */}
      {(inFolderOrBucket || searching) && (
      <>
      {resultCount === 0 && !naming ? (
        filtering ? (
          <EmptyState
            icon={SearchX}
            title="Eşleşen bir şey yok."
            description={
              searching
                ? `"${query.trim()}" için tüm klasörlerde arandı.`
                : "Seçilen türde kayıt bulunamadı."
            }
            action={
              <Button size="sm" variant="secondary" onClick={() => { setQuery(""); setTypeFilter("all"); }}>
                Süzgeci temizle
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={FolderOpen}
            /* Kutu kökünde `cwd` null olduğu için başlık "Henüz dosya yok."
               çıkıyordu — diğer kutular doluyken bile. Boş olan KUTUDUR. */
            title={
              cwd ? "Bu klasör boş."
              : bucket ? `"${BUCKET_BY_KEY.get(bucket)?.label}" kutusu boş.`
              : "Henüz dosya yok."
            }
            description={`Üstteki düğmelerle ${joinTr(createNames)} oluşturun; dosyayı buraya sürükleyip bırakın ya da "Dosya yükle"ye basın.`}
            action={
              <Button size="sm" variant="secondary" onClick={openFilePicker} loading={uploading}>
                <Upload size={14} aria-hidden /> Dosya yükle
              </Button>
            }
          />
        )
      ) : flat ? (
        /* LİSTE (ve arama sonucu) — tek tablo, klasörler üstte. */
        <div className="space-y-3">
          {namingTile && <TileGrid row>{namingTile}</TileGrid>}
          {searching && (
            <p className="text-[12.5px] text-muted">
              {/* Kart/liste düğmelerinin aramada neden ortadan kalktığı BURADA
                  yazar — fare balonunda değil; telefonda balon açılmıyor. */}
              <span className="tabular-nums">{resultCount}</span> sonuç — tüm klasörlerde arandı, tek liste olarak gösteriliyor.
            </p>
          )}
          {listItems.length > 0 && (
            <DriveList items={listItems} memberNames={memberNames} menu={renderMenu} />
          )}
        </div>
      ) : (
        /* KART — klasörler kutu, dosyalar tablo. */
        <div className="space-y-5">
          {(items.folders.length > 0 || naming) && (
            <Section title="Klasörler">
              <DriveGrid
                items={items.folders}
                leading={namingTile}
                menu={renderMenu}
                memberNames={memberNames}
                memberAvatars={memberAvatars}
                renamingId={renaming}
                busy={busy}
                onCancelRename={() => setRenaming(null)}
                onRename={(f, name) =>
                  run(
                    `rn-${f.id}`,
                    () =>
                      saveFolder(f.id, {
                        name,
                        parent_id: f.parent_id,
                        visibility: f.visibility,
                        section: f.section ?? section,
                      }),
                    () => setRenaming(null),
                  )
                }
              />
            </Section>
          )}
          {items.files.length > 0 && (
            <Section title="Dosyalar">
              <DriveList items={items.files} memberNames={memberNames} menu={renderMenu} />
            </Section>
          )}
        </div>
      )}
      </>
      )}

      {/* YENİDEN ADLANDIR — kart görünümü dışında ve tabloda. Kart
          görünümündeki klasör adını hâlâ kendi kartında yazıyoruz. */}
      {shareTarget && (
        <ShareDialog
          key={shareTarget.key}
          item={shareTarget}
          members={shareMembers}
          onClose={() => setShareTarget(null)}
        />
      )}

      {renameTarget && (
        <RenameDialog
          key={renameTarget.key}
          item={renameTarget}
          busy={busy === `rn-${renameTarget.id}`}
          onCancel={() => setRenameTarget(null)}
          onSave={(name) => applyRename(renameTarget, name)}
        />
      )}

      {/* TAŞI — hedef klasör ağacı. Klasör kendi altına taşınamaz (liste onu
          hiç göstermez), bulunduğu yer "burada" diye işaretlenir. */}
      {moving && (
        <Overlay
          open
          onClose={() => setMoving(null)}
          title="Taşı"
          size="sm"
          footer={
            <Button variant="ghost" size="sm" onClick={() => setMoving(null)}>
              Vazgeç
            </Button>
          }
        >
          <p className="mb-2 text-[12.5px] text-muted">
            <span className="font-medium text-ink">{moving.name}</span> hangi klasöre taşınsın?
          </p>
          <ul className="max-h-[46vh] space-y-0.5 overflow-y-auto">
            {moveTargets.map((t) => {
              const here = (t.id ?? null) === moving.parentId;
              return (
                <li key={t.id ?? "root"}>
                  <button
                    type="button"
                    onClick={() => applyMove(moving, t.id)}
                    disabled={here}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-control px-2 py-2 text-left text-[13.5px] transition-colors duration-150 ease-standard",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring",
                      here
                        ? "cursor-not-allowed bg-surface-sunken text-subtle"
                        : "text-ink hover:bg-surface-muted",
                    )}
                    style={{ paddingLeft: `${0.5 + t.depth * 0.9}rem` }}
                  >
                    {t.id === null ? (
                      <Home size={14} className="shrink-0 text-muted" aria-hidden />
                    ) : (
                      <FolderIcon size={14} className="shrink-0" style={{ color: KIND_FOLDER.hex }} aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">{t.label}</span>
                    {here && <span className="shrink-0 text-[11.5px]">burada</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </Overlay>
      )}

      {/* ÖNİZLEME — görsel ve PDF yerinde açılır. Diğer türlerde indirme
          zaten tek anlamlı davranış olduğu için pencere hiç açılmaz. */}
      {preview && (
        <Overlay
          open
          onClose={() => setPreview(null)}
          title={preview.name}
          size="lg"
          footer={
            <>
              {/* Gezinme SOLDA, eylemler sağda: "kaçıncısındayım" bilgisi
                  ikisinin arasında durur ve sayfa değiştikçe okunur. */}
              {previewSiblings.length > 1 && (
                <div className="mr-auto flex items-center gap-1">
                  <IconButton
                    size="sm"
                    aria-label="Önceki görsel"
                    title="Önceki (←)"
                    disabled={previewIndex <= 0}
                    onClick={() => stepPreview(-1)}
                  >
                    <ChevronLeft size={16} />
                  </IconButton>
                  <span className="min-w-[4.5rem] text-center text-[12.5px] tabular-nums text-subtle">
                    {previewIndex + 1} / {previewSiblings.length}
                  </span>
                  <IconButton
                    size="sm"
                    aria-label="Sonraki görsel"
                    title="Sonraki (→)"
                    disabled={previewIndex < 0 || previewIndex >= previewSiblings.length - 1}
                    onClick={() => stepPreview(1)}
                  >
                    <ChevronRight size={16} />
                  </IconButton>
                </div>
              )}
              <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>Kapat</Button>
              <Button size="sm" onClick={() => download(preview.id)} loading={busy === `dl-${preview.id}`}>
                <Download size={14} aria-hidden /> İndir
              </Button>
            </>
          }
        >
          {preview.loading ? (
            <div className="grid h-56 place-items-center text-muted">
              <Loader2 size={20} className="animate-spin" aria-hidden />
              <span className="sr-only">Önizleme yükleniyor</span>
            </div>
          ) : preview.error ? (
            <div role="alert" className="flex items-start gap-2 rounded-control border border-danger/30 bg-danger/10 px-3 py-2.5 text-[12.5px] leading-relaxed text-danger">
              <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{preview.error}</span>
            </div>
          ) : preview.url && preview.mode === "image" ? (
            /* SABİT ÇERÇEVE. Önceden yükseklik görsele bağlıydı: küçük bir
               fotoğraf minicik, büyüğü ekranı kaplayan bir pencere açıyordu ve
               ileri geri gezinirken pencere her adımda zıplıyordu (Sıraç,
               2026-09-06: "hepsi eşit boyutta açılmıyor"). Çerçeve sabit,
               görsel içine object-contain ile oturur. */
            /* Küçük resim şeridi varken çerçeve 50vh: şerit + alt not
               60vh'lik çerçeveyle 900px ekranda pencereyi taşırıyordu. */
            <div className={cn("grid place-items-center overflow-hidden rounded-control bg-surface-sunken", previewStrip.length > 1 ? "h-[50vh]" : "h-[60vh]")}>
              {/* SINIR MUTLAK BİRİMDE. Önce `max-h-full` (yüzde) vardı ama grid
                  hücresinde yüzde yükseklik çözülmeyip görsel doğal boyutunda
                  çiziliyor, çerçeve de onu KIRPIYORDU (Sıraç, 2026-09-06:
                  "görsel kırpık geliyor"). 60vh çerçevenin kendi yüksekliğiyle
                  birebir aynı ve çözülmesi bir üst kutuya bağlı değil. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={preview.url}
                alt={preview.name}
                className={cn("max-w-full object-contain", previewStrip.length > 1 ? "max-h-[50vh]" : "max-h-[60vh]")}
                /* İMZA BİR SAATLİK, PENCERE DAHA UZUN AÇIK KALABİLİYOR.
                   Görselin adresi sayfa sunucuda çizilirken üretiliyor; sekme
                   bir saatten fazla açık/atıl kalınca Storage 400 dönüyor ve
                   `<img>` sessizce kırılıyordu — ne resim ne hata, kullanıcı
                   "kaydedilmemiş" sanıyordu. Taze imza zaten bir çağrı uzakta
                   (getDocumentDownloadUrl); bir kez istenir, ikinci hatada
                   döngüye girmemek için durum yazılır. */
                onError={() => {
                  const id = preview.id;
                  if (preview.resigned) {
                    setPreview((p) => (p && p.id === id
                      ? { ...p, error: "Önizleme adresinin süresi dolmuş. Sayfayı yenileyin ya da \"İndir\"e basın." }
                      : p));
                    return;
                  }
                  setPreview((p) => (p && p.id === id ? { ...p, loading: true, resigned: true } : p));
                  void (async () => {
                    try {
                      const res = await getDocumentDownloadUrl(id);
                      setPreview((p) => {
                        if (!p || p.id !== id) return p;
                        if ("error" in res) return { ...p, loading: false, error: res.error };
                        return { ...p, loading: false, url: res.url };
                      });
                    } catch (e) {
                      const message = e instanceof Error ? e.message : "Önizleme yenilenemedi.";
                      setPreview((p) => (p && p.id === id ? { ...p, loading: false, error: message } : p));
                    }
                  })();
                }}
              />
            </div>
          ) : preview.url ? (
            <iframe
              src={preview.url}
              title={preview.name}
              className="h-[65vh] w-full rounded-control border border-line bg-surface-sunken"
            />
          ) : null}
          {preview.mode === "image" && previewStrip.length > 1 && (
            <div className="mt-2 flex gap-2 overflow-x-auto p-1" aria-label="Klasördeki görseller">
              {/* p-1: kaydırma kutusu taşan gölgeyi keser — seçili karenin
                  çerçevesi kenarda yarım görünüyordu. */}
              {previewStrip.map((it) => {
                const active = it.id === preview.id;
                return (
                  <button
                    key={it.key}
                    ref={active ? activeThumb : undefined}
                    type="button"
                    onClick={() => openPreviewById(it.id)}
                    aria-label={it.name}
                    aria-current={active ? "true" : undefined}
                    title={it.name}
                    className={cn(
                      "h-16 w-11 shrink-0 overflow-hidden rounded-[4px] bg-surface-sunken transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring",
                      active ? "opacity-100 ring-2 ring-ink" : "opacity-60 hover:opacity-100",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={it.thumbUrl ?? ""} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  </button>
                );
              })}
            </div>
          )}
          <p className="mt-2 text-[12px] text-muted">
            Önizleme adresi kısa sürelidir; dosyayı saklamak için indirin.
          </p>
        </Overlay>
      )}

      {dialog}
    </section>
  );
}

/* ⋯ menüsünün ölçüleri — yerleşim ilk karede doğru çıksın diye tahmini boy. */
const MENU_W = 208;
const MENU_EST_H = 120;

/**
 * ⋯ MENÜSÜ — bir öğenin ikincil eylemleri.
 *
 * Portal ile <body>'ye çizilir: liste kabı köşeleri için `overflow-hidden`
 * taşıyor ve son satırın menüsü kutunun içinde kesiliyordu. Sabit konum
 * kaydırmayı takip edemez; kaydırma/yeniden boyutlanmada kapanır (Pano'daki
 * görev menüsüyle aynı yaklaşım).
 */
function ItemMenu({ label, actions, busy }: { label: string; actions: MenuAction[]; busy?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const height = menuRef.current?.offsetHeight ?? MENU_EST_H;
    const left = Math.min(Math.max(8, r.right - MENU_W), Math.max(8, window.innerWidth - MENU_W - 8));
    const below = r.bottom + 4;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, r.top - height - 4) : below;
    setPos((p) => (p && p.top === top && p.left === left ? p : { top, left }));
  }, []);

  // Gerçek yükseklik bilinince bir kez daha yerleştir — çevrilen menü
  // ekrandan sarkmasın.
  useEffect(() => { if (open) place(); }, [open, place]);

  /* Kapanma/konum davranışı ORTAK kuralda (lib/utils/use-anchored-menu):
     menünün kendi kaydırması yok sayılır, dışarıdaki kaydırmada menü düğmeyi
     TAKİP eder, düğme ekrandan çıkarsa kapanır. Esc'te odak düğmeye döner. */
  const closeMenu = useCallback(() => { setOpen(false); btnRef.current?.focus(); }, []);
  useAnchoredMenu({ open, onClose: closeMenu, triggerRef: btnRef, menuRef, reposition: place });

  return (
    <>
      <IconButton
        ref={btnRef}
        size="sm"
        aria-label={label}
        title="Seçenekler"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => { if (!open) place(); setOpen((o) => !o); }}
        className={cn("bg-surface", open && "bg-surface-muted text-ink")}
      >
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <MoreHorizontal size={15} aria-hidden />}
      </IconButton>

      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: MENU_W }}
          className="anim-fade-down fixed z-[100] origin-top-right rounded-card border border-hairline bg-surface py-1 shadow-pop"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); a.onSelect(); }}
              className={cn(
                "flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13.5px] font-medium transition-colors duration-150 ease-standard",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-ring",
                a.danger ? "text-danger hover:bg-danger/10" : "text-ink hover:bg-surface-muted",
              )}
            >
              <a.icon size={14} className={cn("shrink-0", !a.danger && "text-muted")} aria-hidden />
              {a.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * ÜRETİM DÜĞMESİ — araç çubuğundaki renkli tek eylem.
 *
 * Bileşen DIŞARIDA: render içinde tanımlanan bileşen her çizimde yeniden
 * yaratılır ve React ağacı söker.
 *
 * Renk yalnız İKONDA ve onun yumuşak zemininde. Beş düğmenin beşi de dolu
 * renk olsaydı araç çubuğu bir oyuncak kutusuna dönerdi; kimlik ikonda, düzen
 * ortak çerçevede kalır.
 */
function CreateButton({
  icon: Icon, label, short, title, hex, busy, disabled, badge = true, onPick,
}: {
  icon: LucideIcon; label: string;
  /** Dar ekranda yazılan kısa ad (bkz. aşağıdaki iki span). */
  short?: string;
  title?: string; hex: string;
  busy?: boolean; disabled?: boolean;
  /** Artı rozeti — YALNIZ yeni bir kayıt üreten düğmelerde. */
  badge?: boolean;
  onPick: () => void;
}) {
  const name = title ?? `Yeni ${label.toLocaleLowerCase("tr")}`;
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      title={name}
      aria-label={name}
      className="inline-flex h-9 shrink-0 items-center gap-2 rounded-control border border-line bg-surface pl-1.5 pr-2.5 text-[13px] font-medium text-muted transition-[background-color,border-color,color,transform] duration-150 ease-standard hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring active:scale-[0.98] disabled:cursor-not-allowed disabled:text-subtle disabled:opacity-70 sm:pr-3 pointer-coarse:h-11"
    >
      {/* ARTI ROZETİ — düğmeler "Word'e git" gibi okunuyordu (2026-08-29:
          "şu an sanki tıklayınca Word'e gidecekmiş gibi duruyor"). Rozet
          eylemin ÜRETMEK olduğunu ikonun kendisinde söyler. */}
      <span className="relative shrink-0">
        <span
          className="grid size-6 place-items-center rounded-[6px]"
          style={{ backgroundColor: hex + "1F", color: hex }}
        >
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Icon size={14} strokeWidth={2} aria-hidden />}
        </span>
        {badge && (
          <span
            aria-hidden
            className="absolute -bottom-1 -right-1 grid size-3.5 place-items-center rounded-full text-white ring-2 ring-surface"
            style={{ backgroundColor: hex }}
          >
            <Plus size={9} strokeWidth={3.5} />
          </span>
        )}
      </span>
      {/* DAR EKRANDA KISA AD. Etiketler telefonda da yazılıyor — ikon tek
          başına okunmuyordu — ama beş uzun ad 360px'te satır başına ikiye
          düşüyor, yani üç satır ≈ 145px: içerik görünmeden ekranın büyük
          kısmı doluyordu. Kısa ad aynı işi bir satırda görür; tam cümle
          `title`/`aria-label`de olduğu gibi duruyor, bilgi kaybolmuyor. */}
      <span className="whitespace-nowrap sm:hidden">{short ?? label}</span>
      <span className="hidden whitespace-nowrap sm:inline">{label}</span>
    </button>
  );
}

/** Satırın tek meta satırı: tür · boyut · tarih (klasörde tür · içerik). */
function metaOf(it: DriveItem): string {
  return [
    it.kind.label,
    it.size ? humanSize(it.size) : null,
    it.type === "folder" ? it.note ?? null : it.date ? new Date(it.date).toLocaleDateString("tr-TR") : null,
  ].filter(Boolean).join(" · ");
}

/** Liste satırının ilk sütunu: küçük tür ikonu (ya da görsel önizlemesi) + ad.
 *  Dar ekranda sütunlar gizlenir; tür · boyut · tarih adın altında tek satır
 *  olarak yazar ki telefonda da dosyanın ne olduğu görünsün. */
function ItemName({ item }: { item: DriveItem }) {
  const Icon = item.kind.icon;
  /* KIRILAN KÜÇÜK GÖRSEL İZ BIRAKMIYORDU. Önizleme adresi sunucuda bir
     saatlik imzayla üretiliyor; sekme o kadar açık kalınca adres ölüyor ve
     `alt=""` olduğu için kutucuk SESSİZCE boşalıyordu — ne resim ne hata.
     Adres ölünce türün ikonu çizilir, satır hiçbir zaman boş kalmaz. */
  /* KIRILAN ADRESİ TUTUYORUZ, BAYRAK DEĞİL. Bayrak bir daha sıfırlanmıyordu:
     satırlar `key={it.key}` ile sabit olduğu için `router.refresh()` sunucudan
     TAZE imza getirse bile aynı ItemName örneği ayakta kalıyor, görsel geri
     gelmiyordu — ancak F5 ya da klasör değiştirmek kurtarıyordu. Adres
     değişince koşul kendiliğinden yeniden doğru olur. */
  const [brokenThumb, setBrokenThumb] = useState<string | null>(null);
  const inner = (
    <>
      {/* Kilit rozeti kabın DIŞINDA: ikon kutusu `overflow-hidden` ve köşeye
          binen rozet orada kırpılırdı. */}
      <span className="relative shrink-0">
        <span
          className="grid size-8 place-items-center overflow-hidden rounded-[6px]"
          style={{ backgroundColor: item.kind.hex + "1A", color: item.kind.hex }}
        >
          {item.thumbUrl && brokenThumb !== item.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.thumbUrl}
              alt=""
              /* `lazy`: önizleme adresi bugün ORİJİNAL dosyayı gösteriyor
                 (thumb_path henüz yazılmıyor), yani ekranda olmayan satırların
                 görselleri de tam boyutuyla iniyordu. */
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
              onError={() => setBrokenThumb(item.thumbUrl ?? null)}
            />
          ) : (
            <Icon size={15} strokeWidth={1.9} aria-hidden />
          )}
        </span>
        {/* GÖRÜNÜRLÜK HER EKRANDA. Kilit yalnız KART görünümündeki klasör
            kutucuğunda çiziliyordu; dosya, yazı, tablo ve bağlantı her zaman bu
            listeden geçtiği için "yalnız yönetici" olduğu HİÇBİR yerde
            yazmıyordu — anlamanın tek yolu ⋯ menüsünü açıp cümlenin yönüne
            bakmaktı. Liste görünümü ve arama klasörleri de buraya düşürüyor.
            Rozet karttakiyle birebir aynı (Tile'ın iconBadge'i). */}
        {item.restricted && (
          <span
            title="Yalnız yönetici görebilir"
            className="absolute -bottom-1 -right-1 grid place-items-center rounded-full bg-surface p-0.5 shadow-sm ring-1 ring-line"
          >
            <Lock size={10} strokeWidth={2.4} className="text-warning" aria-label="Yalnız yönetici görebilir" />
          </span>
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] font-medium text-ink" title={item.name}>
          {item.name}
        </span>
        {/* Arama sonucunda "nerede?" — yol her ekranda görünür. */}
        {item.path && (
          <span className="block truncate text-[12px] text-subtle" title={item.path}>{item.path}</span>
        )}
        <span className="block truncate text-[12px] text-muted sm:hidden">{metaOf(item)}</span>
      </span>
    </>
  );
  const cls =
    "flex min-w-0 items-center gap-2.5 rounded-control py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring";

  if (item.href && item.external) {
    return <a href={item.href} target="_blank" rel="noopener noreferrer" className={cls}>{inner}</a>;
  }
  if (item.href) return <Link href={item.href} className={cls}>{inner}</Link>;
  return (
    <button type="button" onClick={item.onOpen} disabled={!item.onOpen} className={cn(cls, !item.onOpen && "cursor-default")}>
      {inner}
    </button>
  );
}

/** İki bölümün ortak başlığı — Drive'ın "Klasörler / Dosyalar" ayrımı. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-subtle">
        {title}
      </h3>
      {children}
    </div>
  );
}

type SortKey = "name" | "kind" | "owner" | "date";

/**
 * LİSTE — Drive'ın varsayılanı: Ad · Tür · Sahibi · Tarih.
 *
 * Başlıklar SIRALANABİLİR (2026-08-29: "Ad, Tür, Sahibi, Tarih bunlar
 * listelenecek şekilde olmalı"). Varsayılan sıra "en yeni önce"; başlığa
 * tıklayınca o sütuna göre, tekrar tıklayınca ters çevrilir.
 */
function DriveList({
  items, memberNames, menu,
}: {
  items: DriveItem[];
  memberNames: Record<string, string>;
  menu: (_it: DriveItem) => React.ReactNode;
}) {
  const [sort, setSort] = useState<SortKey | null>(null);
  const [dir, setDir] = useState<"asc" | "desc">("asc");

  function toggle(k: SortKey) {
    if (k === sort) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(k); setDir("asc"); }
  }

  const rows = useMemo(() => {
    if (!sort) return items;   // dokunulmadıysa gelen sıra (en yeni önce)
    const key = (it: DriveItem) => {
      switch (sort) {
        case "kind":  return it.kind.label;
        case "owner": return it.ownerId ? memberNames[it.ownerId] ?? "" : "￿";
        case "date":  return it.date ?? "";
        default:      return it.name;
      }
    };
    return [...items].sort((a, b) => {
      const r = key(a).localeCompare(key(b), "tr");
      return dir === "asc" ? r : -r;
    });
  }, [items, memberNames, sort, dir]);

  return (
    <div className="overflow-hidden rounded-card border border-hairline bg-surface shadow-card">
      <div className="hidden grid-cols-[minmax(0,1fr)_120px_140px_100px_44px] gap-3 border-b border-line px-3 py-2 sm:grid">
        <SortHeader active={sort === "name"} dir={dir} onSort={() => toggle("name")}>Ad</SortHeader>
        <SortHeader active={sort === "kind"} dir={dir} onSort={() => toggle("kind")}>Tür</SortHeader>
        <SortHeader active={sort === "owner"} dir={dir} onSort={() => toggle("owner")}>Sahibi</SortHeader>
        <SortHeader active={sort === "date"} dir={dir} onSort={() => toggle("date")} align="right">Tarih</SortHeader>
        <span aria-hidden />
      </div>
      <ul className="divide-y divide-hairline">
        {rows.map((it) => (
          <li
            key={it.key}
            onContextMenu={openMenuOnContext}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 transition-colors duration-150 ease-standard hover:bg-surface-hover sm:grid-cols-[minmax(0,1fr)_120px_140px_100px_44px]"
          >
            <ItemName item={it} />
            <span className="hidden min-w-0 truncate text-[12.5px] text-muted sm:block">{it.kind.label}</span>
            <span className="hidden min-w-0 truncate text-[12.5px] text-muted sm:block">
              {it.ownerId ? memberNames[it.ownerId] ?? "—" : "—"}
            </span>
            <span className="hidden whitespace-nowrap text-right text-[12.5px] tabular-nums text-subtle sm:block">
              {it.date ? new Date(it.date).toLocaleDateString("tr-TR") : (it.note ?? "—")}
            </span>
            <span data-drive-menu="" className="flex items-center justify-end">{menu(it)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** IZGARA — Drive'ın kutuları: ikon solda, ad sağda. Görselde önizleme. */
function DriveGrid({
  items, leading, menu, memberNames, memberAvatars,
  renamingId, onRename, onCancelRename, busy,
}: {
  items: DriveItem[];
  /** Izgaranın BAŞINA konan kart — yeni klasör ad kutusu. */
  leading?: React.ReactNode;
  menu: (_it: DriveItem) => React.ReactNode;
  memberNames: Record<string, string>;
  memberAvatars: Record<string, string | null>;
  /** Adı KART İÇİNDE düzenlenen klasör. */
  renamingId?: string | null;
  onRename?: (_folder: DocFolder, _name: string) => void;
  onCancelRename?: () => void;
  busy?: string | null;
}) {
  return (
    <TileGrid row>
      {leading}
      {items.map((it) => {
        if (renamingId && it.folder?.id === renamingId) {
          const folder = it.folder;
          return (
            <FolderNameTile
              key={it.key}
              initialName={folder.name}
              placeholder="Klasör adı"
              busy={busy === `rn-${folder.id}`}
              onSave={(name) => onRename?.(folder, name)}
              onCancel={() => onCancelRename?.()}
            />
          );
        }
        const actions = menu(it);
        // Sahip: kimlik AVATARDAN okunur, ad METNİ yazılmaz (aşağıdaki not).
        const ownerId = it.ownerId;
        const ownerName = ownerId ? memberNames[ownerId] ?? null : null;
        return (
          /* ⋯ menüsü kartın KARDEŞİ: kart bir <a>/<button>, içine ikinci bir
             düğme giremez. Kartın sağında menü kadar boşluk bırakılır
             ([&>a]:pr-11) ki uzun ad düğmenin altında kalmasın. */
          <div
            key={it.key}
            onContextMenu={openMenuOnContext}
            /* `[&>div]:pr-11` de ŞART: adresi olmayan bir bağlantı kaydında
               `Tile` ne <a> ne <button>, düz bir <div> çiziyor — o satırda ⋯
               menüsü başlığın ÜSTÜNE biniyordu. */
            className={cn("relative min-w-0", actions && "[&>a]:pr-11 [&>button]:pr-11 [&>div]:pr-11")}
          >
            <Tile
              layout="row"
              href={it.href}
              external={it.external}
              onClick={it.href ? undefined : it.onOpen}
              title={it.name}
              /* Önce NE ZAMAN, sonra KİM. AD METNİ YAZILMAZ (2026-08-29):
                 kutucuğun meta satırı dar, ad tek harfe kırpılıyordu. Kimlik
                 avatardan okunur; tam ad title'dan ve sr-only metinden gelir. */
              metaNode={
                it.type === "folder" ? (
                  <span className="flex items-center gap-1.5">
                    {it.date && (
                      <span className="shrink-0 tabular-nums">
                        {new Date(it.date).toLocaleDateString("tr-TR")}
                      </span>
                    )}
                    {/* Ayraç yalnız iki yanı da doluyken çizilir. */}
                    {it.date && ownerId && ownerName && (
                      <span className="text-subtle" aria-hidden>·</span>
                    )}
                    {ownerId && ownerName && (
                      <>
                        {/* Kart üzerinde kişi bir KİMLİK İŞARETİDİR, portre
                            değil: "kim yaptı" anlaşılsın yeter. */}
                        <PersonAvatar
                          name={ownerName}
                          photoUrl={memberAvatars[ownerId] ?? null}
                          colorHex={personTone(ownerId).hex}
                          size="2xs"
                          title={ownerName}
                        />
                        <span className="sr-only">{ownerName}</span>
                      </>
                    )}
                  </span>
                ) : undefined
              }
              /* GÖRÜNÜRLÜK simgenin köşesinde — Drive da klasörün paylaşım
                 durumunu böyle gösterir. */
              iconBadge={
                it.restricted ? (
                  <Lock
                    size={10}
                    strokeWidth={2.4}
                    className="text-warning"
                    aria-label="Yalnız yönetici görebilir"
                  />
                ) : undefined
              }
              meta={metaOf(it)}
              photoUrl={it.thumbUrl ?? undefined}
              icon={it.kind.icon}
              colorHex={it.kind.hex}
            />
            {actions && (
              <span
                data-drive-menu=""
                className="absolute right-1.5 top-1/2 z-[3] flex -translate-y-1/2 items-center"
              >
                {actions}
              </span>
            )}
          </div>
        );
      })}
    </TileGrid>
  );
}

/**
 * YENİDEN ADLANDIR PENCERESİ — kart görünümünün DIŞINDA kalan durumlar için.
 *
 * Kart görünümündeki klasör adı hâlâ kendi kartında değişir (FolderNameTile);
 * ama liste görünümünde ve arama sonucunda o kart ekranda yoktur, tablonun da
 * hiç kartı yoktur. Eskiden bu satır ya hiçbir şey yapmıyor ya da kullanıcıyı
 * zorla kart görünümüne atıp aramasını siliyordu.
 */
/**
 * MAİL İLE GÖNDER — bir kaydı e-posta ile paylaşma penceresi.
 *
 * Sıraç (2026-09-12): "Klasörün içine diyelim rapor veya sunum ekledik,
 * onların da yanına mail atılma ibaresi olsun, mail atalım. Calendar'daki gibi."
 *
 * Takvimin dış katılımcı akışıyla aynı dili konuşur: adresler tek tek çip
 * olarak eklenir (virgül, boşluk ve Enter ayırır), sonuç "kime gitti / kime
 * gitmedi" diye ayrı ayrı yazılır. Dosya EK olarak değil, süreli bir indirme
 * bağlantısı olarak gider — gerekçesi lib/email/templates/document-share.ts'te.
 */
function ShareDialog({
  item, members, onClose,
}: {
  item: DriveItem;
  /** Sistemdeki kişiler — takvimdeki davet akışıyla aynı seçici. */
  members: Member[];
  onClose: () => void;
}) {
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [emails, setEmails] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [sending, startSend] = useTransition();

  /* Adres kutusu: virgül, noktalı virgül, boşluk ve Enter hepsi ayırıcıdır.
     Kullanıcı adres listesini bir yerden yapıştırdığında tek tek ayıklamak
     zorunda kalmasın. */
  function commitDraft(raw: string): void {
    const parts = raw.split(/[,;\s]+/).map((p) => p.trim()).filter(Boolean);
    if (!parts.length) return;
    setEmails((prev) => [...new Set([...prev, ...parts])]);
    setDraft("");
    setError(null);
  }

  function handleSend() {
    /* Kutuda yazılı kalmış adres de gitsin: kullanıcı Enter'a basmayı unutup
       doğrudan "Gönder"e basıyor ve adresi kaybediyordu. */
    const pending = draft.split(/[,;\s]+/).map((p) => p.trim()).filter(Boolean);
    const all = [...new Set([...emails, ...pending])];
    if (!all.length && !pickedIds.length) {
      setError("En az bir kişi seçin ya da e-posta adresi girin.");
      return;
    }
    setError(null);
    setResult(null);
    startSend(async () => {
      const res = await sendDocumentByEmail(item.type as ShareItemType, item.id, {
        memberIds: pickedIds,
        recipients: all,
        note: note.trim() || null,
      });
      if ("error" in res) { setError(res.error); return; }
      setEmails(all);
      setDraft("");
      const parts: string[] = [];
      if (res.sent.length) parts.push(`${res.sent.join(", ")} adresine gönderildi.`);
      if (res.failed.length) {
        /* Sebep de yazılır: "adresi tanımlı değil" ile "sunucu reddetti" aynı
           şey değil; kullanıcı hangisini düzelteceğini bilsin. */
        parts.push(
          `Gönderilemedi: ${res.failed.map((f) => `${f.to} (${f.reason})`).join(" · ")}`,
        );
      }
      setResult(parts.join(" ") || "Gönderilecek adres bulunamadı.");
    });
  }

  /* Pencerede de NE GÖNDERİLECEĞİ yazılır — kullanıcı dışarıdan birine
     yollamadan önce bilsin. Üç durum var ve üçü farklı şey gönderiyor. */
  const isFolder = item.type === "folder";
  /* Mail DOSYA GÖNDERMEZ, panele DAVET eder. Kullanıcı göndermeden önce bunu
     bilsin: "ek gitti mi?" sorusu sonradan gelmesin. */
  const explainer = isFolder
    ? "Mail, klasörün içindekileri tanıtır ve alıcıyı panelde bu klasöre götürür. Dosya eki gönderilmez."
    : "Mail, alıcıyı panelde bu kaydın durduğu yere götürür. Dosya eki gönderilmez.";

  return (
    <Overlay
      open
      onClose={onClose}
      title={isFolder ? "Klasörü paylaş" : "Paylaş"}
      hint={item.name}
      size="sm"
      dismissOnBackdrop={false}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={sending}>Kapat</Button>
          <Button size="sm" onClick={handleSend} loading={sending}>
            {!sending && <Send size={13} aria-hidden />} Gönder
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {/* SİSTEMDEKİ KİŞİLER — takvimdeki davet akışının aynısı. Adresini
            yazdırmak yerine kişiyi seçtiriyoruz: adres kimlikten çözülüyor,
            yani kişinin bildirim adresi değişse bile paylaşım doğru yere
            gider. Adresi tanımlı olmayan kişi sessizce düşmez, sonuçta yazar. */}
        <Field label="Kime" htmlFor="share-people" hint="Ekipten kişi seçin.">
          <div id="share-people">
            <MemberMultiSelect
              members={members}
              selected={pickedIds}
              onChange={setPickedIds}
              placeholder="Kişi seç"
            />
          </div>
        </Field>

        <Field label="Ekip dışından e-posta" htmlFor="share-mail" hint="Enter ya da virgül ile birden çok adres eklenir.">
          <TextInput
            id="share-mail"
            type="email"
            inputMode="email"
            placeholder="ornek@firma.com"
            value={draft}
            disabled={sending}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "," || e.key === ";") {
                e.preventDefault();
                commitDraft(draft);
              }
            }}
            onBlur={() => commitDraft(draft)}
          />
        </Field>

        {emails.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {emails.map((e) => (
              <span
                key={e}
                className="inline-flex items-center gap-1 rounded-control bg-brand-soft px-2 py-1 text-[12.5px] font-medium text-brand-strong"
              >
                {e}
                <button
                  type="button"
                  onClick={() => setEmails((prev) => prev.filter((x) => x !== e))}
                  disabled={sending}
                  aria-label={`${e} adresini çıkar`}
                  className="tap-target rounded text-brand-strong/70 transition-colors duration-150 ease-standard hover:text-brand-strong"
                >
                  <X size={12} aria-hidden />
                </button>
              </span>
            ))}
          </div>
        )}

        <Field label="Not" htmlFor="share-note" hint="İsteğe bağlı — mailin içinde yazar.">
          <TextArea
            id="share-note"
            rows={3}
            placeholder="Merhaba, bu klasörü sizin için hazırladım; bakabilir misiniz?"
            value={note}
            disabled={sending}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>

        <p className="text-[12px] leading-relaxed text-subtle">{explainer}</p>

        {error && <p className="text-[12.5px] font-medium text-danger">{error}</p>}
        {result && <p className="text-[12.5px] font-medium text-success">{result}</p>}
      </div>
    </Overlay>
  );
}

function RenameDialog({
  item, busy, onSave, onCancel,
}: {
  item: DriveItem;
  busy: boolean;
  onSave: (_name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(item.name);
  const clean = name.trim();

  return (
    <Overlay
      open
      onClose={onCancel}
      title="Yeniden adlandır"
      size="sm"
      dismissOnBackdrop={false}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>Vazgeç</Button>
          <Button size="sm" onClick={() => onSave(clean)} loading={busy} disabled={!clean}>
            Kaydet
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); if (clean) onSave(clean); }}>
        <TextInput
          autoFocus
          aria-label={item.type === "folder" ? "Klasör adı" : "Tablo adı"}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          disabled={busy}
        />
      </form>
    </Overlay>
  );
}

/**
 * Klasör adını KARTIN YERİNDE yazar — yeni klasör için de, yeniden adlandırma
 * için de aynı kart.
 *
 * Sıraç (2026-08-29): "Klasörü yeniden adlandırmak için üstte bu kadar büyük
 * şeyin çıkmasına gerek var mı? Neden klasörde yapamıyoruz bunu?"
 */
function FolderNameTile({
  initialName, placeholder, busy, onSave, onCancel,
}: {
  initialName: string;
  placeholder: string;
  busy: boolean;
  onSave: (_name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initialName);
  const commit = () => { if (name.trim()) onSave(name.trim()); };

  return (
    <div className="flex min-w-0 items-center gap-1 rounded-card border border-brand-ring bg-surface px-2 py-2 shadow-card">
      <TextInput
        autoFocus
        aria-label="Klasör adı"
        placeholder={placeholder}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") onCancel();
        }}
        onFocus={(e) => e.currentTarget.select()}
        className="h-8 min-w-0 flex-1 font-medium"
      />
      <IconButton
        size="sm"
        aria-label="Kaydet"
        title="Kaydet"
        onClick={commit}
        disabled={busy || !name.trim()}
        className="text-brand hover:text-brand-strong"
      >
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Check size={15} aria-hidden />}
      </IconButton>
      <IconButton size="sm" aria-label="Vazgeç" title="Vazgeç" onClick={onCancel}>
        <X size={15} aria-hidden />
      </IconButton>
    </div>
  );
}
