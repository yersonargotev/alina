import { createFileRoute } from "@tanstack/react-router";

import { PortionsPage } from "@/components/inventory/portions-page";

export const Route = createFileRoute("/admin/porciones")({
  component: PortionsRoute,
});

function PortionsRoute() {
  return <PortionsPage userRole="admin" />;
}
