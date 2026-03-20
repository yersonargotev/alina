import { Skeleton } from "@pan-de-yuca/ui/components/skeleton";
import { cn } from "@pan-de-yuca/ui/lib/utils";

interface KitchenBoardSkeletonProps {
  className?: string;
  ordersPerColumn?: number;
}

function KitchenOrderCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col gap-3 p-4 ring-1 ring-foreground/10"
    >
      <div className="flex items-center justify-between">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-4 w-16" />
      </div>
      <Skeleton className="h-3 w-32" />
      <div className="border-t pt-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-8 w-20" />
          </div>
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton composition for the kitchen board.
 * 3 columns on lg+ (pending/preparing/ready), single stacked column on mobile.
 */
function KitchenBoardSkeleton({
  className,
  ordersPerColumn = 3,
}: KitchenBoardSkeletonProps) {
  const columns = [
    { label: "w-28", bg: "bg-yellow-500/5", headerBg: "bg-yellow-500/15" },
    { label: "w-36", bg: "bg-blue-500/5", headerBg: "bg-blue-500/15" },
    { label: "w-20", bg: "bg-green-500/5", headerBg: "bg-green-500/15" },
  ];

  return (
    <div
      aria-busy="true"
      className={cn("grid h-full grid-cols-1 gap-0 lg:grid-cols-3", className)}
    >
      {columns.map((col, colIndex) => (
        <div
          className={cn("flex flex-col border-r", col.bg)}
          key={`skeleton-col-${String(colIndex)}`}
        >
          <div
            className={cn("sticky top-0 z-10 border-b px-4 py-3", col.headerBg)}
          >
            <Skeleton aria-hidden="true" className={cn("h-6", col.label)} />
          </div>
          <div className="flex-1 space-y-3 p-3">
            {Array.from({ length: ordersPerColumn }, (_, i) => (
              <KitchenOrderCardSkeleton
                key={`skeleton-order-${String(colIndex)}-${String(i)}`}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export type { KitchenBoardSkeletonProps };
export { KitchenBoardSkeleton };
