"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import {
  DndContext, closestCenter, MouseSensor, TouchSensor, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Boxes, ChevronLeft, ClipboardList, ExternalLink, FileDown, FileSpreadsheet, FolderInput, FolderPlus, Footprints, Globe, GripVertical, Handbag, Image as ImageIcon, LayoutGrid, Loader2, Pencil, Plus, Printer, RotateCcw, Rows3, Scissors, Search, ShieldCheck, Shirt, SwatchBook, Trash2, Upload, X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { deleteProductionSheet } from "@/lib/actions/production";
import { useConfirm } from "@/components/ui/useConfirm";
import { DownloadLink } from "@/components/ui/DownloadLink";
import { CoverImageButton } from "./CoverImageButton";
import { Button, IconButton } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/Field";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
/* Sekme şeridi ve ikincil düğme görünümü ortak: Koleksiyon, Maliyet ve Ödeme
   aynı araç çubuğunu çizsin (sınıf iki dosyada ayrı ayrı yazılıyordu). */
import { CollectionTabs, secondaryBtnCls } from "./PaymentTable";
import { SeasonSwitch, type SwitchSeason } from "./SeasonSwitch";
import { Tile, TileGrid } from "@/components/ui/TileGrid";
import { COLLECTION_TAXONOMY, type CategoryNode } from "@/lib/collection/taxonomy";
import { labelOf, subLabelOf, subsOf } from "@/lib/collection/category-tree";
import { subPath, type SubCategory } from "@/lib/collection/taxonomy";
import { CategoryManagerDialog } from "./CategoryManagerDialog";
import { MoveSheetDialog } from "./MoveSheetDialog";
import { WebPushDialog } from "./WebPushDialog";
import { SheetCardMenu, menuItemCls, menuItemDangerCls } from "./SheetCardMenu";
import { syncCollectionFromWebsite } from "@/lib/actions/collection-web";
import { reorderCollectionSheet, resetCollectionSheetOrder } from "@/lib/actions/collection-order";
import type { ProductionSheet } from "@/types";

/** Tarayıcı yalnızca meta + kategori + fiyat + beden dağılımı taşır. */
export type CollectionItem = Pick<
  ProductionSheet,
  | "id" | "workspace_id" | "title" | "status" | "product_code" | "product_kind"
  | "producer" | "manufacturer_id" | "delivery_date" | "sewing_delivery_date"
  | "season" | "season_id" | "photo_refs" | "category" | "subcategory" | "description"
  | "pricing" | "size_distribution" | "measurements"
  | "confirmed_at" | "confirmed_by"
  | "created_by" | "updated_by" | "archived_at" | "created_at" | "updated_at"
  /** Sitedeki görsellerin adresleri, ilki dekupe (20240347). */
  | "web_images"
  /** Ürünün sitedeki adresi ve kimliği — karttan doğrudan açmak için. */
  | "web_url" | "web_product_id"
> & {
  /**
   * Elle sürüklenip bırakılmış mı (20240354). Doluysa kart sitedeki sırayı
   * İZLEMİYOR demektir; kart menüsü "Sitedeki sıraya dön" satırını yalnız o
   * zaman gösterir — hiç taşınmamış kartta bu satır bir şey ifade etmez.
   * Migration uygulanmadan önce alan hiç gelmez, `undefined` olur.
   */
  manual_order?: number | null;
  /** Toplantı notları — "Sıra" görünümünde ürünün yanında yazar. */
  meeting_notes?: { id: string; date: string; text: string }[] | null;
};

interface Props {
  sheets: CollectionItem[];
  isAdmin: boolean;
  /** Site ile alışveriş (çek / gönder) yalnız Sistem Admini'nde — Yönetici
   *  koleksiyonun geri kalanında yetkili ama bu iki düğmeyi görmez. */
  isOwner?: boolean;
  /** Sezon bağlamı — boşsa seçici çizilmez (tablo migrate edilmemiş). */
  seasons?: SwitchSeason[];
  /** Düzenlenebilir kategori ağacı. Verilmezse kod varsayılanları. */
  categories?: CategoryNode[];
}

const UNCAT = "__uncat__";

/** Kategori kimliği — kutucuk rengi ve ikonu. Renkler kişi paletinden gelir ki
 *  uygulamanın tamamı tek renk ailesinde kalsın.
 *
 *  İKONLAR NESNEYİ ANLATIR, süslemez (Sıraç, 2026-08-30: "burdaki ikonlar
 *  profesyonel olsun"). Eskiden One-of-a-Kind'da `Sparkles` (parıltı) vardı:
 *  bir ürün grubunu değil, "özel/sihirli" fikrini anlatan dekoratif bir işaret.
 *  Yerine `Scissors` — terzi masası, elde kesilen tek parça. Accessories'te
 *  `Gem` (mücevher) yalnız takıyı çağrıştırıyordu; ağaçta şapka, çanta ve şal
 *  var, o yüzden `Handbag`. Dördü de aynı çizgi kalınlığında, hepsi somut
 *  bir nesne. */
const CATEGORY_IDENTITY: Record<string, { hex: string; icon: typeof Shirt }> = {
  one_of_a_kind: { hex: "#c08921", icon: Scissors },   // altın
  ready_to_wear: { hex: "#5a6e8b", icon: Shirt },      // kurşuni
  shoes:         { hex: "#2b95a2", icon: Footprints }, // turkuaz
  accessories:   { hex: "#7a3bed", icon: Handbag },    // mor
};
const UNCAT_IDENTITY = { hex: "#766b16", icon: ClipboardList };

/* Kullanıcının açtığı kategorinin kimliği: renk ANAHTARDAN türetilir, rastgele
   değil — aynı kategori her açılışta aynı rengi alır. */
const NEW_CATEGORY_HUES = ["#1e713d", "#c08921", "#1f63cb", "#7a3bed", "#ce2a93", "#2b95a2", "#d82717"];
function FALLBACK_IDENTITY(key: string): { hex: string; icon: typeof Shirt } {
  let h = 0;
  for (const ch of key) h = ((h * 31) + ch.charCodeAt(0)) & 0x7fffffff;
  // Kullanıcının açtığı kategori: kumaş kartelası — nötr ama moda dilinde.
  return { hex: NEW_CATEGORY_HUES[h % NEW_CATEGORY_HUES.length]!, icon: SwatchBook };
}

function norm(s: string): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ş/g, "s")
    .replace(/ı/g, "i").replace(/ö/g, "o").replace(/ç/g, "c").replace(/İ/g, "i");
}

/**
 * Kapak görseli — ÜRÜNÜN KENDİ FOTOĞRAFI (dekupe).
 *
 * Aslı Hanım (2026-08-24): "Buradaki ana sayfadaki fotoğraflar dekupeler olsun.
 * Yani denim yelek kod kumaşı olmasın — denim yeleğin fotoğrafı olsun."
 * (2026-08-28'de aynı not tekrarlandı: "O fotoğraf normalde dekupesi fotoğrafı
 * olacak ürünün… O ilk fotoğraf olacak.")
 *
 * Liste eskiden teknik çizimi öne alıyordu; kapakta ürün yerine kalıp krokisi
 * ya da kumaş kodu görünüyordu. Sıralama artık şu: önce ürün fotoğrafı
 * (general), sonra süsleme/aksesuar gibi ürün üstü çekimler, kumaş swatch'ı ve
 * teknik çizim ise EN SON — başka hiçbir görsel yoksa.
 */
/* Kapak sırası: kullanıcının SEÇTİĞİ kapak her şeyin önünde. Föyde kapak
   yoksa eski davranış sürer (ürün fotoğrafı → teknik çizim). */
const COVER_PRIORITY = ["cover", "general", "embellishments", "accessories", "sewing", "fabric"] as const;

function coverImage(s: CollectionItem): string | null {
  const imgs = (Array.isArray(s.photo_refs) ? s.photo_refs : []).filter((i) => i?.url);
  /* 1) Kullanıcının BİLEREK seçtiği kapak her şeyin önünde. */
  const chosen = imgs.find((i) => i.section === "cover");
  if (chosen) return chosen.url;
  /* 2) WEB SİTESİNDEKİ DEKUPE. Aslı Hanım (2026-09-17): "Burada bunların ilk
        fotoğrafları dekupeler olacak, web sitemizdeki dekupeler." Atölye
        fotoğrafından ve teknik çizimden önce gelir; kullanıcı başka bir kapak
        seçmediyse katalog sitedeki gibi görünür. */
  const dekupe = Array.isArray(s.web_images) ? s.web_images.find(Boolean) : null;
  if (dekupe) return dekupe;
  for (const section of COVER_PRIORITY) {
    const hit = imgs.find((i) => i.section === section);
    if (hit) return hit.url;
  }
  // Hiç ürün görseli yoksa teknik çizim boş kapaktan iyidir.
  return imgs[0]?.url ?? null;
}

/**
 * Koleksiyon — önce KATEGORİ KUTUCUKLARI, sonra ürünler.
 *
 * Aslı Hanım (2026-08-28):
 *   "Koleksiyona girdiğin zaman bu board'daki gibi önce kategoriler çıksın.
 *    Sonra o kategoriye tıklayınca… solda ayrı bir tasarım yapma."
 *   "One of a kind'e girdiğimde de ürünler yine yan yana böyle çıksın.
 *    Hepsi aynı benzer format olsun."
 *
 * Soldaki katlanır kategori ağacı bu yüzden KALDIRILDI: aynı bilgiyi Pano'nun
 * kişi kartlarıyla aynı dilde, tek tıklamayla veren kutucuklar taşıyor.
 * Alt kategoriler de ağaç değil, kategori içinde tek satır çip.
 */
export function CollectionBrowser({ sheets, isAdmin, isOwner = false, seasons = [], categories }: Props) {
  const tree = categories && categories.length > 0 ? categories : COLLECTION_TAXONOMY;
  // Sezona bağlanmamış föyler — taşımada sezon metni boş olanlar.
  const [query, setQuery] = useState("");
  /* Kategori penceresi: `null` kapalı, `"new"` yeni kategori, düğüm ise
     düzenleme. Tek pencere üç işi de yapar (bkz. CategoryManagerDialog). */
  const [catEditor, setCatEditor] = useState<CategoryNode | "new" | null>(null);
  const router = useRouter();
  const params = useSearchParams();
  /* GERİ DÖNÜŞ ADRESİ. Sıraç (23.09.2026): "Üretim föyündeyim, bir önceki
     kısma geri gelemiyorum, direkt en başa atıyor beni."
     Doğruydu: föydeki zincir yalnız yoldan türüyordu ve "/collection" diyordu.
     Kategori/alt kategori/arama zaten ADRESTE (bkz. setSelection); föye
     giderken o adres `?from=` ile taşınıyor, geri dönüş oraya iniyor. */
  const backTo = `/collection${params.toString() ? `?${params.toString()}` : ""}`;
  /* Toplu indirme EKRANDAKİ sezonu izler: ekran süzülüyken tüm sezonları
     indirmek "listeyle dosya tutmuyor" demekti (Maliyet indirmesiyle aynı
     kural). */
  const exportAllHref = (() => {
    const sezon = params.get("sezon");
    return sezon ? `/production/export-all?sezon=${encodeURIComponent(sezon)}` : "/production/export-all";
  })();
  const { ask, dialog } = useConfirm();
  const [isDeleting, startDelete] = useTransition();

  /* Kapak yükleme hatası — tek satır, insan dili. Kart üstünde yer yok,
     ızgaranın üstünde gösterilir. */
  const [coverError, setCoverError] = useState<string | null>(null);
  /* Silme gibi kart eylemlerinin hatası — sayfanın üstünde, kaybolmayan
     tek satır (kart o sırada listede kalmış olabilir). */
  const [actionError, setActionError] = useState<string | null>(null);

  /* TAŞIMA — "Upcycle'a gönder". Karttaki düğmeyle ya da SAĞ TIKLA açılır
     (Aslı Hanım, 2026-09-17: "atıyorum sağ tıklayarak veya dosya göndererek"). */
  const [moving, setMoving] = useState<CollectionItem | null>(null);
  /* SİTEYE GÖNDER — çekişin karşı yönü; pencere kendi verisini yükler. */
  const [pushing, setPushing] = useState(false);
  /* Başarı bildirimi — hata satırıyla aynı yerde, olumlu tonda. */
  const [notice, setNotice] = useState<string | null>(null);

  /* WEB SİTESİNDEN ÇEK — yönetici. Sonuç SAYIYLA söylenir: kaç föy açıldı,
     kaçı güncellendi, kaçında föydeki metin korundu, kaçı neden atlandı ve
     kaçı YAZILAMADI. "Tamamlandı" demek yetmez; 150 föyün sessizce açılması
     kimsenin görmediği bir değişiklik olurdu. */
  const [syncing, startSync] = useTransition();
  function runSync() {
    setActionError(null);
    setNotice(null);
    startSync(async () => {
      const res = await syncCollectionFromWebsite();
      if ("error" in res) { setActionError(res.error); return; }
      const parts = [
        res.created ? `${res.created} yeni föy açıldı` : null,
        res.updated ? `${res.updated} föyün web bilgisi güncellendi` : null,
        /* Korunan emek de sonucun parçası: o metinler sitede HENÜZ YOK, satır
           "Siteye gönder" davetidir. Çakışanlarda site de değişmiş; hangisinin
           doğru olduğuna makine karar veremediği için föydeki tutuldu ve adı
           söyleniyor — kullanıcı o föyü açıp bakabilsin. */
        res.kept ? `${res.kept} föyde elle yazılan metin korundu (“Siteye gönder” ile yollayın)` : null,
        res.conflicts.length ? `${res.conflicts.length} föyde site metni de değişmiş, föydeki tutuldu: ${res.conflicts.slice(0, 3).join(", ")}${res.conflicts.length > 3 ? "…" : ""}` : null,
        res.skipped ? `${res.skipped} ürün atlandı (koleksiyonda karşılığı yok: ${res.skippedNames.slice(0, 3).join(", ")}${res.skippedNames.length > 3 ? "…" : ""})` : null,
      ].filter(Boolean);
      setNotice(parts.length ? `Web sitesinden çekildi — ${parts.join(" · ")}.` : "Web sitesinde yeni bir şey yok.");
      /* KISMİ BAŞARISIZLIK YEŞİL SATIRA KARIŞMAZ. 100 föyün 40'ı yazılamadığında
         ekran yalnız "60 föyün web bilgisi güncellendi" diyor, kullanıcı hepsi
         oldu sanıyordu; yazılamayanlar eski web bilgisiyle kalıyor. Kırmızı
         satır ayrı durur ki tekrar çekilmesi gerektiği görülsün. */
      if (res.failed) {
        setActionError(`${res.failed} föy yazılamadı${res.failedReasons[0] ? ` (${res.failedReasons[0]})` : ""} — tekrar çekmek güvenli, kopya oluşmaz.`);
      }
      /* ÇEKİŞTEN SONRA İYİMSER SIRA GEÇERSİZ. Yeni föyler sitedeki sırasına
         göre araya girer; elde kalmış bir anlık görüntü hepsini listenin
         sonuna iterdi. */
      setDragOrder(null);
      router.refresh();
    });
  }

  async function removeSheet(sheet: CollectionItem) {
    if (!(await ask({
      title: "Föy silinsin mi?",
      message: `“${sheet.title}” ve içindeki bütün bilgiler kalıcı olarak silinir.\nYalnız gözden kaldırmak istiyorsanız föyü açıp durumunu Arşiv yapın.`,
    }))) return;
    startDelete(async () => {
      /* SİLME HATASI GÖRÜNÜR. Sonuç hiç okunmuyordu: yetkisi olmayan ya da
         başarısız bir silmeden sonra ekran tazeleniyor, kart yerinde
         duruyor ve kullanıcı "tıkladım ama olmadı" ile baş başa kalıyordu. */
      const res = await deleteProductionSheet(sheet.id);
      if (res && "error" in res) {
        setActionError(`“${sheet.title}” silinemedi: ${res.error}`);
        return;
      }
      setActionError(null);
      router.refresh();
    });
  }
  /* SEÇİM ADRESTE TUTULUR (?kat=<kategori>&alt=<alt kategori>).
     null = giriş ekranı (kutucuklar); `kat` ana kategori ya da UNCAT.

     Önce yalnız bileşen durumundaydı ve üç şey çalışmıyordu:
       • Bir kategorinin içindeyken sayfayı yenileyince kullanıcı KÖKE
         atılıyordu — AF Teamwork'te aynı sorun `?f=` ile çözülmüştü
         (Sıraç, 2026-09-06), Koleksiyon'da duruyordu.
       • Bir kategoriye bağlantı verilemiyordu: "şu kategoriye bak" demek
         için karşı tarafa tıklama tarifi yazmak gerekiyordu.
       • Bir föye girip geri dönünce seçim kayboluyordu.
     Adres tek doğruluk kaynağı olunca üçü de kendiliğinden çalışır.

     `sezon` gibi var olan parametreler KORUNUR: aynı adreste iki ayrı süzgeç
     yaşıyor, biri diğerini silmemeli. */

  /* ADRESTEKİ DEĞER DOĞRULANIR. Seçim adrese taşınınca artık dışarıdan
     gelebiliyor: kullanıcı elle yazabilir, aylar önce paylaşılmış bir bağlantı
     açabilir, kategori o arada silinmiş olabilir. Tanınmayan bir anahtar
     başlığa "Kategorisiz" yazıp boş bir liste gösterirdi — ekran yalan söyler.
     Tanınmıyorsa seçim YOK sayılır ve giriş ekranı açılır; adres bozuksa
     kullanıcı bildiği yere düşer. */
  const rawCat = params.get("kat");
  const selCat =
    rawCat === UNCAT || (rawCat && tree.some((c) => c.key === rawCat)) ? rawCat : null;
  const subs = selCat && selCat !== UNCAT ? subsOf(tree, selCat) : [];

  /* ÜÇ KADEMELİ AĞAÇ (Accessories › Hats › Bucket Hat).
     Sıraç (2026-08-30) koleksiyon yapısını üç seviye verdi. Çipler yine TEK
     satır: seçilen dalın altı varsa ikinci bir satır açılır — ağaç paneli ya da
     açılır kutu İCAT EDİLMEZ (tek tasarım dili).

     Alt kategori de aynı denetimden geçer: yolu bulunamayan `alt` yok sayılır,
     kategorinin tamamı gösterilir. */
  const rawSub = params.get("alt");
  const openPath = rawSub ? subPath(subs, rawSub) : [];
  const selSub = openPath.length > 0 ? rawSub : null;
  const setSelection = useCallback((cat: string | null, sub: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (cat) next.set("kat", cat); else next.delete("kat");
    if (sub) next.set("alt", sub); else next.delete("alt");
    const qs = next.toString();
    /* scroll:false — kategori değiştirmek sayfanın başına atmasın; Drive'da da
       liste yerinde kalır. */
    router.push(qs ? `?${qs}` : "?", { scroll: false });
  }, [params, router]);
  /* SIRA GÖRÜNÜMÜ (Aslı Hanım, 8.11.2026): "Ne tasarladığımızı sırayla alt
     alta bir koleksiyon yapısı olarak görmek istiyorum; içindeki her şey
     kendi ürününün içine gitsin." Kartların yanında ikinci bir bakış: solda
     resim, ortada ürün, sağda notlar — sıra kartlardaki sıranın AYNISI
     (sürükleyerek kartlarda değişir). Görünüm adreste: `?g=sira`. */
  const listMode = params.get("g") === "sira";
  const setListMode = useCallback((on: boolean) => {
    const next = new URLSearchParams(params.toString());
    if (on) next.set("g", "sira"); else next.delete("g");
    const qs = next.toString();
    router.push(qs ? `?${qs}` : "?", { scroll: false });
  }, [params, router]);
  /* Sarmalayıcı MEMOİZE EDİLMEZ: `selCat` artık adresten türeyen koşullu bir
     değer, React derleyicisi bu bağımlılığı koruyamıyor. Çipler her
     görüntülemede zaten yeniden çiziliyor; burada kazanılacak bir şey yok. */
  const setSelSub = (sub: string | null) => setSelection(selCat, sub);

  const visible = useMemo(() => sheets.filter((s) => s.status !== "archived"), [sheets]);
  const q = norm(query.trim());

  // Kategori/alt kategori sayaçları (arşivsiz). Bunlar listeyi TARİF eder,
  // kimseyi puanlamaz — CLAUDE.md sadelik kuralının serbest bıraktığı taraf.
  const counts = useMemo(() => {
    const cat: Record<string, number> = {};
    const sub: Record<string, number> = {};
    for (const s of visible) {
      const c = s.category ?? UNCAT;
      cat[c] = (cat[c] ?? 0) + 1;
      if (s.category && s.subcategory) {
        const k = `${s.category}/${s.subcategory}`;
        sub[k] = (sub[k] ?? 0) + 1;
      }
    }
    return { cat, sub };
  }, [visible]);

  /** Kategori kutucuğunun kapağı — o kategorideki ilk ürün fotoğrafı. */
  /* KATEGORİ KUTUCUĞUNDA ÜRÜN FOTOĞRAFI YOK.
     Kutucuk, içindeki ilk ürünün fotoğrafını kapak yapıyordu: dolu kategori
     fotoğrafla, boş kategori ikonla çiziliyordu ve ızgara kendi içinde
     ikiye bölünüyordu (Sıraç, 2026-08-30: "ready to wear'deki resim kalksın,
     icon olmalı hepsi"). Kapak ayrıca rastgeleydi — kategoriyi değil, o an
     ilk sıradaki ürünü anlatıyordu. Kategori bir KAPIDIR; kimliğini sabit
     ikonu ve rengi taşır. Ürün fotoğrafı kapının ARDINDA, ürün kartında. */

  const filtered = useMemo(() => {
    return visible.filter((s) => {
      if (selCat) {
        const c = s.category ?? UNCAT;
        if (c !== selCat) return false;
        /* Seçilen dal ALT DALLARI da kapsar: "Hats" seçiliyken "Bucket Hat"
           işaretli föy de listede kalmalı — üst dal, altını içerir. */
        if (selSub && !subTreeKeys(selSub).has(s.subcategory ?? "")) return false;
      }
      if (!q) return true;
      return norm([s.title, s.product_code, s.product_kind, s.producer].filter(Boolean).join(" ")).includes(q);
    });
    // subTreeKeys yalnız `subs`e bağlıdır; o da selCat'ten türer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, q, selCat, selSub]);

  /** Ekrandaki listeyi belirleyen üçlü — sürükleme anlık görüntüsünün kimliği. */
  const filterKey = `${selCat || ""}|${selSub || ""}|${q}`;

  /* ── ELLE SIRALAMA ────────────────────────────────────────────────────────
     Sıraç (2026-09-17): "Bu sıraya göre değil, bizim istediğimiz şekilde
     olsun." Sıra sunucuda `sort_order` kolonunda (20240349); burada yalnız
     İYİMSER görüntü tutulur — el bırakıldığı anda kart yeni yerinde durur,
     sunucu yanıtı beklenmez. Beklenseydi kart önce eski yerine zıplar, sonra
     doğru yere atlardı. */
  /* Anlık görüntü HANGİ SÜZGEÇTE alındığını da taşır. `onDragEnd` kimlikleri
     o an EKRANDAKİ listeden okuyor: kullanıcı "Accessories › Hats" çipindeyken
     ya da arama kutusu doluyken tek bir kart sürükleyip sonra "Tümü"ne
     dönseydi, anlık görüntüde adı geçmeyen bütün föyler sona düşer ve
     koleksiyon karışmış görünürdü. Süzgeç değişince görüntü YOK SAYILIR. */
  const [dragOrder, setDragOrder] = useState<{ key: string; ids: string[] } | null>(null);
  const [, startReorder] = useTransition();
  const [, startResetOrder] = useTransition();
  /* Kartı sitedeki sırasına geri bırakır — `manual_order` boşalınca `list_order`
     kendiliğinden `web_order`'a düşer (20240354). */
  const resetOrder = (sheet: CollectionItem) => {
    startResetOrder(async () => {
      const res = await resetCollectionSheetOrder(sheet.id);
      /* Hata KART EYLEMİ kanalına düşer: kapak yükleme satırı yalnız ürün
         ızgarası çizilirken görünüyor ve sıralama hatası sessizce kayboluyordu. */
      if (res && "error" in res) { setActionError(`“${sheet.title}” sitedeki sıraya döndürülemedi: ${res.error}`); return; }
      setActionError(null);
      /* Elle verilen sıra silindi: iyimser görüntünün anlattığı düzen artık
         yok, taze liste beklenir. */
      setDragOrder(null);
      router.refresh();
    });
  };
  const canReorder = isAdmin;

  const ordered = useMemo(() => {
    if (!dragOrder || dragOrder.key !== filterKey) return filtered;
    const rank = new Map(dragOrder.ids.map((id, i) => [id, i]));
    /* Sırası bilinmeyen (yeni eklenmiş) föy sona düşer, kaybolmaz. */
    return [...filtered].sort(
      (a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [filtered, dragOrder, filterKey]);

  /* Fare 5 piksel, parmak 220 ms — Pano'daki eşiklerle AYNI. Daha kısası
     kartı açmak isteyen tıklamayı sürükleme sanıyor. */
  const dragSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  const onDragEnd = useCallback((e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const ids = ordered.map((s) => s.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;

    const next = arrayMove(ids, from, to);
    setDragOrder({ key: filterKey, ids: next });

    /* Sunucuya KOMŞULAR gönderilir, sıra numarası değil: yeni değeri o
       hesaplar (bkz. lib/actions/collection-order.ts). */
    const pos = next.indexOf(String(active.id));
    const prevId = pos > 0 ? next[pos - 1]! : null;
    const nextId = pos < next.length - 1 ? next[pos + 1]! : null;

    startReorder(async () => {
      const res = await reorderCollectionSheet(String(active.id), prevId, nextId);
      if ("error" in res) {
        setActionError(res.error);
        /* Yazma başarısızsa iyimser sıra BIRAKILIR — ekran gerçeği göstersin,
           kullanıcı olmamış bir şeyi olmuş sanmasın. */
        setDragOrder(null);
        return;
      }
      /* BAŞARIDA DA BIRAKILIR. Anlık görüntünün ömrü yazma turuyla biter:
         sunucu `revalidatePath("/collection")` çağırıyor ve sayfa zaten
         `list_order`'a göre sıralı taze listeyi gönderiyor. Bırakılmadığında
         donmuş sıra ekranı ele geçiriyordu: "Sitedeki sıraya dön" hiçbir şey
         olmamış gibi görünüyor, siteden çekilen yeni föyler doğru yerine
         değil hep listenin sonuna düşüyor — yani ekran bir kez
         sürükledikten sonra sunucunun gerçek sırasını bir daha hiç
         göstermiyordu. */
      setDragOrder(null);
    });
  }, [ordered, filterKey, startReorder]);

  /* Açık kategorinin düğümü — alt kategori ekleme penceresi bunu ister. */
  const selectedNode = selCat && selCat !== UNCAT ? tree.find((c) => c.key === selCat) ?? null : null;

  const hasUncat = (counts.cat[UNCAT] ?? 0) > 0;
  // Giriş ekranı: kategori seçilmemiş VE arama yapılmıyorsa kutucuklar.
  const showTiles = selCat === null && !q;
  const childRow: SubCategory[] = openPath[0]?.children ?? [];

  /** Bir dalın kendisi + tüm altları — süzgeç bunlarla eşleşir. */
  function subTreeKeys(key: string): Set<string> {
    const out = new Set<string>();
    const walk = (n: SubCategory) => { out.add(n.key); n.children?.forEach(walk); };
    const node = subPath(subs, key).slice(-1)[0];
    if (node) walk(node);
    else out.add(key);
    return out;
  }

  const headingLabel = !selCat
    ? (q ? `“${query.trim()}” için sonuçlar` : "Tüm ürünler")
    : selCat === UNCAT
      ? "Kategorisiz"
      : labelOf(tree, selCat);

  /* Arama kutusu ortak TextInput'tur (aynı boy, aynı odak halkası); görünür
     etiket yerine ikon + aria-label — arama kutusu evrensel bir desendir. */
  const search = (
    <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
      <TextInput
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
        placeholder="Ürün ara…"
        aria-label="Ürün ara"
        className={cn("pl-9", query && "pr-9")}
      />
      {/* TEMİZLE. Aramayı boşaltmak için metni elle silmek gerekiyordu;
          telefonda kutunun içine dokunup seçmek zahmetliydi. */}
      {query && (
        <button
          type="button"
          onClick={() => setQuery("")}
          title="Aramayı temizle"
          aria-label="Aramayı temizle"
          className="tap-target absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-subtle transition-colors duration-150 hover:text-ink"
        >
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );

  return (
    <div className="w-full px-4 py-4 sm:px-6 lg:px-8">
      {/* Başlık uygulama çubuğunda; aksiyonlar sekme satırının SAĞINDA —
          dört sekmede de aynı yerde, aynı yükseklikte. */}
      <h1 className="sr-only">Collection</h1>
      <CollectionTabs
        active="foy"
        actions={
          <>
            {/* Sezon — Ürün ekranlarının BAĞLAMI (Zedonk `SS 21 - WW` deseni).
                Koleksiyon, Maliyet ve Ödeme Tablosu aynı seçime uyar. */}
            <SeasonSwitch seasons={seasons} />
            {visible.length > 0 && (
              <DownloadLink
                href={exportAllHref}
                what="Tüm föyler"
                title="Tüm föyleri tek Excel dosyası olarak indir"
                className={secondaryBtnCls}
              >
                <FileSpreadsheet size={15} /> <span className="hidden sm:inline">Tümünü indir</span>
              </DownloadLink>
            )}
            {isOwner && (
              <Button
                variant="secondary"
                size="sm"
                onClick={runSync}
                disabled={syncing}
                title="aslifilinta.com'daki ürünleri dekupe görselleri ve Designer’s Note / Size & Fit / Details & Care bilgileriyle çek"
              >
                {syncing ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Globe size={15} aria-hidden />}
                <span className="hidden sm:inline">{syncing ? "Çekiliyor…" : "Siteden çek"}</span>
              </Button>
            )}
            {/* Çekişin KARŞI YÖNÜ. İki düğme yan yana durur: biri siteyi föye
                getirir, öteki föyde yazılanı siteye hazırlar. Gönderim CSV
                üretir, siteye yazmaz — yükleme kullanıcının elinden geçer. */}
            {isOwner && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPushing(true)}
                title="Föylerdeki Designer’s Note / Size & Fit / Details & Care metinlerini WooCommerce içe aktarım CSV'si olarak indir — yüklemeyi sen yaparsın"
              >
                <Upload size={15} aria-hidden />
                {/* "Gönder" YANILTIYORDU: düğme siteye bir şey göndermiyor,
                    CSV indiriyor (Sıraç, 2026-09-17: "Gönderme kısmını ben WP
                    admin'den yapacağım, önemli olan bana CSV vermesi"). */}
                <span className="hidden sm:inline">Siteye CSV</span>
              </Button>
            )}
            {/* HİYERARŞİ: föy bir KATEGORİNİN altında doğar (2026-08-29:
                "önce kategori… sonra o kategorinin içine girip föy
                oluşturulmalı"). Bu yüzden "Yeni föy" YALNIZ bir kategorinin
                içindeyken görünür; kategori ızgarasındayken kategorisiz föy
                açılamaz. Kategoriler sabittir (aslifilinta.com menüsü). */}
            {selCat && selCat !== UNCAT && (
              <Link
                href={`/production/new?kategori=${selCat}${selSub ? `&alt=${selSub}` : ""}`}
                /* Boy Button primitifiyle aynı — dokunmatikte de (h-11). */
                className="inline-flex h-9 pointer-coarse:h-11 shrink-0 items-center gap-1.5 rounded-control bg-brand px-3.5 text-[13.5px] font-medium text-white shadow-card transition-[background-color,transform] duration-150 ease-standard hover:bg-brand-strong active:scale-[0.98]"
              >
                {/* Sadece "Yeni föy". Kategori adı zaten başlıkta yazıyor;
                    düğmeye de eklemek ("One-of-a-Kind'a Yeni föy") satırı
                    şişiriyordu (2026-08-29). */}
                <Plus size={15} /> Yeni föy
              </Link>
            )}
          </>
        }
      />


      {dialog}
      {pushing && <WebPushDialog onClose={() => setPushing(false)} />}
      {moving && (
        <MoveSheetDialog
          sheet={moving}
          tree={tree}
          onClose={() => setMoving(null)}
          onMoved={(label) => {
            setNotice(`“${moving.title}” → ${label} kategorisine gönderildi.`);
            setMoving(null);
            router.refresh();
          }}
        />
      )}

      {actionError && (
        <p role="alert" className="anim-fade-down mb-3 rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-[13.5px] font-medium text-danger">
          {actionError}
        </p>
      )}
      {/* Olumlu sonuç — kategori kutularında da ürünlerde de aynı yerde. */}
      {notice && (
        <p role="status" className="anim-fade-down mb-3 flex items-start justify-between gap-2 rounded-control border border-success/30 bg-success/10 px-3 py-2 text-[13.5px] font-medium text-ink">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Kapat" className="shrink-0 text-muted hover:text-ink">
            <X size={14} aria-hidden />
          </button>
        </p>
      )}

      {catEditor && (
        <CategoryManagerDialog
          category={catEditor === "new" ? null : catEditor}
          itemCount={catEditor === "new" ? 0 : (counts.cat[catEditor.key] ?? 0)}
          onClose={() => setCatEditor(null)}
        />
      )}

      {/* SEZONSUZ FÖY UYARISI KALDIRILDI (Sıraç, 2026-09-10: "bu da kalksın,
          gereksiz uyarı şimdilik olmasın"). Sezonsuz föyler zaten her sezon
          bağlamında görünüyor, yani hiçbir şey kaybolmuyordu; şerit yalnızca
          ekranın başında sarı bir kutu olarak duruyor ve kullanıcıyı şimdi
          yapması gerekmeyen bir işe çağırıyordu. Sezon föyün kendi ekranından
          her zaman atanabilir. */}
      {showTiles ? (
        /* ── GİRİŞ: kategoriler ────────────────────────────────────────────── */
        <div className="anim-fade">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold tracking-tight text-ink sm:text-xl">Ne üretiyoruz?</h2>
              <p className="mt-0.5 text-[13px] text-muted">
                Bir kategoriye tıklayın — ürünler açılır ve yeni föy o kategorinin altında oluşur.
              </p>
            </div>
            {search}
          </div>

          <TileGrid>
            {tree.map((c) => {
              const id = CATEGORY_IDENTITY[c.key] ?? FALLBACK_IDENTITY(c.key);
              const n = counts.cat[c.key] ?? 0;
              return (
                <Tile
                  key={c.key}
                  onClick={() => setSelection(c.key, null)}
                  title={c.label}
                  meta={n > 0 ? `${n} ürün` : "Henüz ürün yok"}
                  icon={id.icon}
                  colorHex={id.hex}
                  /* Düzenleme kartın İÇİNE konamaz (kart bir düğmedir);
                     TileGrid eylemleri kardeş olarak çizer. */
                  /* Kalem HER ZAMAN görünür. Eskiden yalnız hover'da beliriyordu
                     ama sarmalayıcıda `group` olmadığı için hiç belirmiyordu;
                     telefonda zaten hover yok. Sessiz ikon düğmesi, kartın
                     köşesinde durur (2026-08-29). */
                  actions={
                    isAdmin ? (
                      <IconButton
                        variant="secondary"
                        size="sm"
                        onClick={() => setCatEditor(c)}
                        title={`${c.label} — düzenle`}
                        aria-label={`${c.label} kategorisini düzenle`}
                        className="text-subtle hover:text-ink"
                      >
                        <Pencil size={14} />
                      </IconButton>
                    ) : undefined
                  }
                />
              );
            })}
            {hasUncat && (
              <Tile
                onClick={() => setSelection(UNCAT, null)}
                title="Kategorisiz"
                meta={`${counts.cat[UNCAT]} ürün`}
                icon={UNCAT_IDENTITY.icon}
                colorHex={UNCAT_IDENTITY.hex}
              />
            )}
            {/* YENİ KATEGORİ — ızgaranın son kutusu, kesikli çerçeveyle
                "burası henüz boş" der. Ayrı bir araç çubuğu düğmesi olsaydı
                kutucuklarla ilişkisi görünmezdi. */}
            {isAdmin && (
              <button
                onClick={() => setCatEditor("new")}
                /* Yarıçap komşu Tile ile AYNI (rounded-card) — ızgarada iki
                   farklı köşe yan yana durmasın. Hareket de komşu kutucukla
                   aynı: kutu bir piksel yükselir, kenarı koyulaşır. ZEMİN
                   boyanmaz — brand-soft SEÇİLİ öğenin rengidir; hover onu
                   taklit ederse "hangisi seçili" sorusu kayboluyor. */
                className="group flex w-full flex-col items-center justify-center gap-2.5 rounded-card border-2 border-dashed border-line px-3 pb-5 pt-6 text-center sm:gap-3 sm:px-4 sm:pb-6 sm:pt-8 transition-[transform,box-shadow,border-color,color] duration-[180ms] ease-standard hover:-translate-y-px hover:border-line-strong hover:shadow-card-hover active:translate-y-0 active:shadow-none"
              >
                <span className="grid size-16 shrink-0 place-items-center rounded-full bg-surface-sunken text-subtle transition-colors duration-150 group-hover:text-brand sm:size-24">
                  <FolderPlus size={30} strokeWidth={1.6} className="sm:size-[34px]" />
                </span>
                <span className="block text-[16px] font-semibold tracking-tight text-muted transition-colors duration-150 group-hover:text-brand sm:text-[19px]">
                  Kategori ekle
                </span>
              </button>
            )}
          </TileGrid>
        </div>
      ) : (
        /* ── İÇERİDE: ürünler ──────────────────────────────────────────────── */
        <div className="anim-fade">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => { setSelection(null, null); setQuery(""); }}
                className="shrink-0"
              >
                <ChevronLeft size={15} /> Kategoriler
              </Button>
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink">{headingLabel}</h2>
            </div>
            <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
              {search}
              <div className="flex shrink-0 rounded-control border border-line-strong bg-surface p-0.5" role="group" aria-label="Görünüm">
                {([[false, LayoutGrid, "Kartlar"], [true, Rows3, "Sıra"]] as const).map(([on, Icon, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setListMode(on)}
                    aria-pressed={listMode === on}
                    title={label}
                    aria-label={label}
                    className={cn(
                      "inline-flex size-8 items-center justify-center rounded-[5px] transition-all pointer-coarse:size-10",
                      listMode === on ? "bg-ink text-white" : "text-muted hover:bg-surface-hover hover:text-ink",
                    )}
                  >
                    <Icon size={15} aria-hidden />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Alt kategoriler — ağaç değil, tek satır çip.
              YÖNETİCİDE HER ZAMAN ÇİZİLİR: alt kategorisi olmayan bir
              kategoride (ör. Upcycle) satır hiç görünmediği için ekleme kapısı
              da yoktu — kullanıcı kategori ızgarasına geri dönüp kalem
              ikonunu bulmak zorundaydı (Sıraç, 2026-09-17: "kategoriye
              tıklayınca alt kategori ekle kısmı olmalı"). */}
          {(subs.length > 0 || (isAdmin && selCat !== UNCAT)) && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {subs.length > 0 && (
                <SubChip active={!selSub} onClick={() => setSelSub(null)}>Tümü</SubChip>
              )}
              {subs.map((sub) => {
                /* Boş alt kategori GİZLENMİYOR: yeni açılan bir alt kategori
                   içi dolana kadar görünmez kalıyordu ve kullanıcı "eklenmedi"
                   sanıyordu. Çip listeyi TARİF eder, kimseyi puanlamaz. */
                return (
                  <SubChip
                    key={sub.key}
                    active={openPath[0]?.key === sub.key}
                    onClick={() => setSelSub(sub.key)}
                  >
                    {subLabelOf(tree, selCat!, sub.key)}
                  </SubChip>
                );
              })}
              {isAdmin && selCat !== UNCAT && selectedNode && (
                <button
                  type="button"
                  onClick={() => setCatEditor(selectedNode)}
                  /* Çiplerle AYNI yükseklik ve yuvarlaklık, kesikli kenar:
                     "bu bir seçenek değil, bir eylem" demenin sessiz yolu —
                     kategori ızgarasındaki "Kategori ekle" kutusuyla aynı
                     dil. */
                  className="tap-target inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-line px-3 text-[12.5px] font-medium text-muted transition-colors duration-150 hover:border-line-strong hover:bg-surface-muted hover:text-ink"
                >
                  <FolderPlus size={13} aria-hidden />
                  Alt kategori
                </button>
              )}
            </div>
          )}

          {/* ÜÇÜNCÜ KADEME — yalnız seçilen dalın altı varsa. Bir tık geride
              durur: üst satır "neredeyim", bu satır "hangi tür". */}
          {childRow.length > 0 && (
            <div className="anim-fade-down mb-3 flex flex-wrap gap-1.5 pl-1">
              <SubChip active={selSub === openPath[0]?.key} onClick={() => setSelSub(openPath[0]!.key)}>
                Tümü
              </SubChip>
              {childRow.map((c) => (
                <SubChip key={c.key} active={selSub === c.key} onClick={() => setSelSub(c.key)}>
                  {c.label}
                </SubChip>
              ))}
            </div>
          )}

          {filtered.length === 0 ? (
            <EmptyState
              icon={Boxes}
              className="anim-fade-up"
              title={visible.length === 0 ? "Henüz ürün yok." : q ? "Eşleşen ürün yok." : "Bu kategoride ürün yok."}
              description={
                visible.length === 0
                  ? "İlk föyü oluşturmak için bir kategoriye girin."
                  : q
                    ? "Başka bir ad, kod ya da ürün cinsi deneyin."
                    : undefined
              }
            />
          ) : (
            /* EDİTORYAL DİZİLİM. Kart = görsel + ad; bu kadar.
               Görsel 3/4 dikey çerçevede ve object-contain: çerçeve bütün
               koleksiyonda aynı, görsel KIRPILMAZ (bkz. SheetCard). Sütun sayısı ekranla büyür
               (2xl'de altı) — geniş monitörde koleksiyon gerçekten yan yana
               görülür. Hover'da kart yer değiştirmez, görsel büyümez: gölge ve
               kenarlık yeter. */
            <>
            {coverError && (
              <p role="alert" className="anim-fade-down mb-3 rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-[13.5px] font-medium text-danger">
                {coverError}
              </p>
            )}
            {listMode ? (
              <ol className="divide-y divide-line overflow-hidden rounded-card border border-hairline bg-surface">
                {ordered.map((s, i) => <SheetRow key={s.id} sheet={s} no={i + 1} backTo={backTo} />)}
              </ol>
            ) : (
            <DndContext
              sensors={dragSensors}
              collisionDetection={closestCenter}
              onDragEnd={onDragEnd}
            >
              <SortableContext items={ordered.map((s) => s.id)} strategy={rectSortingStrategy}>
                <div className="stagger-children grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                  {ordered.map((s) => (
                    <SheetCard
                      key={s.id}
                      sheet={s}
                      canReorder={canReorder}
                      isAdmin={isAdmin}
                      isDeleting={isDeleting}
                      onMove={setMoving}
                      onDelete={removeSheet}
                      onCoverError={setCoverError}
                      onResetOrder={resetOrder}
                      backTo={backTo}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
            )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * SIRA GÖRÜNÜMÜNÜN SATIRI — solda resim, ortada ürün, sağda notlar.
 * Satırın tamamı föye gider. Notlar föydeki "Toplantı notları"ndan: en yeni
 * iki not; yoksa sağ taraf boş kalır. Karar/durum rozeti yok (sadelik kuralı).
 */
function SheetRow({ sheet: s, no, backTo }: { sheet: CollectionItem; no: number; backTo: string }) {
  const cover = coverImage(s);
  const sub = [s.product_code, s.product_kind].filter(Boolean).join(" · ");
  const notes = (Array.isArray(s.meeting_notes) ? s.meeting_notes : [])
    .filter((n) => n?.text?.trim())
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .slice(0, 2);
  const day = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
  };
  return (
    <li>
      <Link
        href={`/production/${s.id}?from=${encodeURIComponent(backTo)}`}
        className="grid grid-cols-[1.5rem_4.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 p-3 transition-all hover:bg-surface-hover md:grid-cols-[1.75rem_6rem_minmax(0,1fr)_minmax(0,1.4fr)] md:gap-x-4"
      >
        <span className="pt-0.5 text-right text-[12.5px] tabular-nums text-subtle">{no}</span>
        <span className={cn("block aspect-[3/4] w-full overflow-hidden rounded-control", cover ? "bg-white" : "bg-surface-muted")}>
          {cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover} alt="" loading="lazy" className="h-full w-full object-contain" />
          )}
        </span>
        <span className="min-w-0">
          <span className="block text-[14.5px] font-semibold leading-snug text-ink">{s.title}</span>
          {sub && <span className="mt-0.5 block truncate text-[12.5px] tabular-nums text-muted">{sub}</span>}
        </span>
        <span className="col-span-3 min-w-0 space-y-1.5 md:col-span-1">
          {notes.map((n) => (
            <span key={n.id} className="block text-[13px] leading-snug text-muted">
              {day(n.date) && <span className="mr-1.5 tabular-nums text-subtle">{day(n.date)}</span>}
              <span className="line-clamp-3 inline">{n.text.trim()}</span>
            </span>
          ))}
        </span>
      </Link>
    </li>
  );
}

function SubChip({
  active, onClick, children,
}: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "tap-target h-8 rounded-full px-3 text-[12.5px] font-medium transition-colors duration-150 active:scale-[0.97]",
        active
          ? "bg-brand-soft text-brand-strong ring-1 ring-brand-ring"
          : "bg-surface-muted text-muted hover:bg-surface-hover hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

/**
 * SÜRÜKLENEBİLİR ÜRÜN KARTI.
 *
 * Sıraç (2026-09-17): "Bu sayfadakileri de sürükle bırakla yer değiştirebilir
 * miyiz? Bu sıraya göre değil, bizim istediğimiz şekilde olsun."
 *
 * TUTAMAÇ AYRI. Kanban'da kartın tamamı tutamaçtır ama burada kartın üstünde
 * tüm yüzeyi kaplayan gizli bir bağlantı var (föyü açan) — sürükleme
 * dinleyicileri onun altında kalır ve hiç tetiklenmez. Bağlantıyı kaldırıp
 * `router.push`'a geçmek sağ tıkla "yeni sekmede aç"ı ve orta tık ile açmayı
 * öldürürdü. Bu yüzden sol üst köşede GÖRÜNÜR bir tutamaç duruyor: ne
 * sürükleneceği tahmin edilmiyor, gösteriliyor.
 *
 * Tutamaç yalnız sıralama yetkisi olana çizilir; üye için kart eskisi gibi
 * sade kalır.
 */
function SheetCard({
  sheet: s,
  canReorder,
  isAdmin,
  isDeleting,
  onMove,
  onDelete,
  onCoverError,
  onResetOrder,
  backTo,
}: {
  sheet: CollectionItem;
  /** Föyden dönülecek adres — bulunulan kategori/arama korunur. */
  backTo: string;
  canReorder: boolean;
  isAdmin: boolean;
  isDeleting: boolean;
  onMove: (_s: CollectionItem) => void;
  onDelete: (_s: CollectionItem) => void;
  onCoverError: (_m: string | null) => void;
  onResetOrder: (_s: CollectionItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: s.id,
    disabled: !canReorder,
  });
  const cover = coverImage(s);
  const sub = [s.product_code, s.product_kind].filter(Boolean).join(" · ");

  return (
    // Kart bir <div>: gezinme yayılmış (absolute inset-0) Link ile, Excel
    // indirme linki onun ÜSTÜNDE kardeş olarak durur. <a> içinde <a> geçersiz
    // HTML'dir ve hydration hatasıyla tüm sayfayı istemcide yeniden
    // çizdiriyordu (donma şikâyeti).
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      /* SAĞ TIK → "Başka kategoriye gönder". Tarayıcının kendi menüsü bu
         kartta bir şey kazandırmıyor. */
      onContextMenu={(e) => { e.preventDefault(); onMove(s); }}
      /* KART: hover'da YALNIZ gölge derinleşir. Kenarlık da değişince kutu iki
         kanaldan birden oynuyor, ızgara fare gezdikçe titriyordu. */
      /* KART ARTIK KIRPMIYOR. `overflow-hidden` kartın üstündeydi ve içindeki
         eylem menüsünü (208px genişliğinde, ~7 satır) KESİYORDU: telefonda
         kart 165 piksel olduğu için menünün sol kenarı ve son satırları —
         "Kategoriye gönder", "Föyü sil" — hiç görünmüyordu. Kırpma artık
         yalnız görselin kendi kutusunda; köşe yuvarlaklığı oraya taşındı. */
      className={cn(
        "group relative flex flex-col rounded-card border border-hairline bg-surface shadow-card transition-shadow duration-[180ms] ease-standard hover:shadow-card-hover",
        isDragging && "z-[4] opacity-60 shadow-drawer",
      )}
    >
      <Link
        href={`/production/${s.id}?from=${encodeURIComponent(backTo)}`}
        aria-label={s.title}
        className="absolute inset-0 z-[1] rounded-card"
      />
      {/* Rozet GÖRSELİN İÇİNDE konumlanır: alt bilgi satırının yüksekliğine
          göre hesaplanmış sabit bir uzaklık (bottom-54px) kullanılıyordu ve
          ürün kodu/cinsi olmayan kartta satır kısaldığı için rozet ADIN
          ÜSTÜNE biniyordu. */}
      {/* GÖRSEL TAM SIĞAR, KIRPILMAZ. Aslı Hanım (Selen aracılığıyla,
          29.10.2026): "Bunların tam sığmasını istedi." object-cover 3/4
          çerçeveyi doldurmak için fotoğrafın üstünü altını kesiyordu —
          askılı bluzun askısı, gecelikin eteği kayboluyordu. Artık görsel
          bütünüyle görünür; artan boşluk beyaz zemin. Beyaz: teknik
          çizimlerin ve stüdyo çekimlerinin kendi zemini, bant fark edilmez. */}
      <div className={cn("relative aspect-[3/4] w-full overflow-hidden rounded-t-card", cover ? "bg-white" : "bg-surface-muted")}>
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" loading="lazy" className="h-full w-full object-contain" />
        ) : (
          /* Görselsiz ürün düzeni bozmaz: aynı oran, nötr yüzey, küçük ikon. */
          <div className="grid h-full w-full place-items-center text-subtle">
            <ImageIcon size={22} strokeWidth={1.5} aria-hidden />
          </div>
        )}
        {/* KONFİRME dışında rozet yok.
            Kart eskiden üç durumdan birini gösteriyordu: "Konfirme" /
            "N eksik" / "Hazır". Aslı Hanım (2026-08-24): "tamamlandı,
            tamamlanmadı, eksik kaldı, geç kaldı… Öyle bir şey istemiyoruz ki."
            Sol ALTTA: sol üst köşe sürükleme tutamacının. */}
        {s.confirmed_at && (
          /* `pointer-events-none`: rozet bir süs, tıklamayı yutmasın — altındaki
             yayılmış bağlantı kartın her noktasında föyü açmalı. */
          <Badge className="pointer-events-none absolute bottom-2 left-2 z-[2] bg-success text-white shadow-card">
            <ShieldCheck size={12} aria-hidden /> Konfirme
          </Badge>
        )}
      </div>

      {/* TUTAMAÇ — sol üstte, bağlantının üstünde. `touch-none`: parmakla
          sürüklerken sayfa kaymasın. */}
      {canReorder && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`${s.title} — sırasını değiştir`}
          title="Sürükleyip bırakarak sırasını değiştir"
          className={cn(
            "tap-target absolute left-2 top-2 z-[3] grid size-8 touch-none place-items-center rounded-control border border-line bg-surface text-muted shadow-card",
            "transition-[background-color,border-color,color] duration-150 hover:border-line-strong hover:bg-surface-muted hover:text-ink",
            isDragging ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          <GripVertical size={17} aria-hidden />
        </button>
      )}

      {/* Kart eylemleri — TEK DÜĞME, ETİKETLİ MENÜ.
          Sıraç (2026-09-17): "Şu taşıma silme ikonları çok küçük ve anlaşılır
          değil, o yüzden görünmüyor." Eskiden beş adet 13 piksellik simge yan
          yana dururdu ve yalnız farede belirirdi; yazıcı / indirme oku /
          klasör oku / çöp kutusunu ayırt etmek tahmin işiydi. Artık işaret HER
          ZAMAN görünür (telefonda da) ve içindeki satırlar okunuyor. */}
      <SheetCardMenu label={s.title}>
        {/* KAPAK — karar ızgaraya bakarken verilir, föyün içinde değil
            (2026-08-30). Föyü açmadan değiştirilir. */}
        <CoverImageButton
          sheetId={s.id}
          title={s.title}
          images={Array.isArray(s.photo_refs) ? s.photo_refs : []}
          onError={onCoverError}
          className={menuItemCls}
          label="Kapak görseli"
        />
        {/* İNDİRME ONAYI: dosya sistemin dışına çıkıyor ve günlüğe yazılıyor
            (2026-08-29). */}
        <DownloadLink
          href={`/production/${s.id}/print`}
          what={`“${s.title}” föyünün çıktısı`}
          label="Çıktı al"
          title="Tek sayfa çıktı — yazdır veya PDF"
          className={menuItemCls}
        >
          <Printer aria-hidden />
          <span>Çıktı al</span>
        </DownloadLink>
        <DownloadLink
          href={`/production/${s.id}/export`}
          what={`“${s.title}” föyünün Excel dosyası`}
          title="Föyü Excel olarak indir"
          className={menuItemCls}
        >
          <FileDown aria-hidden />
          <span>Excel indir</span>
        </DownloadLink>
        {/* SİTEDE AÇ (Sıraç, 18.09.2026: "Web kısmında 'sitede gör' yok").
            Föyü açmadan ürünün sitedeki hâline gitmenin yolu yoktu; katalogda
            dekupeye bakarken "bu sitede nasıl görünüyor?" sorusu tam buradan
            soruluyor. Yayımda olmayan üründe vitrin adresi 404 döneceği için
            yönetim sayfası açılır. */}
        {(s.web_url || s.web_product_id) && (
          <a
            /* Adresi olmayan ürün sitede "özel": `?p=ID` ile yine doğru
               sayfaya gidilir, yönetici girişiyle görünür. */
            href={s.web_url || `https://www.aslifilinta.com/?p=${s.web_product_id}`}
            target="_blank"
            rel="noopener noreferrer"
            className={menuItemCls}
          >
            <ExternalLink aria-hidden />
            <span>Sitede aç</span>
          </a>
        )}
        {/* SİTEDEKİ SIRAYA DÖN — yalnız elle taşınmış kartta.
            Sıraç (23.09.2026): site varsayılan sıra, elle taşıma kalıcı.
            Kalıcı olanın geri alınabilir bir yolu olmalı; yoksa bir kez
            sürüklenen kart sitedeki sırayı bir daha hiç izleyemezdi. */}
        {isAdmin && s.manual_order != null && (
          <button
            type="button"
            onClick={() => onResetOrder(s)}
            className={menuItemCls}
            title="Bu kart elle taşınmış — sitedeki sırasına geri dönsün"
            aria-label={`${s.title} kartını sitedeki sıraya döndür`}
          >
            <RotateCcw aria-hidden />
            <span>Sitedeki sıraya dön</span>
          </button>
        )}
        {/* TAŞI — sağ tıkı bilmeyen için görünür kapı. */}
        <button
          type="button"
          onClick={() => onMove(s)}
          className={menuItemCls}
          aria-label={`${s.title} ürününü başka kategoriye gönder`}
        >
          <FolderInput aria-hidden />
          <span>Kategoriye gönder</span>
        </button>
        {/* SİLME katalogda da var: föyü silmek için tek tek açmak gerekiyordu
            (2026-08-29: "föy düzenleme silme gibi olması gereken ne varsa
            olmalı"). Onay penceresi çıkmadan hiçbir şey silinmez.
            Ayırıcının ALTINDA: geri dönüşü olmayan tek satır. */}
        {isAdmin && (
          <>
            <div className="my-1 h-px bg-hairline" aria-hidden />
            <button
              type="button"
              onClick={() => onDelete(s)}
              disabled={isDeleting}
              className={menuItemDangerCls}
              aria-label={`${s.title} föyünü sil`}
            >
              <Trash2 aria-hidden />
              <span>Föyü sil</span>
            </button>
          </>
        )}
      </SheetCardMenu>

      {/* Ad birincil; kod ve cins tek satırda, sessiz.
          `flex-1`: ızgara satırındaki kartlar en uzun karta göre gerilir;
          kod/cins satırı olmayan kartta artan yükseklik alt bilgi kutusunun
          ALTINDA boş bir şerit bırakıyordu. Fazlalığı kutu yutar, yazı yine
          üstte hizalı durur. */}
      <div className="flex-1 border-t border-hairline px-3 py-2.5">
        <h3 className="truncate text-[13.5px] font-medium tracking-tight text-ink transition-colors duration-150 group-hover:text-brand-strong" title={s.title}>
          {s.title}
        </h3>
        {sub && <p className="mt-0.5 truncate text-[12px] text-subtle">{sub}</p>}
      </div>
    </div>
  );
}
