import { useRealtimeTopic } from "@alina/realtime";
import { buttonVariants } from "@alina/ui/components/button";
import { Page, PageHeader } from "@alina/ui/components/page";
import { TableGrid } from "@alina/ui/components/pos/table-grid";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/mesera/")({
  component: MeseraIndex,
});

const describeTables = (free: number, occupied: number) =>
  `${free} ${free === 1 ? "libre" : "libres"} · ${occupied} ${occupied === 1 ? "ocupada" : "ocupadas"}`;

function MeseraIndex() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const tablesQuery = useQuery(trpc.tables.getWithActiveOrders.queryOptions());

  // Realtime: refresh tables when orders change
  useRealtimeTopic("order", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.tables.getWithActiveOrders.queryKey(),
    });
  });

  // Realtime: refresh when order items change (status updates from cocina)
  useRealtimeTopic("order_item", () => {
    void queryClient.invalidateQueries({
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
  const occupied = tables.filter((table) => table.activeOrders > 0).length;

  const handleTableSelect = (tableId: string) => {
    void navigate({ to: "/mesera/mesa/$tableId", params: { tableId } });
  };

  const header = (
    <PageHeader
      actions={
        <Link className={buttonVariants()} to="/mesera/nuevo-pedido">
          <Plus aria-hidden="true" />
          Nuevo pedido
        </Link>
      }
      description={
        tablesQuery.data
          ? describeTables(tables.length - occupied, occupied)
          : "Toca una mesa para ver sus pedidos."
      }
      title="Mesas"
    />
  );

  if (tablesQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={8} className="p-0 md:p-0" showHeader={false} />
      </Page>
    );
  }

  if (tablesQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar las mesas. Intente de nuevo.
        </p>
      </Page>
    );
  }

  return (
    <Page>
      {header}
      <TableGrid onTableSelect={handleTableSelect} tables={tables} />
    </Page>
  );
}
