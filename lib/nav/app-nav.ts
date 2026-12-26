/**
 * UYGULAMA GEZİNMESİNİN TEK KAYNAĞI.
 *
 * Sıraç (2026-08-29): "Sol taraf dümdüz yazı gibi duruyor, ayırt edilemiyor…
 * bir yandan operasyon paneli bir yandan ayarlar… birbiriyle entegre olan
 * şeyler aynı yerde olmalı, bazı başlıklar başka yerlerde tekrarlanmamalı."
 *
 * İki ayrı liste vardı — sol menü kendi etiketlerini, mobil alt gezinme kendi
 * etiketlerini yazıyordu — ve ikisi de MODULE_DIRECTORY'den bağımsızdı. Aynı
 * ekran üç yerde üç kez tanımlanınca "tek isim" kuralı elle korunmak zorunda
 * kalıyordu. Artık her satır registry kaydından türer: başlık ve ikon TEK
 * yerden gelir, sol menü ile mobil menü ASLA ayrışamaz.
 *
 * Bölümleme mantığı — kullanıcının işine göre, üç sabit grup:
 *   Core Operations  → günün ritmi: bugün ne yapacağım, ne zaman, nerede duruyor
 *   Product & Office → üzerinde çalışılan şeyler: koleksiyon, dosyalar, kişiler
 *   Admin            → YALNIZ yöneticinin müdahale ettiği yüzeyler (üyede hiç
 *                      çizilmez): yönetici panosu, para, çalışma alanı ayarları
 *
 * "Operation Modules" hiçbir gruba girmez: o bir modül değil, modüllerin
 * DİZİNİ. Grup içinde dururken "Ayarlar'ın yanındaki panel" gibi okunuyordu;
 * artık menünün altında, ayraçla ayrılmış tek bir kapı.
 */

import { GridGlyph, HomeGlyph, type AppIcon } from "@/components/icons/glyphs";
import { HUE } from "@/lib/design/hues";
import { getModuleEntry, MODULE_GROUP_TITLES } from "@/lib/modules/registry";

export interface NavLink {
  href: string;
  label: string;
  icon: AppIcon;
  /** Simge kutusunun rengi (bkz. components/icons/IconTile). */
  hex: string;
  /** true → yalnız owner/admin görür (veri düzeyinde de kapalı ekranlar). */
  adminOnly: boolean;
}

export interface NavSection {
  title: string;
  items: NavLink[];
}

/** Registry kaydını gezinme satırına çevirir — isim/ikon/erişim TEK kaynaktan. */
function link(key: string): NavLink {
  const m = getModuleEntry(key);
  return { href: m.href, label: m.title, icon: m.icon, hex: m.hex, adminOnly: m.access === "admin" };
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: MODULE_GROUP_TITLES.calisma,
    items: [
      // Ana Sayfa registry'de yoktur: hub'ın kendisi de oraya bağlı, dizinde
      // ikinci kez kart açmak "her şey her yerde"nin ta kendisi olurdu.
      { href: "/home", label: "Home Page", icon: HomeGlyph, hex: HUE.brand, adminOnly: false },
      link("planning"),
      /* Annual Plan (Sıraç, 26.12.2026: "sol menüde bir başlık açar mısın")
         — Calendar'ın hemen altında: ikisi de takvim, biri hafta biri yıl. */
      link("annual-plan"),
      /* ORDER REVIEW MENÜDEN KALKTI (Aslı Hanım, 06.11.2026): "Buradan order
         review kalkıyor, Collection'ın içine giriyor." Ürünün değerlendirmesi
         artık föyündeki "Toplantı notları" sekmesinde. */
      link("board"),
      /* LIST — Reports'un yerine.
         Sıraç (2026-08-29): "Reports / size atanan işler ve teslim tarihleri
         yerine List gelecek." Üyeye Reports'un anlattığı şey (bana atanan
         işler + teslim tarihleri) zaten List'in tablosuydu; menüde iki kapı
         aynı soruyu cevaplıyordu. Raporlar artık List'in şeridindeki son
         sekmedir (bkz. components/shared/SurfaceTabs) — kendi rotasında
         yaşamaya devam eder, menüde ikinci bir başlık açmaz. */
      link("list"),
      /* GOALS SOL MENÜDE YOK. Sıraç (2026-09-08): "Goals'ı Board ile
         birleştirip seçenek koyalım; aynı sayfa duplicate edilmiş gibi."
         İki modül de kişi kutucuklarıyla açılınca menüde iki kapı aynı
         ızgarayı gösteriyordu. Hedefler artık Board'da kişinin ikinci
         sekmesi; /modules dizininde kaydı duruyor (çalışan bir ekran). */
    ],
  },
  {
    title: MODULE_GROUP_TITLES.urun,
    /* Stock menüde (Sıraç, 17.11.2026: "Operation Modules değil, Product &
       Office altına ekle") — ekip her gün satış ve giriş için açacak. */
    items: [link("collection"), link("stock"), link("documents"), link("crm")],
  },
  {
    // Üyede bu bölüm HİÇ çizilmez (aşağıdaki filtre boş bölümü düşürür).
    title: MODULE_GROUP_TITLES.yonetim,
    /* FINANCE MENÜDEN KALKTI (Sıraç, 17.11.2026: "Finance kısmı gereksiz,
       boşa düştü"). Ekran ve veri duruyor; Operation Modules dizininden
       açılır. Satış ve ciro artık Stock → Satışlar'da. */
    items: [link("admin-board"), link("settings")],
  },
];

/** Menünün altındaki dizin kapısı — bir modül değil, modüllerin haritası. */
export const NAV_DIRECTORY: NavLink = {
  href: "/modules",
  label: "Operation Modules",
  icon: GridGlyph,
  hex: HUE.gray,
  adminOnly: false,
};

/** Role göre görünür bölümler; içi boşalan bölüm hiç çizilmez. */
export function navSectionsForRole(isAdmin: boolean): NavSection[] {
  return NAV_SECTIONS.map((s) => ({
    ...s,
    items: s.items.filter((i) => !i.adminOnly || isAdmin),
  })).filter((s) => s.items.length > 0);
}

/**
 * MENÜDE SATIRI OLMAYAN ROTALARIN SAHİBİ.
 *
 * Bazı ekranlar kendi rotasında yaşar ama menüde kendi satırı YOKTUR — çünkü
 * bir başka yüzeyin sekmesi ya da alt sayfasıdır (tek rota = tek isim kuralı,
 * ikinci kapı açmıyoruz). Eşleme olmadan o sayfalarda menüde hiçbir satır
 * yanmıyor, kullanıcı "neredeyim?" sorusunu kaybediyordu.
 *
 * Anahtar bir ÖNEK'tir: "/x" hem "/x" hem "/x/…" ile eşleşir. Değer, menüde
 * yanacak satırın href'idir ve NAV_SECTIONS içinde GERÇEKTEN bulunmalıdır.
 */
/**
 * Bir rota HANGİ sol menü satırına aittir.
 *
 * TEK KAYNAK: hem sol menünün hangi satırı yakacağını, hem kırıntı yolunun
 * "üst" halkasını bu liste belirler (bkz. lib/nav/parent-path.ts). Eskiden iki
 * ayrı liste vardı ve AYRIŞMIŞLARDI — /reports burada List'e, parent-path'te
 * Dashboard'a bağlıydı; menüde List yanarken kırıntı yolu Reports yazıyordu
 * (Sıraç, 12.09.2026: "bazısı eksik, bazısı bozuk"). Tek liste, tek cevap.
 */
export const ROUTE_OWNER: ReadonlyArray<readonly [prefix: string, owner: string]> = [
  // Raporlar List yüzeyinin son sekmesidir (bkz. components/shared/SurfaceTabs).
  ["/dashboard", "/list"],
  // Kişi bazlı tek sayfa rapor — Raporlar'ın alt sayfası, yani yine List.
  ["/reports", "/list"],
  // Sheets sol bardan kalktı; AF Teamwork'ün kutucuğudur.
  // (Library henüz bir rota DEĞİL — açıldığında buraya "/library" satırı
  //  eklenir; olmayan rota için ölü satır tutmuyoruz.)
  ["/sheets", "/documents"],
  // Newsletter Plan da AF Teamwork'ün kutucuğu (06.11.2026).
  ["/newsletter", "/documents"],
  // Müşteri CRM'i (yalnız izinli dört kişi) CRM'in kutusundan açılır.
  ["/customers", "/crm"],
  // Üretim Föyü editörü Koleksiyon'dan açılır; kendi menü satırı yoktur.
  ["/production", "/collection"],
  /* Eski Order Review sayfaları — kayıtlar föylere taşınana kadar adresle
     açılır; menü satırı yok, Collection yanar. */
  ["/collection/siparis", "/collection"],
  // Pano kuralları — Pano'nun kurallar panelinden açılan alt sayfa.
  ["/rules", "/board"],
  // Görev detayı tam sayfa açılabilir; işlerin listelendiği yüzey List'tir.
  ["/tasks", "/list"],
  /* GOALS sol menüden kalktı (Board'un ikinci sekmesi oldu) ama kendi rotası
     çalışıyor. Sahibi yazılmayınca menüde hiçbir satır yanmıyor ve kırıntı
     yolu tek halkaya düşüyordu — kullanıcı oraya nereden geldiğini göremiyordu. */
  ["/goals", "/board"],
  /* Hareket kaydı · Arşiv · Çöp: /modules hub'ından ve profil menüsünden
     açılan YÖNETİCİ yüzeyleri. Menüde kendi satırları yok (Admin bölümü üç
     satırla sınırlı) — hepsi Ayarlar'ın yanında yaşar, o yüzden orada yanar.
     Eşleme olmadan masaüstünde hiçbir satır, telefonda ise "Menu" sekmesi de
     yanmıyordu (menuActive activeHref'e bağlı). */
  ["/activity", "/settings"],
  ["/archive", "/settings"],
  ["/trash", "/settings"],
];

/**
 * Aktif satır = EN UZUN eşleşen href (tek kazanan).
 * /collection/maliyet açıkken hem Collection hem Cost yanmasın diye.
 */
export function activeNavHref(pathname: string): string | null {
  const owned = ROUTE_OWNER.find(
    ([prefix]) => pathname === prefix || pathname.startsWith(prefix + "/"),
  );
  if (owned) return owned[1];

  return (
    [...NAV_SECTIONS.flatMap((s) => s.items), NAV_DIRECTORY]
      .map((i) => i.href)
      .filter((h) => pathname === h || pathname.startsWith(h + "/"))
      .sort((a, b) => b.length - a.length)[0] ?? null
  );
}
