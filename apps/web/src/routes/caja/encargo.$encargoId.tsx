import { EncargoDetail } from "@/components/encargos/encargo-detail";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/caja/encargo/$encargoId")({
  component: CajaEncargoDetail,
});

function CajaEncargoDetail() {
  const { encargoId } = Route.useParams();
  return <EncargoDetail basePath="/caja" encargoId={encargoId} />;
}
