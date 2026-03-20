import { useRealtimeTable } from "@pan-de-yuca/realtime";
import { TableGrid } from "@pan-de-yuca/ui/components/pos/table-grid";
import { CardGridSkeleton } from "@pan-de-yuca/ui/components/skeletons/card-grid-skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/mesera/")({
  component: MeseraIndex,
});

function MeseraIndex() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const tablesQuery = useQuery(trpc.tables.getWithActiveOrders.queryOptions());

  // Realtime: refresh tables when orders change
  useRealtimeTable({ table: "order" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.tables.getWithActiveOrders.queryKey(),
    });
  });

  // Realtime: refresh when order items change (status updates from cocina)
  useRealtimeTable({ table: "order_item" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.tables.getWithActiveOrders.queryKey(),
    });
  });

  const tables =
    tablesQuery.data?.map((table) => ({
      id: table.id,
      number: table.number,
      label: table.label,
      capacity: table.capacity,
      activeOrders: table.orders.length,
    })) ?? [];

  const handleTableSelect = (tableId: string) => {
    navigate({ to: "/mesera/mesa/$tableId", params: { tableId } });
  };

  if (tablesQuery.isLoading) {
    return <CardGridSkeleton cards={8} />;
  }

  if (tablesQuery.error) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-destructive text-sm">
          Error al cargar las mesas. Intente de nuevo.
        </p>
      </div>
    );
  }

  return (
    <div className="p-3 md:p-4">
      <h1 className="mb-3 font-bold text-xl md:mb-4">Mesas</h1>
      <TableGrid onTableSelect={handleTableSelect} tables={tables} />
    </div>
  );
}
