import { createFileRoute } from "@tanstack/react-router";

import { PortionsPage } from "@/components/inventory/portions-page";

export const Route = createFileRoute("/cocina/porciones")({
  component: PortionsRoute,
});

function PortionsRoute() {
  return <PortionsPage userRole="cocina" />;
}
