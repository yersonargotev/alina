import { createFileRoute } from "@tanstack/react-router";

import { EncargoDetail } from "@/components/encargos/encargo-detail";

export const Route = createFileRoute("/mesera/encargo/$encargoId")({
  component: MeseraEncargoDetail,
});

function MeseraEncargoDetail() {
  const { encargoId } = Route.useParams();
  return (
    <EncargoDetail
      basePath="/mesera"
      canCompleteHandover
      canDispatch
      encargoId={encargoId}
    />
  );
}
