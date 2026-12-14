import { formatPrice } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";

import { useTRPC } from "@/utils/trpc";

/** Today's sales for the caja page headers; shares the daily summary query, so it adds no request */
export function TodaySalesChip() {
  const trpc = useTRPC();
  const summaryQuery = useQuery(trpc.orders.getDailySummary.queryOptions({}));

  return (
    <span className="bg-success-soft text-success border-success-line rounded-control inline-flex h-11 items-center border px-4 text-sm font-medium whitespace-nowrap tabular-nums">
      Hoy: ${formatPrice(summaryQuery.data?.totalSales ?? 0)}
    </span>
  );
}
