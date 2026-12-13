import { createFileRoute } from "@tanstack/react-router";

import { EncargoList } from "@/components/encargos/encargo-list";

export const Route = createFileRoute("/cocina/encargos")({
  component: CocinaEncargos,
});

function CocinaEncargos() {
  return <EncargoList basePath="/cocina" />;
}
