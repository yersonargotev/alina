/**
 * PROTOTYPE — Direction B "Editorial": black & white print, pink as a single
 * highlighter accent. In-context screen: caja / admin ledger on desktop.
 */
import { ArrowUpRight, Search } from "lucide-react";
import { useState } from "react";

import { DirectionFrame, Status, TokenSections, Wordmark } from "./shared";
import { DIRECTIONS } from "./tokens";
import type { StatusKey } from "./tokens";

const direction = DIRECTIONS.B;

const NAV = [
  "Caja",
  "Encargos",
  "Historial",
  "Porciones",
  "Inventario",
  "Cierre",
];

const ORDERS: {
  id: string;
  where: string;
  who: string;
  items: string;
  status: StatusKey;
  total: number;
  time: string;
}[] = [
  {
    id: "#0142",
    where: "Mesa 2",
    who: "Ana",
    items: "2× Cappuccino, 1× Cheesecake vasco",
    status: "ready",
    total: 29_000,
    time: "10:42",
  },
  {
    id: "#0141",
    where: "Mesa 3",
    who: "Luisa",
    items: "1× Desayuno Alina, 1× Jugo naranja",
    status: "preparing",
    total: 32_500,
    time: "10:38",
  },
  {
    id: "#0140",
    where: "Barra",
    who: "Ana",
    items: "3× Pan de yuca, 2× Americano",
    status: "pending",
    total: 22_500,
    time: "10:35",
  },
  {
    id: "#0139",
    where: "Encargo",
    who: "Caja",
    items: "Torta de zanahoria 20 porc.",
    status: "delivered",
    total: 185_000,
    time: "10:10",
  },
  {
    id: "#0138",
    where: "Mesa 5",
    who: "Luisa",
    items: "2× Latte vainilla, 2× Almojábana",
    status: "delivered",
    total: 27_000,
    time: "09:58",
  },
];

const FILTERS = ["Todas", "Por cobrar", "En cocina", "Pagadas"];

const money = (value: number) => value.toLocaleString("es-CO");

function Ledger() {
  const [filter, setFilter] = useState("Todas");
  const [selected, setSelected] = useState("#0142");
  return (
    <div className="grid min-h-[620px] border border-[var(--foreground)] md:grid-cols-[200px_1fr]">
      <aside className="flex flex-col justify-between border-r border-[var(--foreground)] p-5">
        <div>
          <Wordmark className="mb-8 text-4xl" />
          <nav className="space-y-0.5">
            {NAV.map((item, index) => (
              <a
                className={`flex items-center justify-between py-1.5 text-[11px] font-semibold tracking-[0.18em] uppercase ${index === 0 ? "bg-accent px-2" : "ds-hover px-2"}`}
                href="#caja"
                key={item}
              >
                {item}
                {index === 0 ? <span className="ds-mono">→</span> : null}
              </a>
            ))}
          </nav>
        </div>
        <p className="text-muted-foreground text-[11px]">
          Turno abierto 07:00 · Sofía
        </p>
      </aside>
      <main className="flex flex-col">
        <div className="grid border-b border-[var(--foreground)] md:grid-cols-3">
          {[
            ["Ventas del turno", "1.284.500"],
            ["Por cobrar", "83.500"],
            ["Encargos hoy", "6"],
          ].map(([label, value]) => (
            <div
              className="border-[var(--foreground)] p-5 not-last:border-r"
              key={label}
            >
              <p className="text-[11px] font-semibold tracking-[0.18em] uppercase">
                {label}
              </p>
              <p className="ds-display text-5xl">{value}</p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-5">
          <h1 className="ds-display text-6xl leading-none">Caja</h1>
          <label className="ds-control flex w-72 items-center gap-2 border-b border-[var(--foreground)] px-1">
            <Search className="size-4" />
            <input
              className="w-full bg-transparent outline-none"
              placeholder="Buscar pedido, mesa, cliente"
            />
          </label>
        </div>
        <div className="flex gap-5 border-b px-5 pt-4">
          {FILTERS.map((item) => (
            <button
              className={`-mb-px border-b-2 pb-2 text-sm font-semibold ${filter === item ? "border-[var(--brand)]" : "text-muted-foreground border-transparent"}`}
              key={item}
              onClick={() => setFilter(item)}
              type="button"
            >
              {item}
            </button>
          ))}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-muted-foreground text-left text-[11px] tracking-[0.18em] uppercase">
              <th className="px-5 py-2 font-semibold">Pedido</th>
              <th className="py-2 font-semibold">Dónde</th>
              <th className="hidden py-2 font-semibold lg:table-cell">
                Detalle
              </th>
              <th className="py-2 font-semibold">Estado</th>
              <th className="px-5 py-2 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody>
            {ORDERS.map((order) => (
              <tr
                className={`cursor-pointer border-t ${selected === order.id ? "bg-accent" : "ds-hover"}`}
                key={order.id}
                onClick={() => setSelected(order.id)}
              >
                <td className="ds-mono px-5 py-3">
                  {order.id}{" "}
                  <span className="text-muted-foreground">{order.time}</span>
                </td>
                <td className="py-3">
                  {order.where}{" "}
                  <span className="text-muted-foreground">· {order.who}</span>
                </td>
                <td className="text-muted-foreground hidden py-3 lg:table-cell">
                  {order.items}
                </td>
                <td className="py-3">
                  <Status direction={direction} status={order.status} />
                </td>
                <td className="ds-mono px-5 py-3 text-right font-semibold">
                  {money(order.total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-auto flex items-center justify-between border-t border-[var(--foreground)] p-5">
          <p className="text-sm">
            Seleccionado{" "}
            <span className="ds-mono font-semibold">{selected}</span>
          </p>
          <div className="flex gap-2">
            <button
              className="ds-control ds-press ds-hover border border-[var(--foreground)] px-4"
              type="button"
            >
              Imprimir
            </button>
            <button
              className="ds-control ds-press bg-primary text-primary-foreground flex items-center gap-2 px-5 font-semibold"
              type="button"
            >
              Cobrar <ArrowUpRight className="size-4" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

export function VariantB() {
  return (
    <DirectionFrame direction={direction}>
      <div className="mx-auto max-w-7xl px-6 pt-10 pb-32">
        <header className="mb-10 grid gap-6 border-b border-[var(--foreground)] pb-8 md:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.25em] uppercase">
              Dirección B — Sistema de diseño Alina
            </p>
            <h1 className="ds-display text-[clamp(4rem,10vw,8rem)] leading-[0.9]">
              {direction.name}
              <span className="text-[var(--brand)]">.</span>
            </h1>
            <p className="mt-3 max-w-xl text-lg">
              <mark className="bg-accent px-1">{direction.tagline}</mark>
            </p>
          </div>
          <ol className="space-y-3 self-end text-sm">
            {direction.rationale.map((line, index) => (
              <li
                className="grid grid-cols-[2rem_1fr] border-t pt-3"
                key={line}
              >
                <span className="ds-mono text-muted-foreground">
                  {String(index + 1).padStart(2, "0")}
                </span>
                {line}
              </li>
            ))}
          </ol>
        </header>

        <section className="mb-16" id="caja">
          <p className="mb-3 text-[11px] font-semibold tracking-[0.25em] uppercase">
            En contexto · Caja (escritorio)
          </p>
          <Ledger />
        </section>

        <TokenSections direction={direction} />
      </div>
    </DirectionFrame>
  );
}
