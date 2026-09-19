import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { useTRPC } from "@/utils/trpc";
import {
  CONFIRMATION_LABEL,
  channelLabel,
  HANDOVER_LABEL,
  PaymentSummary,
  PREPARATION_LABEL,
  paymentLabel,
  paymentTone,
  StateBadge,
} from "./encargo-copy";

export function EncargoList({ basePath }: { basePath: "/caja" | "/mesera" }) {
  const trpc = useTRPC();
  const listQuery = useQuery(trpc.encargos.list.queryOptions());
  const newTo =
    basePath === "/mesera" ? "/mesera/nuevo-encargo" : "/caja/nuevo-encargo";

  if (listQuery.isLoading) {
    return <CardGridSkeleton />;
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-semibold text-lg">Encargos</h1>
        <Button render={<Link to={newTo} />}>
          <Plus aria-hidden="true" className="size-4" />
          Nuevo encargo
        </Button>
      </div>
      {listQuery.data?.length ? (
        <div className="grid gap-3">
          {listQuery.data.map((row) => {
            const detailTo =
              basePath === "/mesera"
                ? "/mesera/encargo/$encargoId"
                : "/caja/encargo/$encargoId";
            return (
              <Link
                className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                key={row.id}
                params={{ encargoId: row.id }}
                to={detailTo}
              >
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-3">
                    <div>
                      <CardTitle className="text-base">
                        {row.customerName}
                      </CardTitle>
                      <p className="text-muted-foreground text-sm">
                        {row.customerPhone} · {row.fulfillmentDate} ·{" "}
                        {channelLabel(row.fulfillmentChannel)}
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1">
                      <StateBadge label={CONFIRMATION_LABEL} tone="ok" />
                      <StateBadge label={PREPARATION_LABEL} tone="wait" />
                      <StateBadge label={HANDOVER_LABEL} tone="wait" />
                      <StateBadge
                        label={paymentLabel(row.payment.status)}
                        tone={paymentTone(row.payment.status)}
                      />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <PaymentSummary
                      balance={row.payment.balance}
                      paidAmount={row.payment.paidAmount}
                      totalAmount={row.payment.totalAmount}
                    />
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          No hay encargos confirmados.
        </p>
      )}
    </div>
  );
}
