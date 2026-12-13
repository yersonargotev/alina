import { createFileRoute } from "@tanstack/react-router";

import { EncargoForm } from "@/components/encargos/encargo-form";

export const Route = createFileRoute("/mesera/nuevo-encargo")({
  component: MeseraNuevoEncargo,
});

function MeseraNuevoEncargo() {
  return <EncargoForm basePath="/mesera" />;
}
