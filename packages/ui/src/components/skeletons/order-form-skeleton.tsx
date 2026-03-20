import { Skeleton } from "@pan-de-yuca/ui/components/skeleton";
import { cn } from "@pan-de-yuca/ui/lib/utils";

interface OrderFormSkeletonProps {
  className?: string;
}

/**
 * Skeleton composition for the nuevo-pedido (new order) form.
 * Split layout on desktop (product grid + summary card), stacked on mobile.
 */
function OrderFormSkeleton({ className }: OrderFormSkeletonProps) {
  return (
    <div aria-busy="true" className={cn("p-3 md:p-4", className)}>
      {/* Header */}
      <div className="mb-3 flex items-center gap-2 md:mb-4">
        <Skeleton aria-hidden="true" className="size-8" />
        <Skeleton aria-hidden="true" className="h-7 w-40" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* Left: table + product grid */}
        <div className="space-y-6">
          {/* Table selection placeholder */}
          <div className="flex items-center gap-2">
            <Skeleton aria-hidden="true" className="h-5 w-24" />
            <Skeleton aria-hidden="true" className="h-7 w-20" />
          </div>

          {/* Category tabs */}
          <div>
            <Skeleton aria-hidden="true" className="mb-3 h-6 w-48" />
            <div className="mb-4 flex gap-2">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton
                  aria-hidden="true"
                  className="h-8 w-20"
                  key={`skeleton-tab-${String(i)}`}
                />
              ))}
            </div>
            {/* Product cards grid */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <div
                  aria-hidden="true"
                  className="flex flex-col gap-2 p-3 ring-1 ring-foreground/10"
                  key={`skeleton-product-${String(i)}`}
                >
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: order summary card */}
        <div
          aria-hidden="true"
          className="hidden h-fit p-4 ring-1 ring-foreground/10 lg:block"
        >
          <div className="flex items-center gap-2">
            <Skeleton className="size-5" />
            <Skeleton className="h-5 w-40" />
          </div>
          <div className="mt-4 border-t pt-4">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-3/4" />
            <Skeleton className="mt-2 h-4 w-2/3" />
          </div>
          <div className="mt-4 border-t pt-4">
            <Skeleton className="h-9 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

export type { OrderFormSkeletonProps };
export { OrderFormSkeleton };
