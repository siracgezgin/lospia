import { Skeleton } from "@/components/ui/Skeleton";
import { PLAN_KINDS } from "@/lib/year-plan/model";

/** Annual Plan iskeleti — araç çubuğu + aylar solda, dört renkli liste. */
export default function AnnualPlanLoading() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex shrink-0 items-center border-b border-hairline bg-surface px-3 py-1.5 sm:px-4">
        <Skeleton className="h-9 w-36 rounded-control" />
        <Skeleton className="ml-auto h-9 w-28 rounded-control" />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-hidden px-3 pt-3 lg:grid-cols-[96px_1.2fr_1fr_1fr_1fr]">
        <span className="hidden lg:block" />
        {PLAN_KINDS.map((k, i) => (
          <div key={k.key} className="space-y-1.5 rounded-t-card p-2" style={{ backgroundColor: k.lane }}>
            <div className="h-10" />
            {Array.from({ length: 9 - i }, (_, n) => <div key={n} className="h-[34px] animate-pulse rounded-[9px] bg-white/80" />)}
          </div>
        ))}
      </div>
    </div>
  );
}
