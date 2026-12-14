/**
 * PROTOTYPE — Direction C "Noche rosa": dark-first, hot pink as light.
 * In-context screen: the cocina board on a landscape tablet.
 */
import { Clock, Flame } from "lucide-react";
import { useState } from "react";

import { DirectionFrame, TokenSections } from "./shared";
import { DIRECTIONS } from "./tokens";
import type { StatusKey } from "./tokens";

const direction = DIRECTIONS.C;

interface Ticket {
  id: string;
  where: string;
  minutes: number;
  items: { qty: number; name: string; note?: string }[];
}

const COLUMNS: { status: StatusKey; title: string; tickets: Ticket[] }[] = [
  {
    status: "pending",
    title: "Pendientes",
    tickets: [
      {
        id: "#0144",
        where: "Mesa 6",
        minutes: 2,
        items: [
          { qty: 2, name: "Desayuno Alina", note: "Huevos sin cebolla" },
          { qty: 2, name: "Jugo de naranja" },
        ],
      },
      {
        id: "#0143",
        where: "Barra",
        minutes: 6,
        items: [{ qty: 3, name: "Pan de yuca" }],
      },
    ],
  },
  {
    status: "preparing",
    title: "Preparando",
    tickets: [
      {
        id: "#0141",
        where: "Mesa 3",
        minutes: 17,
        items: [
          { qty: 1, name: "Desayuno Alina" },
          { qty: 1, name: "Latte vainilla", note: "Leche deslactosada" },
        ],
      },
      {
        id: "#0140",
        where: "Mesa 5",
        minutes: 34,
        items: [{ qty: 2, name: "Calentado especial" }],
      },
    ],
  },
  {
    status: "ready",
    title: "Listos",
    tickets: [
      {
        id: "#0142",
        where: "Mesa 2",
        minutes: 1,
        items: [
          { qty: 2, name: "Cappuccino" },
          { qty: 1, name: "Cheesecake vasco" },
        ],
      },
    ],
  },
];

/** Urgency: the elapsed-time chip escalates pending → preparing(warn) → destructive */
const urgency = (minutes: number) => {
  if (minutes >= 30) {
    return "bg-destructive text-destructive-foreground";
  }
  if (minutes >= 15) {
    return "bg-[var(--status-pending-bg)] text-[var(--status-pending-fg)]";
  }
  return "bg-muted text-muted-foreground";
};

const ACTION_LABELS = {
  pending: ["Empezar", "Empezado ✓"],
  preparing: ["Marcar listo", "Listo ✓"],
} as const;

function TicketCard({ ticket, status }: { status: StatusKey; ticket: Ticket }) {
  const [done, setDone] = useState(false);
  return (
    <article
      className="ds-surface ds-enter border-l-4 p-4"
      style={{ borderLeftColor: `var(--status-${status}-fg)` }}
    >
      <header className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-2xl font-extrabold">{ticket.where}</p>
          <p className="ds-mono text-muted-foreground text-xs">{ticket.id}</p>
        </div>
        <span
          className={`ds-mono flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-bold ${urgency(ticket.minutes)}`}
        >
          {ticket.minutes >= 30 ? (
            <Flame className="size-4" />
          ) : (
            <Clock className="size-4" />
          )}
          {ticket.minutes} min
        </span>
      </header>
      <ul className="mb-4 space-y-2">
        {ticket.items.map((item) => (
          <li key={item.name}>
            <p className="text-lg font-semibold">
              <span className="text-[var(--brand)]">{item.qty}×</span>{" "}
              {item.name}
            </p>
            {item.note ? (
              <p className="text-accent-foreground bg-accent mt-1 inline-block rounded-md px-2 py-0.5 text-sm">
                {item.note}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      {status === "ready" ? (
        <p
          className="ds-status w-full justify-center py-3 text-base"
          data-status="ready"
        >
          Esperando mesera
        </p>
      ) : (
        <button
          className={`ds-control ds-press w-full font-bold ${done ? "bg-secondary text-secondary-foreground" : "bg-primary text-primary-foreground"}`}
          onClick={() => setDone((value) => !value)}
          type="button"
        >
          {
            ACTION_LABELS[status === "pending" ? "pending" : "preparing"][
              done ? 1 : 0
            ]
          }
        </button>
      )}
    </article>
  );
}

function KitchenBoard() {
  return (
    <div className="ds-surface overflow-hidden">
      <div className="flex items-center justify-between border-b px-5 py-3">
        <div className="flex items-baseline gap-3">
          <span className="text-3xl font-extrabold tracking-tight">
            alina<span className="text-[var(--brand)]">.</span>
          </span>
          <span className="text-muted-foreground font-semibold">Cocina</span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="size-2.5 rounded-full bg-[var(--status-ready-fg)]" />
          En vivo · 5 pedidos activos
        </div>
      </div>
      <div className="grid gap-4 p-4 md:grid-cols-3">
        {COLUMNS.map((column) => (
          <div className="space-y-3" key={column.status}>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">{column.title}</h3>
              <span className="ds-status" data-status={column.status}>
                {column.tickets.length}
              </span>
            </div>
            {column.tickets.map((ticket) => (
              <TicketCard
                key={ticket.id}
                status={column.status}
                ticket={ticket}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function VariantC() {
  return (
    <DirectionFrame direction={direction}>
      <div className="mx-auto max-w-7xl px-6 pt-10 pb-32">
        <header className="mb-10 grid items-end gap-8 md:grid-cols-[1fr_1fr]">
          <div>
            <p className="text-sm font-bold text-[var(--brand)]">Dirección C</p>
            <h1 className="text-[clamp(3.5rem,9vw,7rem)] leading-[0.9] font-extrabold tracking-tight">
              {direction.name}
            </h1>
            <p className="text-muted-foreground mt-3 text-xl">
              {direction.tagline}
            </p>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {direction.rationale.map((line) => (
              <li className="bg-card rounded-2xl border p-3 text-sm" key={line}>
                {line}
              </li>
            ))}
          </ul>
        </header>

        <section className="mb-16">
          <p className="text-muted-foreground mb-3 text-sm font-semibold">
            En contexto · Cocina (tablet horizontal)
          </p>
          <KitchenBoard />
        </section>

        <TokenSections direction={direction} />
      </div>
    </DirectionFrame>
  );
}
