import { Button } from "@alina/ui/components/button";
import {
  DataList,
  DataListToolbar,
  ToneBadge,
} from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import { Page, PageHeader } from "@alina/ui/components/page";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { cn } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { CalendarClock, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { useTRPC } from "@/utils/trpc";

import { channelLabel, money, moneyState, StateBadge } from "./encargo-copy";
import {
  countEncargoStages,
  ENCARGO_STAGES,
  encargoStageBadge,
  filterEncargos,
  formatFulfillmentDate,
} from "./encargo-list.helpers";
import type { EncargoFilter, EncargoListRow } from "./encargo-list.helpers";

type EncargoBasePath = "/caja" | "/mesera" | "/cocina";

function detailPath(basePath: EncargoBasePath) {
  if (basePath === "/mesera") {
    return "/mesera/encargo/$encargoId" as const;
  }
  if (basePath === "/caja") {
    return "/caja/encargo/$encargoId" as const;
  }
  return "/cocina/encargo/$encargoId" as const;
}

function rowMoneyState(row: EncargoListRow) {
  return moneyState({
    payment: row.payment,
    pendingRefund: row.refundAuthorization?.status === "pending",
  });
}

function StageBadge({ row }: { row: EncargoListRow }) {
  const badge = encargoStageBadge(row);
  return <ToneBadge tone={badge.tone}>{badge.label}</ToneBadge>;
}

function MoneyBadge({ row }: { row: EncargoListRow }) {
  const state = rowMoneyState(row);
  return <StateBadge label={state.label} tone={state.tone} />;
}

function Balance({ row }: { row: EncargoListRow }) {
  return (
    <span
      className={cn(
        "font-medium whitespace-nowrap tabular-nums",
        row.payment.balance === 0 && "text-muted-foreground"
      )}
    >
      {money(row.payment.balance)}
    </span>
  );
}

const columnsFor = (
  basePath: EncargoBasePath
): DataListColumn<EncargoListRow>[] => [
  {
    key: "date",
    header: "Fecha",
    cell: (row) => (
      <span className="font-medium whitespace-nowrap tabular-nums">
        {formatFulfillmentDate(row.fulfillmentDate)}
      </span>
    ),
  },
  {
    key: "customer",
    header: "Cliente",
    cell: (row) => (
      <div className="flex min-w-0 flex-col">
        <Link
          className="hover:text-brand focus-visible:ring-ring rounded-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
          // The row navigates too; let the link do it alone
          onClick={(event) => event.stopPropagation()}
          params={{ encargoId: row.id }}
          to={detailPath(basePath)}
        >
          {row.customerName}
        </Link>
        <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
          {row.customerPhone}
        </span>
      </div>
    ),
  },
  {
    key: "channel",
    header: "Entrega",
    hideBelow: "lg",
    cell: (row) => (
      <span className="text-muted-foreground whitespace-nowrap">
        {channelLabel(row.fulfillmentChannel)}
      </span>
    ),
  },
  {
    key: "stage",
    header: "Estado",
    cell: (row) => <StageBadge row={row} />,
  },
  {
    key: "payment",
    header: "Pago",
    hideBelow: "xl",
    cell: (row) => <MoneyBadge row={row} />,
  },
  {
    key: "total",
    header: "Total",
    align: "right",
    hideBelow: "lg",
    cell: (row) => (
      <span className="text-muted-foreground whitespace-nowrap tabular-nums">
        {money(row.payment.totalAmount)}
      </span>
    ),
  },
  {
    key: "balance",
    header: "Saldo",
    align: "right",
    cell: (row) => <Balance row={row} />,
  },
];

export function EncargoList({ basePath }: { basePath: EncargoBasePath }) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const listQuery = useQuery(trpc.encargos.list.queryOptions());
  const [stage, setStage] = useState<EncargoFilter>("all");
  const [query, setQuery] = useState("");
  const newTo =
    basePath === "/mesera" ? "/mesera/nuevo-encargo" : "/caja/nuevo-encargo";

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const filtered = useMemo(
    () => filterEncargos(rows, { query, stage }),
    [rows, query, stage]
  );
  // Counts follow the search, so each pill says what clicking it would show
  const searched = useMemo(
    () => filterEncargos(rows, { query, stage: "all" }),
    [rows, query]
  );
  const counts = useMemo(() => countEncargoStages(searched), [searched]);
  const columns = useMemo(() => columnsFor(basePath), [basePath]);
  const hasFilters = query.trim().length > 0 || stage !== "all";

  const header = (
    <PageHeader
      actions={
        basePath === "/cocina" ? null : (
          <Button render={<Link to={newTo} />}>
            <Plus aria-hidden="true" className="size-4" />
            Nuevo encargo
          </Button>
        )
      }
      description="Pedidos por adelantado: fecha, cliente, estado y saldo."
      title="Encargos"
    />
  );

  if (listQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={4} />
      </Page>
    );
  }

  if (listQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar los encargos.
        </p>
      </Page>
    );
  }

  return (
    <Page>
      {header}
      <DataList
        aria-label="Encargos"
        card={(row) => {
          const payment = rowMoneyState(row);
          return {
            amount: money(row.payment.balance),
            badge: <StageBadge row={row} />,
            meta: `${channelLabel(row.fulfillmentChannel)} · ${payment.label}`,
            subtitle: `${formatFulfillmentDate(row.fulfillmentDate)} · ${row.customerPhone}`,
            title: row.customerName,
          };
        }}
        columns={columns}
        empty={
          <div className="text-center">
            <CalendarClock
              aria-hidden="true"
              className="text-muted-foreground mx-auto mb-3 size-10"
            />
            <p className="text-sm font-medium">
              {hasFilters
                ? "No hay encargos que coincidan con los filtros"
                : "No hay encargos confirmados"}
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              {hasFilters
                ? "Prueba con otro estado, nombre o teléfono."
                : "Los encargos confirmados aparecerán aquí."}
            </p>
          </div>
        }
        rowAction={{
          cardLabel: "Ver encargo",
          label: "Ver",
          onSelect: (row) => {
            void navigate({
              to: detailPath(basePath),
              params: { encargoId: row.id },
            });
          },
        }}
        rowKey={(row) => row.id}
        rows={filtered}
        toolbar={
          <DataListToolbar
            filter={stage}
            filters={[
              { value: "all", label: "Todos", count: searched.length },
              ...ENCARGO_STAGES
                // An empty stage is a dead click; keep it only while selected
                .filter(
                  (entry) => counts[entry.stage] > 0 || entry.stage === stage
                )
                .map((entry) => ({
                  value: entry.stage,
                  label: entry.label,
                  count: counts[entry.stage],
                  tone: entry.tone,
                })),
            ]}
            onFilterChange={(value) => setStage(value as EncargoFilter)}
            onSearchChange={setQuery}
            search={query}
            searchLabel="Buscar por cliente o teléfono"
            searchPlaceholder="Cliente o teléfono…"
          />
        }
        total={rows.length}
      />
    </Page>
  );
}
