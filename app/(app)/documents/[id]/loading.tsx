import { OfficeFrame } from "@/components/office/Office";
import { Skeleton } from "@/components/ui/Skeleton";

/** Yazı iskeleti — açılan ekranın aynısı: mavi çubuk, şerit, beyaz yaprak. */
export default function DocLoading() {
  return (
    <OfficeFrame app="word">
      <div aria-busy="true" aria-label="Yazı açılıyor" className="flex min-h-0 flex-1 flex-col">
        <div className="h-12 shrink-0 bg-[var(--office)]" />
        <div className="h-9 shrink-0 pointer-coarse:h-11" />
        <div className="shrink-0 px-1.5 pb-1.5 sm:px-2">
          <div className="h-[86px] rounded-[8px] bg-surface shadow-[0_0_0_1px_rgba(16,23,28,0.06)] max-sm:h-[52px]" />
        </div>
        <div className="min-h-0 flex-1 overflow-hidden bg-[#e4e6e8] sm:pt-9">
          <div className="mx-auto h-full w-full max-w-[953px] space-y-4 bg-white p-6 sm:p-28">
            <Skeleton className="h-7 w-2/5" />
            {["w-full", "w-11/12", "w-full", "w-3/4", "w-full", "w-5/6"].map((w, i) => <Skeleton key={i} className={`h-4 ${w}`} />)}
          </div>
        </div>
      </div>
    </OfficeFrame>
  );
}
