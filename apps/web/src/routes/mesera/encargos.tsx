import { createFileRoute } from "@tanstack/react-router";

import { EncargoList } from "@/components/encargos/encargo-list";

export const Route = createFileRoute("/mesera/encargos")({
  component: MeseraEncargos,
});

function MeseraEncargos() {
  return <EncargoList basePath="/mesera" />;
}
