import { Skeleton } from "@pan-de-yuca/ui/components/skeleton";
import { cn } from "@pan-de-yuca/ui/lib/utils";

interface TableDetailSkeletonProps {
  className?: string;
  orders?: number;
}

/**
 * Skeleton composition for the mesa detail view (table orders list).
 * Header with table name + grid of order card skeletons.
 */
function TableDetailSkeleton({
  className,
  orders = 3,
}: TableDetailSkeletonProps) {
  return (
    <div aria-busy="true" className={cn("p-3 md:p-4", className)}>
      {/* Header */}
      <div className="mb-3 flex items-center justify-between md:mb-4">
        <div className="flex items-center gap-2">
          <Skeleton aria-hidden="true" className="size-8" />
          <Skeleton aria-hidden="true" className="h-7 w-32" />
        </div>
        <Skeleton aria-hidden="true" className="h-8 w-32" />
      </div>

      {/* Order cards grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: orders }, (_, i) => (
          <div
            aria-hidden="true"
            className="flex flex-col gap-3 p-4 ring-1 ring-foreground/10"
            key={`skeleton-order-${String(i)}`}
          >
            {/* Order header */}
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-16" />
            </div>
            <Skeleton className="h-3 w-24" />
            {/* Order items */}
            <div className="space-y-2 border-t pt-3">
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-16" />
              </div>
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-16" />
              </div>
            </div>
            {/* Footer */}
            <div className="flex items-center gap-2 border-t pt-3">
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-8 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export type { TableDetailSkeletonProps };
export { TableDetailSkeleton };
