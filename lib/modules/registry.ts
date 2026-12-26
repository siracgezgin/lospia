/**
 * Modül dizini — "ne nerede?" sorusunun TEK kaynağı.
 *
 * KURAL 1: isim-only başlık yok. Her kayıt çalışan bir ekrana gider; hazır
 * olmayan bir alan burada hiç listelenmez.
 * KURAL 2: tek isim — buradaki `title`, sidebar etiketi ve AppHeader
 * PAGE_TITLES ile birebir aynıdır. Aynı rotaya ikinci bir isimle kart açılmaz.
 * KURAL 4 (2026-08-20): sayfa ADLARI İNGİLİZCE, içerik Türkçe. Aslı Hanım:
 * "Bunu İngilizce yapabiliriz, Türkçe olması şart değil, o kadar İngilizce
 * herkes biliyor." Karma dil profesyonel görünmüyor — başlık/etiket seviyesi
 * tamamen İngilizce, açıklama ve gövde metni tamamen Türkçe.
 * KURAL 3: bir rota bu dizinde en fazla BİR kez geçer. Segment/filtre
 * varyantları (?segment=, ?provider=) ayrı kart olmaz; hedef sayfanın kendi
 * filtresi olarak yaşar.
 *
 * KURAL 5 (2026-08-24): kartlarda SAYAÇ YOK. Hub bir dizindir, gösterge
 * paneli değil (Aslı Hanım: "boş hesap istemiyorum").
 *
 * Tüketiciler: /home kısayol ızgarası (role göre filtreler) ve /modules
 * genel-bakış hub'ı. UI is Turkish; no technical enum values reach the user.
 */

import {
  AnnualGlyph, ArchiveGlyph, BoardGlyph, CalcGlyph, CalendarGlyph, ClockGlyph, ContactGlyph, CubeGlyph, DressGlyph,
  FilesGlyph, GearGlyph, LayersGlyph, ListGlyph, MailGlyph, ReportGlyph, ShieldGlyph, TargetGlyph, TrashGlyph, WalletGlyph,
  type AppIcon,
} from "@/components/icons/glyphs";
import { HUE } from "@/lib/design/hues";

/** Kim GÖRÜR: "all" = tüm üyeler (düzenleme yetkisi ekran içinde isAdmin ile
 *  daralır — "herkes görsün, yönetici müdahale etsin"), "admin" = yalnız
 *  owner/admin (veri düzeyinde de kapalı: Finans, Arşiv, Çöp…). */
export type ModuleAccess = "all" | "admin";

/** Sidebar ve hub ile aynı bölüm dili — ÜÇ sabit grup.
 *  Beş grup vardı; ikisinde tek madde duruyordu ("Product" → yalnız
 *  Collection, "Relations" → yalnız CRM). Tek maddelik başlık bir yapı değil,
 *  bir engel: göz beş başlık okuyup on iki maddeyi buluyordu. Ofis ve CRM
 *  ürünle aynı gruba girdi. (Aslı Hanım, 2026-08-24: "olabildiğince sade
 *  anlaşılır olmalı"; ayrıca CLAUDE.md'nin "3 sabit grup" kuralı.) */
export type ModuleGroup = "calisma" | "urun" | "yonetim";

export interface ModuleEntry {
  key: string;
  /** Kanonik isim — sidebar + AppHeader PAGE_TITLES ile birebir aynı. */
  title: string;
  description: string;
  href: string;
  /** Modülün simgesi ve rengi — menü, sayfa başlığı ve dizin buradan okur. */
  icon: AppIcon;
  hex: string;
  access: ModuleAccess;
  group: ModuleGroup;
}

export const MODULE_GROUP_TITLES: Record<ModuleGroup, string> = {
  calisma: "Core Operations",
  urun: "Product & Office",
  yonetim: "Admin",
};

export const MODULE_DIRECTORY: ModuleEntry[] = [
  // ── Çalışma — günlük ritim ve iş takibi ───────────────────────────────────
  {
    key: "planning",
    title: "Calendar",
    description: "Tek takvim — haftalık toplantı ızgarası, ay ve yıl görünümü aynı ekranda.",
    href: "/planning",
    icon: CalendarGlyph,
    hex: HUE.red,
    access: "all",
    group: "calisma",
  },
  /* ANNUAL PLAN — yıllık plan takvimi (Sıraç, 26.12.2026: "Sol menüde bir
     başlık açar mısın, oraya da şuradaki gibi bize yıllık bir takvim ekle,
     planlamamı buradan yapabilirim."). Calendar toplantıların takvimi; bu
     ise yılın içerik planı (bülten · sosyal medya · kampanya · koleksiyon).
     Adı Calendar'la karışmasın diye "Annual Plan". */
  {
    key: "annual-plan",
    title: "Annual Plan",
    description: "Yılın planı — bülten, sosyal medya, kampanya ve koleksiyon ay ay.",
    href: "/annual-plan",
    icon: AnnualGlyph,
    hex: HUE.violet,
    access: "all",
    group: "calisma",
  },
  /* ORDER REVIEW DİZİNDEN KALKTI (06.11.2026) — föyün "Toplantı notları"
     sekmesi oldu (bkz. components/production/SheetMeetingNotes). */
  {
    key: "board",
    title: "Board",
    description: "Görev panosu — sürükle-bırak durum takibi.",
    href: "/board",
    icon: BoardGlyph,
    hex: HUE.blue,
    access: "all",
    group: "calisma",
  },
  {
    key: "list",
    title: "List",
    description: "Tüm görevler tablo halinde — filtrele, sırala, düzenle.",
    href: "/list",
    icon: ListGlyph,
    hex: HUE.teal,
    access: "all",
    group: "calisma",
  },
  {
    key: "dashboard",
    title: "Reports",
    description: "Departman ve durum bazlı özetler, gecikme analizi.",
    href: "/dashboard",
    icon: ReportGlyph,
    hex: HUE.orange,
    access: "all",
    group: "calisma",
  },

  // ── Ürün — koleksiyon / föy çekirdeği ─────────────────────────────────────
  {
    key: "collection",
    title: "Collection",
    description: "Üretim föyleri, kategoriler, ölçüler ve fotoğraflar.",
    href: "/collection",
    icon: DressGlyph,
    hex: HUE.gold,
    access: "all",
    group: "urun",
  },
  {
    key: "maliyet",
    title: "Cost",
    description: "Ürün başına birim maliyet, kalem kalem: kumaş, dikim, fermuar, kalıp, genel giderler.",
    href: "/collection/maliyet",
    icon: CalcGlyph,
    hex: HUE.teal,
    access: "all",
    group: "urun",
  },
  {
    key: "odeme",
    title: "Payment Table",
    description: "Usta başına ödeme — hangi usta hangi ürünü dikti, ne kadar ödenecek.",
    href: "/collection/odeme",
    icon: WalletGlyph,
    hex: HUE.green,
    access: "all",
    group: "urun",
  },

  /* GOALS — kişi × ay hedefleri (20240340).
     Aslı Hanım (2026-09-07, sesli mesaj): "Her insanın o bir ay içindeki
     hedefi, ikinci aydaki hedefi, üçüncü aydaki hedefi… Oraya onu ben
     yazdığım zaman her gün herkesin saati de çıkacak, sorumluluğu da çıkacak.
     BEN ARAYA İŞ SOKMAYACAĞIM."
     Takvim'in altına sekme olarak girmedi: Calendar "hangi gün hangi
     toplantı"yı, burası "hangi kişi hangi ay ne hedefliyor"u söyler. */
  {
    key: "goals",
    title: "Goals",
    description: "Kişi başına aylık hedefler — bu ay, gelecek ay, sonraki ay.",
    href: "/goals",
    icon: TargetGlyph,
    hex: HUE.magenta,
    access: "all",
    group: "calisma",
  },

  // ── AF Teamwork — ekibin ortak çalışma alanı ──────────────────────────────
  // Aslı Hanım (2026-08-28): "Sen onun adını AF Teamwork diye çevir. Bizim
  // teamwork bütün çalışmalarımız burada olsun." Sheets ve Library sol bardan
  // kalktı; ikisi de AF Teamwork'ün giriş kutucuğu. Hub'da yine listelenirler
  // çünkü ikisi de çalışan bir ekran ve hub bir DİZİNdir.
  {
    key: "documents",
    title: "AF Teamwork",
    description: "Ekibin çalışma dosyaları — klasörler, tablolar ve dış bağlantılar.",
    href: "/documents",
    icon: FilesGlyph,
    hex: HUE.orange,
    access: "all",
    group: "urun",
  },
  /* NEWSLETTER PLAN — haftalık bültenin aylık planı (06.11.2026 toplantısı).
     AF Teamwork'ün kutucuğudur; sol menüde satırı yok. Gönderim panelde
     değil (afcom-seo/27_bulten). */
  {
    key: "newsletter",
    title: "Newsletter Plan",
    description: "Haftalık bülten planı — her bültenin sırası, ürünleri ve story'si.",
    href: "/newsletter",
    icon: MailGlyph,
    hex: HUE.blue,
    access: "all",
    group: "urun",
  },
  /* STOCK — üç yerin stoğu tek yerde (9.11.2026, Aslı Hanım: "çok önemli").
     Eski stok programının (Dynamics) defter mantığı: her işlem bir hareket,
     eldeki adet hareketlerin toplamı. Sol menüde Product & Office altında. */
  {
    key: "stock",
    title: "Stock",
    description: "Market 212 İstanbul, Çeşme ve online stok tek yerde — satış, giriş, transfer, sayım.",
    href: "/stock",
    icon: CubeGlyph,
    hex: HUE.green,
    /* ŞİMDİLİK YALNIZ YÖNETİCİ (Sıraç, 17.11.2026): "Aslı Hanım görüp
       onayladıktan sonra diğerlerine açabiliriz." Veri düzeyinde de kapalı
       (20240376). Açarken: burası "all", sayfa requireModuleMember,
       lib/actions/stock.ts STOCK_ADMIN_ONLY=false + yeni RLS migration'ı. */
    access: "admin",
    group: "urun",
  },
  {
    key: "collection-data",
    title: "Product Data",
    description: "Sezon, usta ve hammadde — föyleri ve maliyeti besleyen tanımlar.",
    href: "/collection/veri",
    icon: LayersGlyph,
    hex: HUE.olive,
    access: "all",
    group: "urun",
  },
  /* CRM = AF'nin istediği FİHRİST. Aslı Hanım (2026-09-07): "Bizim bu operasyon
     sistemimizde bir fihristimiz var mı?… Admin değil de şu Product and Office,
     buraya bir tane fihrist koyabilirsin." Sıraç: "Aslında CRM'e eklemiştim
     ben." AF: "ORAYA EKLEYEBİLİRİZ." — yani ikinci bir modül değil; eksik olan
     CRM'in GİRİŞİYDİ ("Bu CRM'e böyle giremezsin"). Giriş artık kategori
     kutucukları (Celebrity · Basın · VIP · Outsource · Toplantılar · Dış ekip ·
     Üretim · Ekibimiz · Dernekler) — Sabri Bey, Meral Hanım ve Berna Hanım
     oraya kaydedilir. Aynı rota iki adla listelenmez (KURAL 2). */
  {
    key: "crm",
    title: "CRM",
    description: "Fihrist — selebriti, basın, VIP, outsource ve dış ekip tek rehberde.",
    href: "/crm",
    icon: ContactGlyph,
    hex: HUE.magenta,
    access: "all",
    group: "urun",
  },

  // ── Yönetim — yalnız yönetici (veri düzeyinde de kapalı) ──────────────────
  // Admin Board buraya AİT: sol menüde Yönetim bölümündeyken hub'da Çalışma
  // bölümünde duruyordu ve aynı ekran iki ayrı yere bağlı görünüyordu
  // (2026-08-29: "bazı başlıklar başka yerlerde tekrarlanmamalı").
  {
    key: "admin-board",
    title: "Admin Board",
    description: "Yönetici görünümü — sorumluya göre kolonlar ve gizli görevler.",
    href: "/admin-board",
    icon: ShieldGlyph,
    hex: HUE.navy,
    access: "admin",
    group: "yonetim",
  },
  /* Finance KALDIRILDI (Sıraç, 17–18.11.2026: "Finance kısmı gereksiz, boşa
     düştü… bu hâlen var"). Ödemeler Collection → Payment Table'da izleniyor;
     /finance oraya yönlenir. `finance_payments` tablosu ve yedeği DURUR. */
  {
    key: "activity",
    title: "Activity Log",
    description: "Kim, ne zaman, ne yaptı — tüm görev hareketleri.",
    href: "/activity",
    icon: ClockGlyph,
    hex: HUE.plum,
    access: "admin",
    group: "yonetim",
  },
  {
    key: "archive",
    title: "Archive",
    description: "Arşivlenen ve eski tamamlanmış görevler.",
    href: "/archive",
    icon: ArchiveGlyph,
    hex: HUE.olive,
    access: "admin",
    group: "yonetim",
  },
  {
    key: "trash",
    title: "Trash",
    description: "Silinen görevler — geri al ya da kalıcı sil.",
    href: "/trash",
    icon: TrashGlyph,
    hex: HUE.red,
    access: "admin",
    group: "yonetim",
  },
  {
    key: "settings",
    title: "Settings",
    description: "Üyeler, davetler, departmanlar ve çalışma alanı.",
    href: "/settings",
    icon: GearGlyph,
    hex: HUE.slate,
    access: "admin",
    group: "yonetim",
  },
];

/** Tek kayıt erişimi — hub kartları başlık/ikonu buradan okur (tek isim kuralı). */
export function getModuleEntry(key: string): ModuleEntry {
  const entry = MODULE_DIRECTORY.find((m) => m.key === key);
  if (!entry) throw new Error(`MODULE_DIRECTORY içinde '${key}' yok`);
  return entry;
}

/** Role göre filtrelenmiş dizin — /home kısayol ızgarasının veri kaynağı. */
export function modulesForRole(isAdmin: boolean): ModuleEntry[] {
  return MODULE_DIRECTORY.filter((m) => m.access === "all" || isAdmin);
}

/* ESKİ DEPARTMAN-KART MODELİ SİLİNDİ (12.09.2026, kullanıcı onayıyla).
   /modules o kartları çizmeyi bırakmıştı: 18 bağlantı yalnız 8 rotaya
   gidiyor, aynı ekranlara farklı isimlerle ikinci-üçüncü kapılar açıyordu
   ("her şey her yerde" karmaşasının kaynağı). Tip ve boş dizi yalnız
   components/modules/DepartmentCard derlensin diye duruyordu; o dosya da
   silindiği için blok tümüyle kalktı.
   Tek kaynak MODULE_DIRECTORY'dir (yukarıda). */
