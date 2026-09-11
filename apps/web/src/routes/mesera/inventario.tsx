import { createFileRoute } from "@tanstack/react-router";
import { InventoryPage } from "@/components/inventory/inventory-page";

export const Route = createFileRoute("/mesera/inventario")({
  component: InventoryRoute,
});

function InventoryRoute() {
  const { userRole } = Route.useRouteContext();
  return <InventoryPage isAdmin={userRole === "admin"} />;
}
