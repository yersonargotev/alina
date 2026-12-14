/**
 * PROTOTYPE — Direction A "Delantal": apron pink as surface, cocoa ink as
 * action. In-context screen: the mesera flow on a phone (tables + new order).
 */
import {
  Coffee,
  Croissant,
  Cake,
  Egg,
  Grid3X3,
  CalendarClock,
  Package,
  Plus,
  Minus,
} from "lucide-react";
import { useState } from "react";

import { DirectionFrame, Status, TokenSections, Wordmark } from "./shared";
import { DIRECTIONS } from "./tokens";

const direction = DIRECTIONS.A;

const TABLES = [
  { n: 1, label: "Ventana", seats: 2, orders: 0 },
  { n: 2, label: "Mesa 2", seats: 4, orders: 2 },
  { n: 3, label: "Terraza", seats: 4, orders: 1 },
  { n: 4, label: "Mesa 4", seats: 6, orders: 0 },
  { n: 5, label: "Barra", seats: 3, orders: 1 },
  { n: 6, label: "Mesa 6", seats: 4, orders: 0 },
];

const LINES = [
  { name: "Cafetería", icon: Coffee },
  { name: "Panadería", icon: Croissant },
  { name: "Pastelería", icon: Cake },
  { name: "Restaurante", icon: Egg },
];

const PRODUCTS = [
  { name: "Cappuccino", price: 8500 },
  { name: "Latte vainilla", price: 9500 },
  { name: "Americano", price: 6000 },
  { name: "Pan de yuca", price: 3500 },
];

const money = (value: number) => `$ ${value.toLocaleString("es-CO")}`;

function PhoneFrame({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="border-foreground/90 bg-background relative h-[640px] w-[340px] overflow-hidden rounded-[44px] border-[10px] shadow-[0_30px_60px_-20px_rgba(42,31,35,0.45)]">
        {children}
      </div>
      <p className="text-muted-foreground text-xs">{title}</p>
    </div>
  );
}

function TablesScreen() {
  const [selected, setSelected] = useState(3);
  return (
    <div className="flex h-full flex-col">
      <header className="bg-secondary flex items-center justify-between px-5 pt-8 pb-4">
        <Wordmark className="text-3xl" />
        <span className="bg-card grid size-9 place-items-center rounded-full text-sm font-semibold">
          A
        </span>
      </header>
      <div className="flex-1 overflow-auto px-4 pt-4 pb-24">
        <h1 className="ds-display mb-1 text-3xl italic">Mesas</h1>
        <p className="text-muted-foreground mb-4 text-sm">
          3 ocupadas · 3 libres
        </p>
        <div className="grid grid-cols-2 gap-3">
          {TABLES.map((table) => (
            <button
              aria-pressed={selected === table.n}
              className="ds-surface ds-press flex flex-col items-start gap-2 p-4 text-left outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-[var(--brand)]"
              key={table.n}
              onClick={() => setSelected(table.n)}
              type="button"
            >
              <span className="ds-display text-4xl leading-none">
                {table.n}
              </span>
              <span className="text-muted-foreground text-xs">
                {table.label} · {table.seats} pers.
              </span>
              {table.orders === 0 ? (
                <span className="ds-status" data-status="ready">
                  Libre
                </span>
              ) : (
                <span className="ds-status" data-status="pending">
                  {table.orders} pedido{table.orders > 1 ? "s" : ""}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <nav className="bg-card border-border absolute inset-x-3 bottom-3 flex justify-around rounded-full border p-1.5 shadow-[var(--shadow-surface)]">
        {[
          { icon: Grid3X3, label: "Mesas", active: true },
          { icon: Plus, label: "Pedido", active: false },
          { icon: CalendarClock, label: "Encargos", active: false },
          { icon: Package, label: "Stock", active: false },
        ].map(({ icon: Icon, label, active }) => (
          <span
            className={`flex flex-col items-center gap-0.5 rounded-full px-3 py-1.5 text-[10px] font-semibold ${active ? "bg-secondary" : "text-muted-foreground"}`}
            key={label}
          >
            <Icon className="size-4" />
            {label}
          </span>
        ))}
      </nav>
    </div>
  );
}

function OrderScreen() {
  const [line, setLine] = useState("Cafetería");
  const [qty, setQty] = useState<Record<string, number>>({
    Cappuccino: 2,
    "Pan de yuca": 1,
  });
  const total = PRODUCTS.reduce(
    (sum, p) => sum + p.price * (qty[p.name] ?? 0),
    0
  );
  const count = Object.values(qty).reduce((a, b) => a + b, 0);
  const change = (name: string, delta: number) =>
    setQty((current) => ({
      ...current,
      [name]: Math.max(0, (current[name] ?? 0) + delta),
    }));

  return (
    <div className="flex h-full flex-col">
      <header className="px-5 pt-8 pb-2">
        <p className="text-muted-foreground text-xs">Mesa 3 · Terraza</p>
        <h1 className="ds-display text-3xl italic">Nuevo pedido</h1>
      </header>
      <div className="flex gap-2 overflow-x-auto px-4 py-2">
        {LINES.map(({ name, icon: Icon }) => (
          <button
            className={`ds-control ds-press flex shrink-0 items-center gap-1.5 px-4 font-semibold ${line === name ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}
            key={name}
            onClick={() => setLine(name)}
            type="button"
          >
            <Icon className="size-4" />
            {name}
          </button>
        ))}
      </div>
      <ul className="flex-1 space-y-2 overflow-auto px-4 pt-2 pb-28">
        {PRODUCTS.map((product) => (
          <li
            className="ds-surface flex items-center justify-between p-3"
            key={product.name}
          >
            <div>
              <p className="font-semibold">{product.name}</p>
              <p className="ds-mono text-muted-foreground text-xs">
                {money(product.price)}
              </p>
            </div>
            <div className="bg-muted flex items-center gap-1 rounded-full p-1">
              <button
                aria-label="Quitar"
                className="ds-press bg-card grid size-8 place-items-center rounded-full"
                onClick={() => change(product.name, -1)}
                type="button"
              >
                <Minus className="size-3.5" />
              </button>
              <span className="ds-mono w-6 text-center text-sm font-semibold">
                {qty[product.name] ?? 0}
              </span>
              <button
                aria-label="Agregar"
                className="ds-press bg-primary text-primary-foreground grid size-8 place-items-center rounded-full"
                onClick={() => change(product.name, 1)}
                type="button"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="absolute inset-x-3 bottom-3">
        <button
          className="ds-control ds-press bg-primary text-primary-foreground flex w-full items-center justify-between px-5 font-semibold"
          type="button"
        >
          <span>Enviar a cocina · {count}</span>
          <span className="ds-mono">{money(total)}</span>
        </button>
      </div>
    </div>
  );
}

export function VariantA() {
  return (
    <DirectionFrame direction={direction}>
      <div className="mx-auto max-w-6xl px-6 pt-10 pb-32">
        <header className="bg-secondary mb-12 grid gap-8 rounded-[32px] p-8 md:grid-cols-[auto_1fr] md:p-12">
          <Wordmark className="self-center text-7xl" />
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] uppercase">
              Dirección A
            </p>
            <h1 className="ds-display text-5xl italic">{direction.name}</h1>
            <p className="mt-2 text-lg">{direction.tagline}</p>
            <ul className="mt-4 space-y-1.5 text-sm">
              {direction.rationale.map((line) => (
                <li className="flex gap-2" key={line}>
                  <span className="text-[var(--brand)]">✿</span>
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </header>

        <section className="mb-16">
          <p className="text-muted-foreground text-xs font-semibold tracking-[0.2em] uppercase">
            En contexto · Mesera (móvil)
          </p>
          <h2 className="ds-display mb-6 text-3xl italic">
            Así se vería el turno
          </h2>
          <div className="flex flex-wrap justify-center gap-10">
            <PhoneFrame title="Mesas · tarjetas redondas, estado en píldora">
              <TablesScreen />
            </PhoneFrame>
            <PhoneFrame title="Nuevo pedido · líneas de negocio como chips">
              <OrderScreen />
            </PhoneFrame>
            <div className="ds-surface w-72 self-center p-5">
              <p className="mb-3 font-semibold">Estados de un ítem</p>
              <div className="flex flex-wrap gap-2">
                {(["pending", "preparing", "ready", "delivered"] as const).map(
                  (status) => (
                    <Status
                      direction={direction}
                      key={status}
                      status={status}
                    />
                  )
                )}
              </div>
              <p className="text-muted-foreground mt-4 text-xs">
                El rosa de marca (#B23A6B) se reserva para foco, selección y
                enlaces; nunca para texto sobre rosa pastel.
              </p>
            </div>
          </div>
        </section>

        <TokenSections direction={direction} />
      </div>
    </DirectionFrame>
  );
}
