import { Skeleton } from "@pan-de-yuca/ui/components/skeleton";
import { cn } from "@pan-de-yuca/ui/lib/utils";

interface CardGridSkeletonProps {
  cards?: number;
  className?: string;
  showHeader?: boolean;
}

/**
 * Skeleton composition for card grid layouts (table grid, order cards, admin lists).
 * Matches the grid responsive pattern: 1-col mobile, 2-col sm, 3-col lg, 4-col xl.
 */
function CardGridSkeleton({
  cards = 6,
  className,
  showHeader = true,
}: CardGridSkeletonProps) {
  return (
    <div aria-busy="true" className={cn("p-3 md:p-4", className)}>
      {showHeader && (
        <div className="mb-3 md:mb-4">
          <Skeleton aria-hidden="true" className="h-7 w-32" />
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: cards }, (_, i) => (
          <div
            aria-hidden="true"
            className="flex flex-col gap-3 p-4 ring-1 ring-foreground/10"
            key={`skeleton-card-${String(i)}`}
          >
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export type { CardGridSkeletonProps };
export { CardGridSkeleton };
