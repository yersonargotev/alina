import { useRealtimeTopic } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import { DataList, ToneBadge } from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import { Input } from "@alina/ui/components/input";
import { Page, PageHeader } from "@alina/ui/components/page";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import type { Tone } from "@alina/ui/lib/tone";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { History } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { TodaySalesChip } from "@/components/today-sales-chip";
import { useTRPC } from "@/utils/trpc";

import {
  differenceText,
  formatShiftDateTime,
  parseCashToCents,
} from "./cierre.helpers";
import type { DifferenceKind } from "./cierre.helpers";

export const Route = createFileRoute("/caja/cierre")({
  component: CajaCierre,
});

interface ShiftSummary {
  cardSales: number;
  cashSales: number;
  expectedCash: number;
  orderCount: number;
  transferSales: number;
}

interface ShiftUser {
  name: string;
}

interface CurrentShift {
  id: string;
  notes: string | null;
  openedAt: Date | string;
  openedBy?: ShiftUser | null;
  openedById: string;
  openingCash: number;
}

interface HistoryEntry {
  difference: number;
  kind: DifferenceKind;
  shift: CurrentShift & {
    closedAt: Date | string | null;
    closedBy?: ShiftUser | null;
    closingCash: number | null;
    expectedCash: number | null;
    cashSales: number;
    orderCount: number;
  };
}

const DIFFERENCE_TONES: Record<DifferenceKind, Tone> = {
  exact: "success",
  shortage: "destructive",
  surplus: "info",
};

/** A section of the page: a white surface with a heading */
const SURFACE =
  "bg-card ring-border rounded-surface flex flex-col gap-4 p-4 shadow-sm ring-1 md:p-6";

const signedDifference = (difference: number, kind: DifferenceKind) =>
  difference === 0
    ? differenceText(kind)
    : `${difference > 0 ? "+" : "−"}$${formatPrice(Math.abs(difference))}`;

const money = (cents: number | null) => `$${formatPrice(cents ?? 0)}`;

const HISTORY_COLUMNS: DataListColumn<HistoryEntry>[] = [
  {
    key: "opened",
    header: "Apertura",
    cell: ({ shift }) => (
      <span className="whitespace-nowrap">
        {formatShiftDateTime(shift.openedAt)}
        <span className="text-muted-foreground block text-xs">
          {shift.openedBy?.name ?? "—"}
        </span>
      </span>
    ),
  },
  {
    key: "closed",
    header: "Cierre",
    cell: ({ shift }) => (
      <span className="whitespace-nowrap">
        {shift.closedAt ? formatShiftDateTime(shift.closedAt) : "—"}
        <span className="text-muted-foreground block text-xs">
          {shift.closedBy?.name ?? "—"}
        </span>
      </span>
    ),
  },
  {
    key: "orders",
    header: "Órdenes",
    align: "right",
    hideBelow: "lg",
    cell: ({ shift }) => shift.orderCount,
  },
  {
    key: "expected",
    header: "Esperado",
    align: "right",
    hideBelow: "lg",
    cell: ({ shift }) => (
      <span className="whitespace-nowrap">{money(shift.expectedCash)}</span>
    ),
  },
  {
    key: "counted",
    header: "Contado",
    align: "right",
    cell: ({ shift }) => (
      <span className="font-medium whitespace-nowrap">
        {money(shift.closingCash)}
      </span>
    ),
  },
  {
    key: "difference",
    header: "Diferencia",
    align: "right",
    cell: ({ difference, kind }) => (
      <ToneBadge tone={DIFFERENCE_TONES[kind]}>
        {signedDifference(difference, kind)}
      </ToneBadge>
    ),
  },
];

function getPreviewKind(diff: number | null): DifferenceKind | null {
  if (diff === null) {
    return null;
  }
  if (diff === 0) {
    return "exact";
  }
  return diff > 0 ? "surplus" : "shortage";
}

function CajaCierre() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const currentQuery = useQuery(trpc.cashShifts.getCurrent.queryOptions());
  const historyQuery = useQuery(
    trpc.cashShifts.getHistory.queryOptions({ limit: 20 })
  );

  const currentKey = trpc.cashShifts.getCurrent.queryKey();
  const historyKey = trpc.cashShifts.getHistory.queryKey({ limit: 20 });

  useRealtimeTopic("order", () => {
    void queryClient.invalidateQueries({ queryKey: currentKey });
  });
  useRealtimeTopic("cash_shift", () => {
    void queryClient.invalidateQueries({ queryKey: currentKey });
    void queryClient.invalidateQueries({ queryKey: historyKey });
  });

  const header = (
    <PageHeader
      actions={<TodaySalesChip />}
      description="Turno actual, conteo de efectivo e historial de arqueos."
      title="Cierre de caja"
    />
  );

  if (currentQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={3} />
      </Page>
    );
  }

  if (currentQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar el turno. Intente de nuevo.
        </p>
      </Page>
    );
  }

  const current = currentQuery.data as {
    shift: CurrentShift;
    summary: ShiftSummary;
  } | null;
  const history = (historyQuery.data ?? []) as HistoryEntry[];

  return (
    <Page>
      {header}

      {current ? (
        <OpenShiftPanel
          onClosed={() => {
            void queryClient.invalidateQueries({ queryKey: currentKey });
            void queryClient.invalidateQueries({ queryKey: historyKey });
          }}
          shift={current.shift}
          summary={current.summary}
        />
      ) : (
        <OpenShiftForm
          onOpened={() => {
            void queryClient.invalidateQueries({ queryKey: currentKey });
          }}
        />
      )}

      <HistoryPanel entries={history} isLoading={historyQuery.isLoading} />
    </Page>
  );
}

function OpenShiftForm({ onOpened }: { onOpened: () => void }) {
  const trpc = useTRPC();
  const openingCashRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLInputElement>(null);

  const openShift = useMutation(
    trpc.cashShifts.open.mutationOptions({
      onSuccess: () => {
        toast.success("Turno abierto");
        onOpened();
      },
      onError: (err) => {
        toast.error(`No se pudo abrir el turno: ${err.message}`);
      },
    })
  );

  const handleOpen = () => {
    const cents = parseCashToCents(openingCashRef.current?.value ?? "");
    if (cents === null) {
      toast.error("Ingrese un fondo inicial válido");
      return;
    }
    const notes = notesRef.current?.value.trim() ?? "";
    openShift.mutate({
      openingCash: cents,
      ...(notes ? { notes } : {}),
    });
  };

  return (
    <section aria-labelledby="cierre-open-title" className={SURFACE}>
      <div>
        <h2 className="text-lg font-semibold" id="cierre-open-title">
          Abrir turno
        </h2>
        <p className="text-muted-foreground text-sm">
          No hay un turno abierto. Cuenta el efectivo inicial para empezar.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <label className="text-sm font-medium" htmlFor="cierre-opening-cash">
            Fondo inicial (efectivo en caja)
          </label>
          <Input
            id="cierre-opening-cash"
            inputMode="decimal"
            placeholder="0.00"
            ref={openingCashRef}
            type="text"
          />
        </div>
        <div className="grid gap-2">
          <label className="text-sm font-medium" htmlFor="cierre-open-notes">
            Notas (opcional)
          </label>
          <Input
            id="cierre-open-notes"
            placeholder="Ej. turno matutino"
            ref={notesRef}
            type="text"
          />
        </div>
      </div>
      <div>
        <Button disabled={openShift.isPending} onClick={handleOpen} size="lg">
          {openShift.isPending ? "Abriendo..." : "Abrir turno"}
        </Button>
      </div>
    </section>
  );
}

function OpenShiftPanel({
  onClosed,
  shift,
  summary,
}: {
  onClosed: () => void;
  shift: CurrentShift;
  summary: ShiftSummary;
}) {
  const trpc = useTRPC();
  const countedRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLInputElement>(null);
  // Live difference preview mirrors the counted input. Uncontrolled input
  // keeps the value readable at submit time; the mirror only drives the badge.
  const [previewCents, setPreviewCents] = useState<number | null>(null);

  const closeShift = useMutation(
    // oxlint-disable-next-line react/refs -- refs are only read inside the onSuccess callback, never during render
    trpc.cashShifts.close.mutationOptions({
      onSuccess: (result) => {
        const typed = result as { difference: number; kind: DifferenceKind };
        const abs = formatPrice(Math.abs(typed.difference));
        if (typed.kind === "exact") {
          toast.success("Turno cerrado sin diferencias");
        } else if (typed.kind === "surplus") {
          toast.success(`Turno cerrado con sobrante de $${abs}`);
        } else {
          toast.warning(`Turno cerrado con faltante de $${abs}`);
        }
        if (countedRef.current) {
          countedRef.current.value = "";
        }
        if (notesRef.current) {
          notesRef.current.value = "";
        }
        setPreviewCents(null);
        onClosed();
      },
      onError: (err) => {
        toast.error(`No se pudo cerrar el turno: ${err.message}`);
      },
    })
  );

  const handleClose = () => {
    const cents = parseCashToCents(countedRef.current?.value ?? "");
    if (cents === null) {
      toast.error("Ingrese un conteo válido");
      return;
    }
    const notes = notesRef.current?.value.trim() ?? "";
    closeShift.mutate({
      closingCash: cents,
      ...(notes ? { notes } : {}),
    });
  };

  const previewDiff =
    previewCents === null ? null : previewCents - summary.expectedCash;
  const previewKind = getPreviewKind(previewDiff);

  const stats = [
    { label: "Fondo inicial", value: shift.openingCash },
    { label: "Ventas en efectivo", value: summary.cashSales },
    { label: "Ventas con tarjeta", value: summary.cardSales },
    { label: "Ventas por transferencia", value: summary.transferSales },
  ];

  return (
    <>
      <section aria-labelledby="cierre-current-title" className={SURFACE}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold" id="cierre-current-title">
              Turno abierto · {formatShiftDateTime(shift.openedAt)}
            </h2>
            <p className="text-muted-foreground text-sm">
              Abierto por {shift.openedBy?.name ?? "—"}
              {shift.notes ? ` · ${shift.notes}` : ""} · {summary.orderCount}{" "}
              órdenes cobradas
            </p>
          </div>
          <ToneBadge tone="success">Abierto</ToneBadge>
        </div>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.map((stat) => (
            <div
              className="bg-muted rounded-surface flex flex-col gap-1 p-4"
              key={stat.label}
            >
              <dt className="text-muted-foreground text-sm">{stat.label}</dt>
              <dd className="font-display text-xl font-semibold whitespace-nowrap tabular-nums md:text-2xl">
                ${formatPrice(stat.value)}
              </dd>
            </div>
          ))}
        </dl>
        <div className="bg-success-soft border-success-line text-success rounded-surface flex flex-col gap-1 border p-4 md:p-5">
          <span className="text-sm">Efectivo esperado en caja</span>
          <p className="font-display text-3xl font-semibold whitespace-nowrap tabular-nums md:text-4xl">
            ${formatPrice(summary.expectedCash)}
          </p>
        </div>
      </section>

      <section aria-labelledby="cierre-close-title" className={SURFACE}>
        <h2 className="text-lg font-semibold" id="cierre-close-title">
          Cerrar turno
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <label className="text-sm font-medium" htmlFor="cierre-counted">
              Conteo de efectivo
            </label>
            <Input
              id="cierre-counted"
              inputMode="decimal"
              onChange={(e) =>
                setPreviewCents(parseCashToCents(e.target.value))
              }
              placeholder="0.00"
              ref={countedRef}
              type="text"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-sm font-medium" htmlFor="cierre-close-notes">
              Notas de cierre (opcional)
            </label>
            <Input
              id="cierre-close-notes"
              placeholder="Ej. faltante por..."
              ref={notesRef}
              type="text"
            />
          </div>
        </div>
        {previewKind ? (
          <div>
            <ToneBadge
              className="h-8 px-3 text-sm"
              tone={DIFFERENCE_TONES[previewKind]}
            >
              {differenceText(previewKind)}
              {previewDiff !== 0 && previewDiff !== null
                ? ` de $${formatPrice(Math.abs(previewDiff))}`
                : ""}
            </ToneBadge>
          </div>
        ) : null}
        <div>
          <Button
            disabled={closeShift.isPending}
            onClick={handleClose}
            size="lg"
            variant={previewKind === "shortage" ? "destructive" : "default"}
          >
            {closeShift.isPending ? "Cerrando..." : "Cerrar turno"}
          </Button>
        </div>
      </section>
    </>
  );
}

function HistoryPanel({
  entries,
  isLoading,
}: {
  entries: HistoryEntry[];
  isLoading: boolean;
}) {
  return (
    <section
      aria-labelledby="cierre-history-title"
      className="flex flex-col gap-3"
    >
      <h2 className="text-lg font-semibold" id="cierre-history-title">
        Historial de cierres
      </h2>
      {isLoading ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          Cargando historial...
        </p>
      ) : (
        <DataList
          aria-label="Historial de cierres"
          card={({ difference, kind, shift }) => ({
            amount: `Contado ${money(shift.closingCash)}`,
            badge: (
              <ToneBadge tone={DIFFERENCE_TONES[kind]}>
                {signedDifference(difference, kind)}
              </ToneBadge>
            ),
            meta: `${shift.orderCount} órdenes · Esperado ${money(shift.expectedCash)}`,
            subtitle: `Abrió ${shift.openedBy?.name ?? "—"} · ${formatShiftDateTime(shift.openedAt)}`,
            title: shift.closedAt
              ? `Cierre ${formatShiftDateTime(shift.closedAt)}`
              : "Sin cerrar",
          })}
          columns={HISTORY_COLUMNS}
          empty={
            <div className="text-center">
              <History
                aria-hidden="true"
                className="text-muted-foreground mx-auto mb-3 size-10"
              />
              <p className="text-muted-foreground text-sm">
                Aún no hay turnos cerrados.
              </p>
            </div>
          }
          rowKey={({ shift }) => shift.id}
          rows={entries}
        />
      )}
      <p className="text-muted-foreground text-xs">
        El esperado se calcula como fondo inicial + ventas en efectivo del
        turno.
      </p>
    </section>
  );
}
