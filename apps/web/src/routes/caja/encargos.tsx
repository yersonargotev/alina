import { createFileRoute } from "@tanstack/react-router";

import { EncargoList } from "@/components/encargos/encargo-list";

export const Route = createFileRoute("/caja/encargos")({
  component: CajaEncargos,
});

function CajaEncargos() {
  return <EncargoList basePath="/caja" />;
}
