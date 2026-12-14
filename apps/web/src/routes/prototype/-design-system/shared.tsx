/**
 * PROTOTYPE — pieces every direction renders: the scoped token frame, the
 * token sheets, a motion lab, and the real @alina/ui components under the
 * direction's tokens. Each variant composes its own in-context screen.
 */
import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Input } from "@alina/ui/components/input";
import { OrderCard } from "@alina/ui/components/pos/order-card";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { TableGrid } from "@alina/ui/components/pos/table-grid";
import { Switch } from "@alina/ui/components/switch";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@alina/ui/components/tabs";
import { cn } from "@alina/ui/lib/utils";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { contrast, toCss } from "./tokens";
import type { DesignDirection, StatusKey } from "./tokens";

const SCOPED_CSS = `
[data-ds] { font-family: var(--font-sans); background: var(--background); color: var(--foreground); min-height: 100%; }
[data-ds] .ds-display { font-family: var(--font-display); }
[data-ds] .ds-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
[data-ds] .ds-surface { background: var(--card); color: var(--card-foreground); border-radius: var(--radius-surface); box-shadow: var(--shadow-surface); }
[data-ds] .ds-control { border-radius: var(--radius-control); min-height: var(--control-h); font-size: var(--control-text); }
[data-ds] .ds-press { transition: transform var(--dur-press) var(--ease-out), background-color var(--dur-hover) ease, color var(--dur-hover) ease; }
[data-ds] .ds-press:active { transform: scale(var(--press-scale)); }
[data-ds] .ds-status { display: inline-flex; align-items: center; gap: 0.375rem; border: 1px solid var(--s-border); background: var(--s-bg); color: var(--s-fg); border-radius: var(--radius-control); padding: 0.125rem 0.625rem; font-size: 12px; font-weight: 600; white-space: nowrap; }
[data-ds] .ds-status[data-status=pending] { --s-fg: var(--status-pending-fg); --s-bg: var(--status-pending-bg); --s-border: var(--status-pending-border); }
[data-ds] .ds-status[data-status=preparing] { --s-fg: var(--status-preparing-fg); --s-bg: var(--status-preparing-bg); --s-border: var(--status-preparing-border); }
[data-ds] .ds-status[data-status=ready] { --s-fg: var(--status-ready-fg); --s-bg: var(--status-ready-bg); --s-border: var(--status-ready-border); }
[data-ds] .ds-status[data-status=delivered] { --s-fg: var(--status-delivered-fg); --s-bg: var(--status-delivered-bg); --s-border: var(--status-delivered-border); }
[data-ds="B"] .ds-status[data-status=delivered] { text-decoration: line-through; }

/* Real @alina/ui components: map their hardcoded rounded-none / sizes to tokens */
[data-ds] [data-slot=button], [data-ds] [data-slot=input], [data-ds] [data-slot=tabs-list], [data-ds] [data-slot=tabs-trigger] { border-radius: var(--radius-control); }
[data-ds] [data-slot=button] { height: var(--control-h); padding-inline: 1rem; font-size: var(--control-text); translate: none; transition: transform var(--dur-press) var(--ease-out), background-color var(--dur-hover) ease, color var(--dur-hover) ease; }
[data-ds] [data-slot=button]:active { transform: scale(var(--press-scale)); }
[data-ds] [data-slot=input] { height: var(--control-h); font-size: var(--control-text); padding-inline: 0.875rem; }
[data-ds] [data-slot=badge] { border-radius: var(--radius-control); }
[data-ds] [data-slot=card] { border-radius: var(--radius-surface); box-shadow: var(--shadow-surface); --tw-ring-shadow: 0 0 #0000; }

/* Motion lab */
[data-ds] .ds-toast { transition: transform var(--dur-toast) ease, opacity var(--dur-toast) ease; }
@starting-style { [data-ds] .ds-toast { transform: translateY(100%); opacity: 0; } }
[data-ds] .ds-enter { transition: transform var(--dur-enter) var(--ease-out), opacity var(--dur-enter) var(--ease-out); }
@starting-style { [data-ds] .ds-enter { transform: translateY(8px) scale(0.98); opacity: 0; } }
[data-ds] .ds-pop { transform-origin: top left; transition: transform var(--dur-enter) var(--ease-out), opacity var(--dur-enter) var(--ease-out); }
[data-ds] .ds-pop[data-open=false] { transform: scale(0.95); opacity: 0; pointer-events: none; transition-duration: calc(var(--dur-enter) * 0.7); }
[data-ds] .ds-hold-overlay { clip-path: inset(0 100% 0 0); transition: clip-path 200ms var(--ease-out); }
[data-ds] .ds-hold:active .ds-hold-overlay { clip-path: inset(0 0 0 0); transition: clip-path var(--hold-duration) linear; }

@media (hover: hover) and (pointer: fine) {
  [data-ds] .ds-hover:hover { background: var(--accent); color: var(--accent-foreground); }
}
@media (prefers-reduced-motion: reduce) {
  [data-ds] .ds-press:active, [data-ds] [data-slot=button]:active { transform: none; }
  [data-ds] .ds-toast, [data-ds] .ds-enter, [data-ds] .ds-pop { transition-property: opacity; }
}
`;

/** Applies a direction's tokens to its subtree */
export function DirectionFrame({
  direction,
  children,
}: {
  children: ReactNode;
  direction: DesignDirection;
}) {
  return (
    <div
      className={cn(direction.scheme === "dark" && "dark")}
      data-ds={direction.key}
      style={{ ...direction.vars, colorScheme: direction.scheme }}
    >
      <style>{SCOPED_CSS}</style>
      {children}
    </div>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex flex-col items-center leading-none",
        className
      )}
    >
      <span className="text-[0.32em] font-semibold tracking-[0.35em] uppercase">
        Repostería
      </span>
      <span className="ds-display text-[1em] italic">a&apos;lina</span>
      <span className="text-[0.32em] font-semibold tracking-[0.35em] uppercase">
        Artesanal
      </span>
    </span>
  );
}

export function Status({
  direction,
  status,
}: {
  direction: DesignDirection;
  status: StatusKey;
}) {
  return (
    <span className="ds-status" data-status={status}>
      {direction.statusLabels[status]}
    </span>
  );
}

export function SectionTitle({
  eyebrow,
  title,
  className,
}: {
  className?: string;
  eyebrow: string;
  title: string;
}) {
  return (
    <div className={cn("mb-4", className)}>
      <p className="text-muted-foreground text-xs font-semibold tracking-[0.2em] uppercase">
        {eyebrow}
      </p>
      <h2 className="ds-display text-3xl">{title}</h2>
    </div>
  );
}

const readVar = (direction: DesignDirection, token: string) =>
  direction.vars[token] ?? "#000000";

const ratingFor = (ratio: number) => {
  if (ratio >= 7) {
    return "AAA";
  }
  if (ratio >= 4.5) {
    return "AA";
  }
  if (ratio >= 3) {
    return "AA grande";
  }
  return "Falla";
};

export function PaletteSheet({ direction }: { direction: DesignDirection }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {direction.palette.map(([token, onToken, role]) => {
        const ratio = contrast(
          readVar(direction, token),
          readVar(direction, onToken)
        );
        return (
          <div className="ds-surface overflow-hidden" key={token}>
            <div
              className="flex h-24 items-end justify-between p-3"
              style={{ background: `var(${token})`, color: `var(${onToken})` }}
            >
              <span className="text-2xl font-semibold">Aa</span>
              <span className="ds-mono text-xs">
                {ratio.toFixed(1)}:1 · {ratingFor(ratio)}
              </span>
            </div>
            <div className="space-y-0.5 p-3 text-xs">
              <p className="ds-mono font-semibold">{token}</p>
              <p className="ds-mono text-muted-foreground">
                {readVar(direction, token)} / {readVar(direction, onToken)}
              </p>
              <p className="text-muted-foreground">{role}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const TYPE_SCALE = [
  {
    token: "display-xl",
    className: "ds-display text-6xl",
    sample: "Torta de zanahoria",
  },
  {
    token: "display-lg",
    className: "ds-display text-4xl",
    sample: "Encargos de hoy",
  },
  {
    token: "title",
    className: "text-xl font-semibold",
    sample: "Mesa 4 · 2 pedidos",
  },
  {
    token: "body",
    className: "text-[length:var(--control-text)]",
    sample: "Cappuccino doble, leche de almendras, sin azúcar.",
  },
  {
    token: "caption",
    className: "text-muted-foreground text-xs",
    sample: "Hace 12 min · Mesera Ana",
  },
  {
    token: "numeric",
    className: "ds-mono text-2xl font-semibold",
    sample: "$ 184.500",
  },
];

export function TypeSheet() {
  return (
    <div className="ds-surface divide-border divide-y">
      {TYPE_SCALE.map((row) => (
        <div
          className="grid items-baseline gap-2 p-4 md:grid-cols-[9rem_1fr]"
          key={row.token}
        >
          <span className="ds-mono text-muted-foreground text-xs">
            {row.token}
          </span>
          <span className={cn("truncate", row.className)}>{row.sample}</span>
        </div>
      ))}
    </div>
  );
}

export function ShapeSheet({ direction }: { direction: DesignDirection }) {
  const rows = [
    ["--radius-control", "Botones, inputs, chips"],
    ["--radius-surface", "Tarjetas, hojas, diálogos"],
    ["--control-h", "Altura táctil mínima"],
    ["--control-text", "Texto de controles"],
    ["--shadow-surface", "Elevación de superficies"],
  ] as const;
  return (
    <div className="grid gap-3 md:grid-cols-[1fr_1fr]">
      <div className="ds-surface p-4 text-xs">
        {rows.map(([token, use]) => (
          <div
            className="flex justify-between gap-4 border-b py-2 last:border-0"
            key={token}
          >
            <span className="ds-mono font-semibold">{token}</span>
            <span className="ds-mono text-muted-foreground truncate">
              {readVar(direction, token)}
            </span>
            <span className="text-muted-foreground hidden lg:inline">
              {use}
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="ds-surface grid size-28 place-items-center text-xs">
          surface
        </div>
        <button
          className="ds-control ds-press bg-primary text-primary-foreground px-5"
          type="button"
        >
          control
        </button>
        <span className="ds-control bg-secondary text-secondary-foreground inline-flex items-center px-4">
          chip
        </span>
        {(["pending", "preparing", "ready", "delivered"] as const).map(
          (status) => (
            <Status direction={direction} key={status} status={status} />
          )
        )}
        <p className="text-muted-foreground w-full text-xs">
          Estados: {direction.statusStyle}
        </p>
      </div>
    </div>
  );
}

interface Toast {
  id: number;
  text: string;
}

const TOAST_TEXTS = [
  "Pedido enviado a cocina",
  "Mesa 4 lista para entregar",
  "Encargo guardado",
];

export function MotionLab({ direction }: { direction: DesignDirection }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [tickets, setTickets] = useState<number[]>([1]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [held, setHeld] = useState(false);
  const pressing = useRef(false);
  const nextId = useRef(0);

  const pushToast = () => {
    nextId.current += 1;
    const id = nextId.current;
    setToasts((current) => [
      ...current.slice(-2),
      { id, text: TOAST_TEXTS[id % TOAST_TEXTS.length] ?? "" },
    ]);
    setTimeout(
      () => setToasts((current) => current.filter((t) => t.id !== id)),
      2600
    );
  };

  const motionRows = [
    ["--press-scale", "Presionar"],
    ["--dur-press", "Feedback al presionar"],
    ["--dur-hover", "Hover / color"],
    ["--dur-enter", "Entradas, popovers"],
    ["--dur-toast", "Toasts (ease)"],
    ["--hold-duration", "Mantener para confirmar"],
    ["--ease-out", "Entradas y salidas"],
    ["--ease-in-out", "Movimiento en pantalla"],
  ] as const;

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_1.4fr]">
      <div className="ds-surface p-4 text-xs">
        {motionRows.map(([token, use]) => (
          <div
            className="flex justify-between gap-3 border-b py-1.5 last:border-0"
            key={token}
          >
            <span className="ds-mono font-semibold">{token}</span>
            <span className="text-muted-foreground">{use}</span>
            <span className="ds-mono">{readVar(direction, token)}</span>
          </div>
        ))}
      </div>
      <div className="ds-surface relative grid gap-4 overflow-hidden p-4 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs">
            1 · Presionar (escala, no traslación)
          </p>
          <button
            className="ds-control ds-press bg-primary text-primary-foreground w-full font-semibold"
            type="button"
          >
            Enviar a cocina
          </button>
        </div>
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs">
            2 · Toast (transición interrumpible)
          </p>
          <button
            className="ds-control ds-press ds-hover border-border w-full border"
            onClick={pushToast}
            type="button"
          >
            Mostrar toast
          </button>
        </div>
        <div className="relative space-y-2">
          <p className="text-muted-foreground text-xs">
            3 · Popover desde su origen
          </p>
          <button
            aria-expanded={menuOpen}
            className="ds-control ds-press ds-hover border-border border px-4"
            onClick={() => setMenuOpen((open) => !open)}
            type="button"
          >
            Opciones de mesa
          </button>
          <div
            className="ds-pop ds-surface absolute top-full left-0 z-10 mt-1 w-52 p-1 text-sm"
            data-open={menuOpen}
          >
            {[
              "Mover a otra mesa",
              "Dividir cuenta",
              "Imprimir comprobante",
            ].map((item) => (
              <button
                className="ds-hover block w-full rounded-[calc(var(--radius-surface)/2)] px-3 py-2 text-left"
                key={item}
                onClick={() => setMenuOpen(false)}
                type="button"
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs">
            4 · Mantener para cancelar ({readVar(direction, "--hold-duration")})
          </p>
          <button
            className="ds-control ds-press ds-hold text-destructive border-destructive/40 relative w-full overflow-hidden border font-semibold"
            onPointerDown={() => {
              pressing.current = true;
              setHeld(false);
            }}
            onPointerLeave={() => {
              pressing.current = false;
            }}
            onPointerUp={() => {
              pressing.current = false;
            }}
            onTransitionEnd={(event) => {
              if (event.propertyName === "clip-path" && pressing.current) {
                setHeld(true);
              }
            }}
            type="button"
          >
            <span
              aria-hidden="true"
              className="ds-hold-overlay bg-destructive text-destructive-foreground absolute inset-0 grid place-items-center"
            >
              Cancelando…
            </span>
            {held ? "Pedido cancelado" : "Mantén para cancelar"}
          </button>
        </div>
        <div className="space-y-2 sm:col-span-2">
          <p className="text-muted-foreground text-xs">
            5 · Entrada de un pedido nuevo (un solo elemento, sin stagger)
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="ds-control ds-press bg-secondary text-secondary-foreground px-4"
              onClick={() =>
                setTickets((current) => [
                  ...current.slice(-4),
                  (current.at(-1) ?? 0) + 1,
                ])
              }
              type="button"
            >
              + Pedido
            </button>
            {tickets.map((ticket) => (
              <span
                className="ds-enter ds-status"
                data-status="pending"
                key={ticket}
              >
                #{String(ticket).padStart(3, "0")}
              </span>
            ))}
          </div>
        </div>
        <div className="pointer-events-none absolute right-3 bottom-3 flex flex-col items-end gap-2">
          {toasts.map((toast) => (
            <div
              className="ds-toast ds-surface bg-popover px-4 py-3 text-sm font-medium"
              key={toast.id}
            >
              {toast.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const STUB_TABLES = [
  { id: "t1", number: 1, label: "Ventana", capacity: 2, activeOrders: 0 },
  { id: "t2", number: 2, label: null, capacity: 4, activeOrders: 2 },
  { id: "t3", number: 3, label: "Terraza", capacity: 4, activeOrders: 1 },
  { id: "t4", number: 4, label: null, capacity: 6, activeOrders: 0 },
];

const STUB_ORDER = {
  id: "o1",
  createdAt: new Date(Date.now() - 14 * 60_000),
  notes: "Cumpleaños, traer vela",
  status: "in_progress" as const,
  table: { number: 2, label: null },
  waitress: { name: "Ana" },
  items: [
    {
      id: "i1",
      quantity: 2,
      unitPrice: 850_000,
      notes: null,
      deliveryStatus: "pending",
      fulfillmentMode: "kitchen",
      preparationStatus: "preparing",
      product: { name: "Cappuccino" },
    },
    {
      id: "i2",
      quantity: 1,
      unitPrice: 1_200_000,
      notes: "Sin azúcar",
      deliveryStatus: "pending",
      fulfillmentMode: "kitchen",
      preparationStatus: "ready",
      product: { name: "Porción cheesecake vasco" },
    },
  ],
};

/** The production components, untouched, under this direction's tokens */
export function RealComponents() {
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground max-w-3xl text-sm">
        Componentes reales de <code className="ds-mono">@alina/ui</code> con los
        tokens aplicados. Hallazgo: <code className="ds-mono">TableGrid</code> y{" "}
        <code className="ds-mono">StatusBadge</code> usan colores fijos de
        Tailwind (green/amber/blue/purple) y no leen ningún token; varios
        componentes fijan <code className="ds-mono">rounded-none</code> y{" "}
        <code className="ds-mono">h-8</code>. El sistema necesita tokens
        semánticos de estado, radio y densidad.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Botones, badges, inputs</CardTitle>
            <CardDescription>
              Button · Badge · Input · Switch · Tabs
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button>Cobrar</Button>
              <Button variant="secondary">Dividir</Button>
              <Button variant="outline">Imprimir</Button>
              <Button variant="ghost">Cancelar</Button>
              <Button variant="destructive">Anular</Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge>Cafetería</Badge>
              <Badge variant="secondary">Panadería</Badge>
              <Badge variant="outline">Pastelería</Badge>
              <Badge variant="destructive">Agotado</Badge>
            </div>
            <div className="flex items-center gap-3">
              <Input placeholder="Buscar producto…" />
              <Switch defaultChecked />
            </div>
            <Tabs defaultValue="mesas">
              <TabsList>
                <TabsTrigger value="mesas">Mesas</TabsTrigger>
                <TabsTrigger value="encargos">Encargos</TabsTrigger>
                <TabsTrigger value="inventario">Inventario</TabsTrigger>
              </TabsList>
              <TabsContent value="mesas">Contenido de mesas</TabsContent>
              <TabsContent value="encargos">Contenido de encargos</TabsContent>
              <TabsContent value="inventario">
                Contenido de inventario
              </TabsContent>
            </Tabs>
            <div className="flex flex-wrap gap-2">
              <StatusBadge status="pending" variant="item" />
              <StatusBadge status="preparing" variant="item" />
              <StatusBadge status="ready" variant="item" />
              <StatusBadge status="delivered" variant="item" />
            </div>
          </CardContent>
          <CardFooter className="justify-end gap-2">
            <Button variant="ghost">Cerrar</Button>
            <Button>Guardar</Button>
          </CardFooter>
        </Card>
        <OrderCard order={STUB_ORDER} role="mesera" />
      </div>
      <TableGrid
        onTableSelect={(id) => console.info("PROTOTYPE table", id)}
        selectedTableId="t3"
        tables={STUB_TABLES}
      />
    </div>
  );
}

export function TokenExport({ direction }: { direction: DesignDirection }) {
  const css = toCss(direction);
  const [copied, setCopied] = useState(false);
  return (
    <div className="ds-surface relative">
      <button
        className="ds-control ds-press bg-primary text-primary-foreground absolute top-3 right-3 px-4"
        onClick={() => {
          navigator.clipboard
            .writeText(css)
            .then(() => setCopied(true))
            .catch(() => setCopied(false));
        }}
        type="button"
      >
        {copied ? "Copiado" : "Copiar CSS"}
      </button>
      <pre className="ds-mono max-h-96 overflow-auto p-4 text-xs leading-relaxed">
        {css}
      </pre>
    </div>
  );
}

/** Sheets in the order every direction shows them, below its own screen */
export function TokenSections({ direction }: { direction: DesignDirection }) {
  return (
    <div className="space-y-14">
      <section>
        <SectionTitle eyebrow="Tokens · color" title="Paleta y contraste" />
        <PaletteSheet direction={direction} />
      </section>
      <section>
        <SectionTitle
          eyebrow="Tokens · tipografía"
          title="Escala tipográfica"
        />
        <TypeSheet />
      </section>
      <section>
        <SectionTitle
          eyebrow="Tokens · forma y estado"
          title="Radio, densidad, elevación, estados"
        />
        <ShapeSheet direction={direction} />
      </section>
      <section>
        <SectionTitle eyebrow="Tokens · movimiento" title="Motion" />
        <MotionLab direction={direction} />
      </section>
      <section>
        <SectionTitle
          eyebrow="Componentes"
          title="@alina/ui con estos tokens"
        />
        <RealComponents />
      </section>
      <section>
        <SectionTitle eyebrow="Estado completo" title="Tokens exportados" />
        <TokenExport direction={direction} />
      </section>
    </div>
  );
}
