import { createFileRoute } from "@tanstack/react-router";

import { EncargoForm } from "@/components/encargos/encargo-form";

export const Route = createFileRoute("/caja/nuevo-encargo")({
  component: CajaNuevoEncargo,
});

function CajaNuevoEncargo() {
  return <EncargoForm basePath="/caja" />;
}
