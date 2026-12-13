import { createFileRoute } from "@tanstack/react-router";

import { EncargoDetail } from "@/components/encargos/encargo-detail";

export const Route = createFileRoute("/caja/encargo/$encargoId")({
  component: CajaEncargoDetail,
});

function CajaEncargoDetail() {
  const { encargoId } = Route.useParams();
  const { userRole } = Route.useRouteContext();
  return (
    <EncargoDetail
      basePath="/caja"
      canAuthorizeRefund={userRole === "admin"}
      canCompleteHandover={userRole === "admin"}
      canDispatch={userRole === "admin"}
      canExecuteRefund
      encargoId={encargoId}
    />
  );
}
