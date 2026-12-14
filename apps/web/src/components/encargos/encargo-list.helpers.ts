import type { AppRouter } from "@alina/api/routers/index";
import type { Tone } from "@alina/ui/lib/tone";
import type { inferRouterOutputs } from "@trpc/server";

import {
  CANCELLED_LABEL,
  COMPLETED_HANDOVER_LABEL,
  DISPATCHED_LABEL,
  preparationLabel,
} from "./encargo-copy";

export type EncargoListRow =
  inferRouterOutputs<AppRouter>["encargos"]["list"][number];

/** Where an encargo is in its life, collapsing preparation and handover */
export type EncargoStage =
  | "pending"
  | "scheduled"
  | "in_progress"
  | "ready"
  | "dispatched"
  | "completed"
  | "cancelled";

export type EncargoFilter = "all" | EncargoStage;

type StageInput = Pick<
  EncargoListRow,
  "cancellation" | "handover" | "preparation"
>;

export const ENCARGO_STAGES: {
  label: string;
  stage: EncargoStage;
  tone: Tone;
}[] = [
  { stage: "pending", label: "Pendientes", tone: "warning" },
  { stage: "scheduled", label: "Programados", tone: "info" },
  { stage: "in_progress", label: "En preparación", tone: "info" },
  { stage: "ready", label: "Listos", tone: "success" },
  { stage: "dispatched", label: "Despachados", tone: "warning" },
  { stage: "completed", label: "Entregados", tone: "brand" },
  { stage: "cancelled", label: "Cancelados", tone: "destructive" },
];

export function encargoStage(row: StageInput): EncargoStage {
  if (row.cancellation.status === "cancelled") {
    return "cancelled";
  }
  if (row.handover.status === "completed") {
    return "completed";
  }
  if (row.handover.status === "dispatched") {
    return "dispatched";
  }
  return row.preparation.status;
}

/** The single badge a list row shows for its stage */
export function encargoStageBadge(row: StageInput): {
  label: string;
  tone: Tone;
} {
  const stage = encargoStage(row);
  if (stage === "cancelled") {
    return { label: CANCELLED_LABEL, tone: "destructive" };
  }
  if (stage === "completed") {
    return { label: COMPLETED_HANDOVER_LABEL, tone: "brand" };
  }
  if (stage === "dispatched") {
    return { label: DISPATCHED_LABEL, tone: "warning" };
  }
  const label = preparationLabel(stage, row.preparation.covered);
  if (stage === "scheduled" && !row.preparation.covered) {
    return { label, tone: "warning" };
  }
  const tone =
    ENCARGO_STAGES.find((entry) => entry.stage === stage)?.tone ?? "muted";
  return { label, tone };
}

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

export function filterEncargos<
  T extends StageInput & {
    customerName: string;
    customerPhone: string;
  },
>(rows: T[], { query, stage }: { query: string; stage: EncargoFilter }) {
  const needle = normalize(query);
  return rows.filter((row) => {
    if (stage !== "all" && encargoStage(row) !== stage) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return (
      normalize(row.customerName).includes(needle) ||
      row.customerPhone.includes(needle)
    );
  });
}

export function countEncargoStages(rows: StageInput[]) {
  const counts: Record<EncargoStage, number> = {
    pending: 0,
    scheduled: 0,
    in_progress: 0,
    ready: 0,
    dispatched: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const row of rows) {
    counts[encargoStage(row)] += 1;
  }
  return counts;
}

/** "2026-12-21" as "lun 21 dic"; the date is a calendar day, not an instant */
export function formatFulfillmentDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!(year && month && day)) {
    return value;
  }
  return new Date(year, month - 1, day)
    .toLocaleDateString("es", {
      weekday: "short",
      day: "numeric",
      month: "short",
    })
    .replaceAll(".", "")
    .replaceAll(",", "");
}
