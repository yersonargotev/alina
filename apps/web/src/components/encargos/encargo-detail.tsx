import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Page, PageHeader } from "@alina/ui/components/page";
import { Separator } from "@alina/ui/components/separator";
import { OrderFormSkeleton } from "@alina/ui/components/skeletons/order-form-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { useTRPC } from "@/utils/trpc";

import {
  EncargoAuthorizeRefundForm,
  EncargoCancelForm,
  EncargoCancelPreparedForm,
} from "./encargo-cancel-form";
import {
  CANCELLED_LABEL,
  CONFIRMATION_LABEL,
  channelLabel,
  ENTRY_CLASS,
  formatEventTime,
  handoverLabel,
  handoverTone,
  methodLabel,
  moneyState,
  PaymentSummary,
  preparationLabel,
  preparationTone,
  StateBadge,
} from "./encargo-copy";
import { EncargoHandoverPanel } from "./encargo-handover-form";
import { formatFulfillmentDate } from "./encargo-list.helpers";
import { EncargoPaymentForm } from "./encargo-payment-form";
import {
  EncargoLots,
  EncargoProductions,
  EncargoRequirements,
} from "./encargo-progress";
import { EncargoRefundExecuteForm } from "./encargo-refund-execute-form";
import { EncargoReviseForm } from "./encargo-revise-form";

type EncargoBasePath = "/caja" | "/mesera" | "/cocina";
type EncargoDetailData = NonNullable<
  inferRouterOutputs<AppRouter>["encargos"]["detail"]
>;

function listPath(basePath: EncargoBasePath) {
  if (basePath === "/mesera") {
    return "/mesera/encargos" as const;
  }
  if (basePath === "/caja") {
    return "/caja/encargos" as const;
  }
  return "/cocina/encargos" as const;
}

function agreementCaption(encargo: {
  cancellation: { reason: string | null; status: "active" | "cancelled" };
  fulfillmentDate: string;
  preparation: {
    covered: boolean;
    plannedPreparationDate: string | null;
    status: "pending" | "scheduled" | "in_progress" | "ready";
  };
}) {
  if (encargo.cancellation.status === "cancelled") {
    return encargo.cancellation.reason
      ? `Cancelado: ${encargo.cancellation.reason}`
      : "Cancelado.";
  }
  if (encargo.preparation.status === "pending") {
    return "Confirmado. La programación en cocina reserva existencias.";
  }
  return `Preparación ${preparationLabel(encargo.preparation.status, encargo.preparation.covered).toLowerCase()}.`;
}

function EncargoMoneyBadge({
  payment,
  pendingRefund,
}: {
  payment: {
    excessAmount: number;
    retainedAmount: number;
    status: "unpaid" | "partial" | "paid";
  };
  pendingRefund: boolean;
}) {
  const state = moneyState({ payment, pendingRefund });
  return <StateBadge label={state.label} tone={state.tone} />;
}

function eventChannelLabel(event: {
  collectionChannel: "pickup" | "delivery";
  collectorName: string | null;
  kind: "payment" | "refund";
}) {
  if (event.kind === "refund") {
    return "Salida de caja";
  }
  if (event.collectionChannel === "delivery") {
    return `Domicilio · ${event.collectorName ?? "Recaudador"}`;
  }
  return "Cobro en tienda";
}

function authorizationStatus(status: "pending" | "executed" | "superseded") {
  if (status === "pending") {
    return "Pendiente de caja";
  }
  if (status === "executed") {
    return "Ejecutada";
  }
  return "Reemplazada";
}

function EncargoSettlementCard({
  canAuthorizeRefund,
  canExecuteRefund,
  encargo,
  pendingRefund,
}: {
  canAuthorizeRefund: boolean;
  canExecuteRefund: boolean;
  encargo: {
    cancellation: { status: "active" | "cancelled" };
    fulfillmentChannel: "pickup" | "delivery";
    id: string;
    payment: {
      collectedAmount: number;
      excessAmount: number;
      refundedAmount: number;
    };
    refundAuthorization: {
      amount: number;
      id: string;
    } | null;
    refundAuthorizations: {
      amount: number;
      authorizedAt: Date | string;
      executedAt: Date | string | null;
      id: string;
      reason: string;
      retainedAmount: number;
      status: "pending" | "executed" | "superseded";
    }[];
  };
  pendingRefund: boolean;
}) {
  const cancelled = encargo.cancellation.status === "cancelled";
  const refundableAmount = cancelled
    ? encargo.payment.collectedAmount - encargo.payment.refundedAmount
    : encargo.payment.excessAmount;
  const showAuthorize =
    canAuthorizeRefund && (pendingRefund || refundableAmount > 0);
  if (!(encargo.refundAuthorizations.length || showAuthorize)) {
    return null;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Autorizaciones y liquidación</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {encargo.refundAuthorizations.map((row) => (
          <div className={ENTRY_CLASS} key={row.id}>
            <div className="flex justify-between gap-3">
              <p className="font-medium tabular-nums">
                Devolver ${formatPrice(row.amount)} · Retener $
                {formatPrice(row.retainedAmount)}
              </p>
              <p>{authorizationStatus(row.status)}</p>
            </div>
            <p className="text-muted-foreground text-xs">{row.reason}</p>
            <p className="text-muted-foreground text-xs">
              Autorizó {formatEventTime(row.authorizedAt)}
              {row.executedAt
                ? ` · Ejecutó ${formatEventTime(row.executedAt)}`
                : ""}
            </p>
          </div>
        ))}
        {canExecuteRefund && pendingRefund && encargo.refundAuthorization ? (
          <>
            <Separator />
            <EncargoRefundExecuteForm
              amount={encargo.refundAuthorization.amount}
              authorizationId={encargo.refundAuthorization.id}
              collectionDefault={encargo.fulfillmentChannel}
              encargoId={encargo.id}
            />
          </>
        ) : null}
        {showAuthorize ? (
          <>
            <Separator />
            <EncargoAuthorizeRefundForm
              collectedAmount={encargo.payment.collectedAmount}
              encargoId={encargo.id}
              refundableAmount={refundableAmount}
              refundedAmount={encargo.payment.refundedAmount}
            />
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function EncargoCancelCard({
  collectedAmount,
  encargoId,
  prepared,
  outputs,
  show,
}: {
  collectedAmount: number;
  encargoId: string;
  outputs: {
    actualOutput: string;
    lotId: string | null;
    orderItemId: string;
    productName: string;
  }[];
  prepared: boolean;
  show: boolean;
}) {
  if (!show) {
    return null;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {prepared
            ? "Cancelar encargo preparado"
            : "Cancelar encargo sin preparar"}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {prepared ? (
          <EncargoCancelPreparedForm
            collectedAmount={collectedAmount}
            encargoId={encargoId}
            outputs={outputs}
          />
        ) : (
          <EncargoCancelForm
            collectedAmount={collectedAmount}
            encargoId={encargoId}
          />
        )}
      </CardContent>
    </Card>
  );
}

function dispositionLabel(
  destination: "another_sale" | "consumed_loss" | "own_consumption" | "waste"
) {
  if (destination === "another_sale") {
    return "Otra venta";
  }
  if (destination === "waste") {
    return "Desperdicio";
  }
  if (destination === "own_consumption") {
    return "Consumo propio";
  }
  return "Pérdida de insumos";
}

function cancelOutputs(encargo: EncargoDetailData) {
  return encargo.agreement.lines.map((line) => {
    const productionRow = encargo.productions.find(
      (row) => row.orderItemId === line.orderItemId
    );
    const reservation = encargo.reservations.find(
      (row) =>
        row.orderItemId === line.orderItemId &&
        row.itemId === productionRow?.outputItemId &&
        row.status === "active"
    );
    return {
      actualOutput: productionRow?.outputQuantity ?? "0.000000",
      lotId: reservation?.lotId ?? null,
      orderItemId: line.orderItemId,
      productName: line.productName,
    };
  });
}

function preparedOrderItemIds(encargo: EncargoDetailData) {
  return new Set([
    ...encargo.reservations
      .filter((row) => row.status === "consumed")
      .map((row) => row.orderItemId),
    ...encargo.productions
      .filter((row) => {
        if (row.status === "in_progress") {
          return true;
        }
        if (!row.outputQuantity) {
          return row.status === "completed";
        }
        return row.outputQuantity !== "0.000000";
      })
      .flatMap((row) => (row.orderItemId ? [row.orderItemId] : [])),
  ]);
}

function AgreementSummaryCard({ encargo }: { encargo: EncargoDetailData }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Resumen del acuerdo</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {encargo.deliveryAddress ? (
          <>
            <p>
              {encargo.deliveryAddress}
              {encargo.deliveryDetails ? ` · ${encargo.deliveryDetails}` : ""}
            </p>
            <Separator />
          </>
        ) : null}
        {encargo.agreement.lines.map((line) => (
          <div className="flex justify-between gap-3" key={line.orderItemId}>
            <div>
              <p className="font-medium">
                {line.quantity} × {line.productName}
              </p>
              {line.options.length ? (
                <p className="text-muted-foreground text-xs">
                  {line.options.map((option) => option.name).join(", ")}
                </p>
              ) : null}
            </div>
            <p className="whitespace-nowrap tabular-nums">
              ${formatPrice(line.unitPrice * line.quantity)}
            </p>
          </div>
        ))}
        <Separator />
        <PaymentSummary
          allocatedAmount={encargo.payment.allocatedAmount}
          balance={encargo.payment.balance}
          collectedAmount={encargo.payment.collectedAmount}
          excessAmount={encargo.payment.excessAmount}
          paidAmount={encargo.payment.paidAmount}
          refundedAmount={encargo.payment.refundedAmount}
          retainedAmount={encargo.payment.retainedAmount}
          totalAmount={encargo.payment.totalAmount}
        />
        {encargo.agreement.summary ? (
          <p className="text-muted-foreground text-xs">
            Revisión {encargo.agreement.revisionNumber}: total $
            {formatPrice(encargo.agreement.summary.payment.previousTotal)} → $
            {formatPrice(encargo.agreement.summary.payment.nextTotal)}.
          </p>
        ) : null}
        <p className="text-muted-foreground text-xs">
          {agreementCaption(encargo)}
        </p>
      </CardContent>
    </Card>
  );
}

function PaymentEventList({
  events,
}: {
  events: EncargoDetailData["payment"]["events"];
}) {
  if (!events.length) {
    return (
      <p className="text-muted-foreground">
        Aún no hay adelantos ni cobros de saldo.
      </p>
    );
  }
  return events.map((event) => (
    <div className={ENTRY_CLASS} key={event.id}>
      <div className="flex justify-between gap-3">
        <p className="font-medium tabular-nums">
          {event.kind === "refund" ? "Devolución" : "Cobro"} $
          {formatPrice(event.amount)}
        </p>
        <p>{methodLabel(event.paymentMethod)}</p>
      </div>
      <p className="text-muted-foreground text-xs">
        {eventChannelLabel(event)} · {formatEventTime(event.occurredAt)}
      </p>
      <p className="text-muted-foreground text-xs">
        Registrado {formatEventTime(event.recordedAt)} ·{" "}
        {event.source === "admin" ? "Admin" : "Caja"}
        {event.reference ? ` · Ref. ${event.reference}` : ""}
      </p>
    </div>
  ));
}

function PaymentHistoryCard({
  cancelled,
  canRecordPayment,
  encargo,
}: {
  cancelled: boolean;
  canRecordPayment: boolean;
  encargo: EncargoDetailData;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Historial de cobros y devoluciones</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <PaymentEventList events={encargo.payment.events} />
        {canRecordPayment &&
        !cancelled &&
        encargo.handover.status !== "completed" &&
        encargo.payment.balance > 0 ? (
          <>
            <Separator />
            <EncargoPaymentForm
              balance={encargo.payment.balance}
              collectionDefault={encargo.fulfillmentChannel}
              encargoId={encargo.id}
            />
          </>
        ) : null}
        {canRecordPayment && !cancelled && encargo.payment.balance === 0 ? (
          <p className="text-muted-foreground text-xs">
            El encargo está pagado. Los adelantos no se vuelven a cobrar.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function EncargoDetail({
  actions,
  basePath,
  canAuthorizeRefund = false,
  canCompleteHandover = false,
  canDispatch = false,
  canExecuteRefund = false,
  encargoId,
}: {
  actions?: ReactNode;
  basePath: EncargoBasePath;
  canAuthorizeRefund?: boolean;
  canCompleteHandover?: boolean;
  canDispatch?: boolean;
  canExecuteRefund?: boolean;
  encargoId: string;
}) {
  const trpc = useTRPC();
  const detailQuery = useQuery(
    trpc.encargos.detail.queryOptions({ id: encargoId })
  );
  const listTo = listPath(basePath);
  const canRecordPayment = basePath === "/caja";
  const canRevise = basePath === "/caja";

  const backAction = (
    <Button render={<Link to={listTo} />} variant="outline">
      <ArrowLeft aria-hidden="true" className="size-4" />
      Encargos
    </Button>
  );

  if (detailQuery.isLoading) {
    return (
      <Page>
        <PageHeader actions={backAction} title="Encargo" />
        <OrderFormSkeleton />
      </Page>
    );
  }

  const encargo = detailQuery.data;
  if (!encargo) {
    return (
      <Page>
        <PageHeader actions={backAction} title="Encargo" />
        <p className="text-muted-foreground p-8 text-center text-sm">
          Encargo no encontrado.
        </p>
      </Page>
    );
  }

  const cancelled = encargo.cancellation.status === "cancelled";
  const pendingRefund = encargo.refundAuthorization?.status === "pending";
  const unprepared =
    !encargo.reservations.some((row) => row.status === "consumed") &&
    encargo.productions.every(
      (row) => row.status !== "in_progress" && !row.outputQuantity
    );

  return (
    <Page>
      <PageHeader
        actions={backAction}
        description={`${encargo.customerPhone} · ${formatFulfillmentDate(encargo.fulfillmentDate)} · ${channelLabel(encargo.fulfillmentChannel)}`}
        title={encargo.customerName}
      />
      <div className="-mt-2 flex flex-wrap gap-1.5">
        <StateBadge label={CONFIRMATION_LABEL} tone="ok" />
        {cancelled ? (
          <StateBadge label={CANCELLED_LABEL} tone="stop" />
        ) : (
          <StateBadge
            label={preparationLabel(
              encargo.preparation.status,
              encargo.preparation.covered
            )}
            tone={preparationTone(
              encargo.preparation.status,
              encargo.preparation.covered
            )}
          />
        )}
        {cancelled ? null : (
          <StateBadge
            label={handoverLabel(encargo.handover.status)}
            tone={handoverTone(encargo.handover.status)}
          />
        )}
        <EncargoMoneyBadge
          payment={encargo.payment}
          pendingRefund={pendingRefund}
        />
      </div>
      {/* Agreement and money on the left, kitchen and handover on the right;
          stacked on narrow screens in the same order. */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <AgreementSummaryCard encargo={encargo} />
          <PaymentHistoryCard
            canRecordPayment={canRecordPayment}
            cancelled={cancelled}
            encargo={encargo}
          />
          <EncargoSettlementCard
            canAuthorizeRefund={canAuthorizeRefund}
            canExecuteRefund={canExecuteRefund}
            encargo={encargo}
            pendingRefund={pendingRefund}
          />
          <EncargoCancelCard
            collectedAmount={encargo.payment.collectedAmount}
            encargoId={encargo.id}
            outputs={cancelOutputs(encargo)}
            prepared={!unprepared}
            show={
              canAuthorizeRefund &&
              !cancelled &&
              encargo.handover.status !== "completed"
            }
          />
          {canRevise && !cancelled && encargo.handover.status === "pending" ? (
            <Card>
              <CardHeader>
                <CardTitle>Revisar cantidades</CardTitle>
              </CardHeader>
              <CardContent>
                <EncargoReviseForm
                  encargoId={encargo.id}
                  expectedRevisionId={encargo.agreement.revisionId}
                  key={encargo.agreement.revisionId}
                  lines={encargo.agreement.lines}
                  preparedOrderItemIds={preparedOrderItemIds(encargo)}
                />
              </CardContent>
            </Card>
          ) : null}
        </div>
        <div className="grid gap-4">
          {actions}
          <Card>
            <CardHeader>
              <CardTitle>Despacho y entrega al cliente</CardTitle>
            </CardHeader>
            <CardContent>
              <EncargoHandoverPanel
                canComplete={canCompleteHandover}
                canDispatch={canDispatch}
                encargo={encargo}
              />
            </CardContent>
          </Card>
          <EncargoRequirements encargo={encargo} />
          <EncargoLots encargo={encargo} />
          <EncargoProductions encargo={encargo} />
          {encargo.dispositions.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Disposición de productos preparados</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                {encargo.dispositions.map((row) => (
                  <div className={ENTRY_CLASS} key={row.id}>
                    <div className="flex justify-between gap-3">
                      <p className="font-medium">
                        {row.itemName} · {row.quantity}
                      </p>
                      <p>{dispositionLabel(row.destination)}</p>
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {row.lotLabel ?? "Sin lote"}
                      {row.expiryDate ? ` · vence ${row.expiryDate}` : ""}
                      {row.removalId
                        ? " · movimiento de inventario"
                        : " · sin salida extra"}
                    </p>
                  </div>
                ))}
                <p className="text-muted-foreground text-xs">
                  Los cobros y devoluciones están en el historial financiero.
                  Esta lista solo registra efectos físicos.
                </p>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </Page>
  );
}
