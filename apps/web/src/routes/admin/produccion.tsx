import { createFileRoute } from "@tanstack/react-router";

import { ProductionPage } from "@/components/inventory/production-page";

export const Route = createFileRoute("/admin/produccion")({
  component: ProductionRoute,
});

function ProductionRoute() {
  return <ProductionPage userRole="admin" />;
}
