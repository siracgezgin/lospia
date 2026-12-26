import { OfficeFrame } from "@/components/office/Office";

/**
 * Tablo iskeleti — GERÇEK düzen: yeşil başlık çubuğu, sekmeler, şerit, formül
 * çubuğu ve ızgara. Klasörden tabloya basınca ekran bir an boş kalıyor,
 * kullanıcı ikinci kez tıklıyordu.
 */
export default function SheetDetailLoading() {
  return (
    <OfficeFrame app="excel">
      <div aria-busy="true" aria-label="Yükleniyor" className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-3 bg-[var(--office)] px-4">
          <span className="size-8 rounded-[8px] bg-white/25" />
          <span className="h-4 w-48 animate-pulse rounded bg-white/30" />
        </div>
        <div className="h-9 shrink-0" />
        <div className="mx-2 mb-1.5 h-[86px] shrink-0 animate-pulse rounded-[8px] bg-white" />
        <div className="h-9 shrink-0 border-y border-line" />
        <div
          className="min-h-0 flex-1 bg-white"
          style={{ backgroundImage: "linear-gradient(#e3e6e8 1px,transparent 1px),linear-gradient(90deg,#e3e6e8 1px,transparent 1px)", backgroundSize: "96px 24px" }}
        />
        <div className="h-9 shrink-0 border-t border-line" />
        <div className="h-7 shrink-0 border-t border-hairline" />
      </div>
    </OfficeFrame>
  );
}
