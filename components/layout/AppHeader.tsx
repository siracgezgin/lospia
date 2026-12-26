"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import { ChevronDown, LogOut, Mail, Shield, Settings, UserRound, Bell } from "lucide-react";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { GlobalSearch } from "@/components/search/GlobalSearch";
import { PersonAvatar } from "@/components/ui/PersonAvatar";
import { IconTile } from "@/components/icons/IconTile";
import { BookGlyph, CheckGlyph, HomeGlyph, PersonGlyph, type AppIcon } from "@/components/icons/glyphs";
import { HUE } from "@/lib/design/hues";
import { getModuleEntry } from "@/lib/modules/registry";
import { NAV_DIRECTORY } from "@/lib/nav/app-nav";
import { getPersonDisplayName } from "@/lib/utils/person-display";
import { ROLE_LABELS, personTitle } from "@/lib/utils/roles";
import { canManageSettings } from "@/lib/auth/permissions";
import { signOut } from "@/lib/actions/auth";
import type { Workspace, Notification, WorkspaceRole } from "@/types";

interface Props {
  workspace: Pick<Workspace, "id" | "name"> | null;
  unreadCount: number;
  userId: string;
  userName?: string | null;
  userEmail?: string | null;
  /** profiles.avatar_url — kişinin kendi fotoğrafı. */
  userAvatarUrl?: string | null;
  /** workspace_members.job_title — rol yerine bunu yazarız (bkz. personTitle). */
  userJobTitle?: string | null;
  /** Kişinin Ayarlar'da seçilmiş rengi — panodaki ve takvimdeki ile aynı. */
  userColorHex?: string | null;
  notifications?: Notification[];
  deadTaskIds?: string[];
  userRole?: WorkspaceRole;
}

interface PageTitle {
  /** Adresin başlangıcı — ilk eşleşen kazanır, dar olan üstte durur. */
  at: string;
  title: string;
  icon: AppIcon;
  hex: string;
}

/** Dizinde kaydı olan ekran: ad, simge ve renk registry'den gelir — başlık,
 *  sol menü ve Operation Modules AYRIŞAMAZ (tek terminoloji kuralı). `title`
 *  yalnız bir modülün alt sayfası kendi adını taşıyorsa verilir. */
function page(at: string, key: string, title?: string): PageTitle {
  const m = getModuleEntry(key);
  return { at, title: title ?? m.title, icon: m.icon, hex: m.hex };
}

/** Başlık NEREDE olduğunu söyler; marka ve çalışma alanı sol menüdedir. */
const PAGE_TITLES: PageTitle[] = [
  { at: "/home", title: "Home Page", icon: HomeGlyph, hex: HUE.brand },
  page("/admin-board", "admin-board"),
  page("/board", "board"),
  page("/planning", "planning"),
  page("/annual-plan", "annual-plan"),
  page("/list", "list"),
  page("/goals", "goals"),
  /* Raporlar List yüzeyinin son SEKMESİDİR ama kendi adı vardır: başlık "List"
     derken kart "Reports" diyordu — kullanıcı "Reports"a tıklayıp "List" yazan
     bir ekrana düşüyordu. Menüde yine List satırı yanar (bkz. lib/nav/app-nav
     → ROUTE_OWNER): yüzey aynı, ekranın adı kendi adı. */
  page("/dashboard", "dashboard"),
  /* Kişi bazlı tek sayfa rapor — /reports/[id]. Eşleşme yoktu ve başlık
     çubuğu bomboş çiziliyordu. */
  page("/reports", "dashboard", "Person Report"),
  page("/collection/maliyet", "maliyet"),
  page("/collection/veri", "collection-data"),
  page("/collection/odeme", "odeme"),
  page("/collection/siparis", "collection", "Order Review"),
  page("/collection", "collection"),
  page("/production", "collection", "Production Sheet"),
  { at: NAV_DIRECTORY.href, title: NAV_DIRECTORY.label, icon: NAV_DIRECTORY.icon, hex: NAV_DIRECTORY.hex },
  page("/documents", "documents"),
  page("/sheets", "documents"),
  page("/newsletter", "newsletter"),
  page("/stock", "stock"),
  page("/crm", "crm"),
  page("/customers", "crm", "Customers"),
  page("/activity", "activity"),
  { at: "/profile", title: "Profile", icon: PersonGlyph, hex: HUE.navy },
  { at: "/rules", title: "Rules", icon: BookGlyph, hex: HUE.blue },
  page("/archive", "archive"),
  page("/trash", "trash"),
  page("/settings", "settings"),
  { at: "/tasks/", title: "Task", icon: CheckGlyph, hex: HUE.teal },
];

/**
 * PROFİL MENÜSÜ — kimlik + kişinin kendi sayfalarına giden kapı.
 *
 * Sıraç (2026-08-29): "En basitinden webde sağ üstte profil kartına tıklayınca
 * bir anlam ifade etmiyor ama aslında anlam ifade etmeli. Sitede işlevsiz,
 * gereksiz şeyler olmamalı."
 *
 * Haklı iki eksik vardı:
 *  • Menüde /profile'a giden bağlantı YOKTU. Üye için menü yalnız adını
 *    tekrar edip "Çıkış yap" sunuyordu — yani hiçbir işe yaramıyordu.
 *  • Uygulamada fotoğraf yükleyici var (Ayarlar → Kimlik) ama başlıktaki
 *    rozet baş harf çiziyordu; kişi kendi fotoğrafını yükleyip hiçbir yerde
 *    göremiyordu. Artık her yerdeki ile aynı `PersonAvatar`.
 */
function ProfileMenu({
  displayName,
  email,
  role,
  photoUrl,
  jobTitle,
  colorHex,
}: {
  displayName: string;
  email: string | null;
  role: WorkspaceRole;
  photoUrl: string | null;
  jobTitle: string | null;
  colorHex: string | null;
}) {
  /* Rol bir YETKİ bilgisidir. Ünvan yazılmışsa o görünür; yazılmamışsa rol
     yalnız yöneticiye çıkar (bkz. lib/utils/roles.ts → personTitle). */
  const viewerIsAdmin = canManageSettings(role);
  const subtitle = personTitle({ jobTitle, role, viewerIsAdmin });
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      /* Esc menüyü kapatır ve odağı AÇAN düğmeye geri verir. Geri vermeyince
         klavye kullanıcısı sayfanın en başına düşüyordu. */
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 items-center gap-2 rounded-control py-1 pl-2 pr-1.5 transition-colors duration-150 hover:bg-surface-muted active:bg-surface-sunken"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Hesap menüsü — ${displayName}`}
        title={subtitle ? `${displayName} · ${subtitle}` : displayName}
      >
        <PersonAvatar name={displayName} photoUrl={photoUrl} colorHex={colorHex} size="sm" />
        <div className="hidden flex-col text-left leading-tight sm:flex">
          <span className="max-w-[160px] truncate text-[13px] font-medium text-ink">{displayName}</span>
          {subtitle && <span className="max-w-[160px] truncate text-[12px] text-subtle">{subtitle}</span>}
        </div>
        <ChevronDown
          size={13}
          className={`text-subtle transition-transform duration-200 ease-standard ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="anim-fade-down absolute right-0 top-full z-50 mt-1.5 w-64 origin-top-right overflow-hidden rounded-card border border-hairline bg-surface shadow-pop"
        >
          {/* Kimlik — ad + e-posta. Rol aşağıda BİR kez yazar. */}
          <div className="flex items-center gap-3 border-b border-line bg-surface-muted/60 px-4 py-3.5">
            <PersonAvatar name={displayName} photoUrl={photoUrl} colorHex={colorHex} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{displayName}</p>
              <p className="flex items-center gap-1.5 truncate text-[12px] text-subtle">
                <Mail size={11} className="shrink-0" />
                <span className={email ? "truncate" : "truncate italic text-subtle/80"}>
                  {email ?? "E-posta eklenmedi"}
                </span>
              </p>
            </div>
          </div>

          {/* Rol satırı YALNIZ yöneticide. Üye kendi ünvanını Profil'den yazar
              ve her yerde onunla görünür. */}
          {viewerIsAdmin && (
            <div className="border-b border-line px-4 py-2.5">
              <div className="flex items-center gap-2 text-[12.5px] text-muted">
                <Shield size={13} className="shrink-0 text-subtle" />
                <span>{ROLE_LABELS[role]}</span>
              </div>
            </div>
          )}

          <div className="py-1">
            <MenuLink href="/profile" icon={UserRound} label="Profilim" onGo={() => setOpen(false)} />
            {/* Hareket kaydı VERİ DÜZEYİNDE yönetici-only (RLS). Bağlantı herkese
                çiziliyordu: üye tıklıyor ve "bu alan yalnızca yöneticilere açık"
                ekranına düşüyordu (Sıraç, 2026-08-29: "bu da gereksiz bilgi").
                Çıkmaza götüren kapıyı hiç açmamak, çıkmazı açıklamaktan iyidir. */}
            {canManageSettings(role) && (
              <>
                <MenuLink href="/activity" icon={Bell} label="Hareketlerim" onGo={() => setOpen(false)} />
                <MenuLink href="/settings" icon={Settings} label="Ayarlar" onGo={() => setOpen(false)} />
              </>
            )}
          </div>

          <form action={signOut} className="border-t border-line">
            <button
              type="submit"
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-muted transition-colors duration-150 hover:bg-danger/10 hover:text-danger"
            >
              <LogOut size={15} className="shrink-0" />
              Çıkış yap
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** Menü satırı — hepsi aynı yükseklikte, aynı ikon boyunda. */
function MenuLink({
  href, icon: Icon, label, onGo,
}: { href: string; icon: typeof Settings; label: string; onGo: () => void }) {
  return (
    <Link
      href={href}
      onClick={onGo}
      className="group flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink"
    >
      <Icon size={15} className="shrink-0 text-subtle transition-colors duration-150 group-hover:text-brand" />
      {label}
    </Link>
  );
}

export function AppHeader({
  unreadCount, userId, userName, userEmail, userAvatarUrl = null, userJobTitle = null, userColorHex = null, notifications = [], deadTaskIds = [], userRole = "member",
}: Props) {
  const pathname = usePathname();
  const current = PAGE_TITLES.find((t) => pathname.startsWith(t.at));
  const displayName = getPersonDisplayName(userName ?? userEmail ?? null);

  /* Telefonda profil kartı ÇİZİLMEZ: kimlik satırları (Profilim · Çıkış yap)
     artık mobil menü çekmecesinin altında duruyor. İkisini birden göstermek,
     aynı işi iki ayrı yerden yaptıran o "her şey her yerde" hissini üretiyordu
     (2026-08-29). Masaüstünde sol menüde kimlik yok, orada tek kapı bu. */

  return (
    /* KATMAN SIRASI (tek yerde tanımlı):
         z-50  modal / çekmece / açılır liste (portal)
         z-40  uygulama kabuğu — bu başlık + mobil alt gezinme
         z-20  sayfa içi yapışkan başlıklar (ızgara satırı, görev aksiyon çubuğu)
         z-10  kart içi yapışkanlar
       Başlık eskiden z-30'daydı; Planlama ızgarasının yapışkan satırı da
       z-30'daydı ve DOM'da sonra geldiği için profil menüsünün ÜSTÜNE
       çiziliyordu — menü kırpılmış görünüyordu (2026-08-20 geri bildirimi). */
    <header className="relative z-40 flex h-14 shrink-0 items-center justify-between border-b border-hairline bg-surface px-4 sm:px-5">
      {/* key={pathname} — rota değişince başlık yumuşakça belirir.
          Eşleşme yoksa BOŞ bir <h1> çizilmez: ekran okuyucuya adsız başlık
          duyuruluyordu. Simge, sol menüde az önce basılan kutunun aynısıdır. */}
      <div className="flex min-w-0 items-center">
        {current && (
          <div key={pathname} className="anim-fade flex min-w-0 items-center gap-2.5 sm:gap-3">
            <IconTile icon={current.icon} hex={current.hex} />
            <h1 className="truncate text-[16px] font-semibold tracking-tight text-ink sm:text-[18px]">
              {current.title}
            </h1>
          </div>
        )}
      </div>

      {/* shrink-0: uzun sayfa başlığı çan/profil alanını sıkıştırmasın —
          telefonda başlık uzayınca çan düğmesi eziliyordu. */}
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        {/* Genel arama çanın SOLUNDA: soldan sağa "ara → haber al → kimliğim"
            sırası okunur; telefonda da ikon kalır, gizlenmez. */}
        <GlobalSearch />
        <NotificationBell unreadCount={unreadCount} userId={userId} notifications={notifications} deadTaskIds={deadTaskIds} />
        <div className="hidden md:block">
          <ProfileMenu
            displayName={displayName}
            email={userEmail ?? null}
            role={userRole}
            photoUrl={userAvatarUrl}
            jobTitle={userJobTitle}
            colorHex={userColorHex}
          />
        </div>
      </div>
    </header>
  );
}
