import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { InventoryPage } from "@/components/inventory/inventory-page";

const inventarioSearchSchema = z.object({
  itemId: z.string().uuid().optional(),
});

export const Route = createFileRoute("/admin/inventario")({
  validateSearch: (search) => inventarioSearchSchema.parse(search),
  component: InventoryRoute,
});

function InventoryRoute() {
  const { userRole } = Route.useRouteContext();
  const { itemId } = Route.useSearch();
  return <InventoryPage focusedItemId={itemId} userRole={userRole} />;
}
