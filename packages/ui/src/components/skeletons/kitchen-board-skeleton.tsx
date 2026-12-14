import { Skeleton } from "@alina/ui/components/skeleton";
import { cn } from "@alina/ui/lib/utils";

interface KitchenBoardSkeletonProps {
  className?: string;
  ordersPerColumn?: number;
}

function KitchenOrderCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="bg-card ring-border rounded-surface flex flex-col shadow-sm ring-1"
    >
      <div className="flex items-start justify-between gap-3 p-4 pb-3">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-4 w-32" />
        </div>
        <Skeleton className="h-5 w-16" />
      </div>
      <div className="border-border flex flex-col gap-3 border-t p-4">
        <Skeleton className="h-6 w-40" />
        <div className="flex items-center justify-between">
          <Skeleton className="rounded-control h-6 w-20" />
          <Skeleton className="rounded-control h-12 w-32" />
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton composition for the kitchen board: three lanes on lg+
 * (pending/preparing/ready), status pills over a single lane below that.
 */
function KitchenBoardSkeleton({
  className,
  ordersPerColumn = 3,
}: KitchenBoardSkeletonProps) {
  const lanes = ["w-32", "w-32", "w-24"];

  return (
    <div aria-busy="true" className={cn("flex flex-col gap-4", className)}>
      <div aria-hidden="true" className="flex gap-2 lg:hidden">
        {lanes.map((width, laneIndex) => (
          <Skeleton
            className={cn("rounded-control h-11", width)}
            key={`skeleton-pill-${String(laneIndex)}`}
          />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3 lg:items-start">
        {lanes.map((width, laneIndex) => (
          <div
            className={cn(
              "flex-col gap-3",
              laneIndex === 0 ? "flex" : "hidden lg:flex"
            )}
            key={`skeleton-lane-${String(laneIndex)}`}
          >
            <Skeleton
              aria-hidden="true"
              className={cn("hidden h-7 lg:block", width)}
            />
            {Array.from({ length: ordersPerColumn }, (_, i) => (
              <KitchenOrderCardSkeleton
                key={`skeleton-order-${String(laneIndex)}-${String(i)}`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export type { KitchenBoardSkeletonProps };
export { KitchenBoardSkeleton };
