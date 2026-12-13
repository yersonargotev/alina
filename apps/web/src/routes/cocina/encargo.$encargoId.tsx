import { createFileRoute } from "@tanstack/react-router";

import { EncargoDetail } from "@/components/encargos/encargo-detail";
import { EncargoPreparePanel } from "@/components/encargos/encargo-prepare";

export const Route = createFileRoute("/cocina/encargo/$encargoId")({
  component: CocinaEncargoDetail,
});

function CocinaEncargoDetail() {
  const { encargoId } = Route.useParams();
  return (
    <EncargoDetail
      actions={<EncargoPreparePanel encargoId={encargoId} />}
      basePath="/cocina"
      encargoId={encargoId}
    />
  );
}
