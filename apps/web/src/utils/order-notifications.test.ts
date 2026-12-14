import { describe, expect, it } from "bun:test";

import type {
  NotificationEvent,
  OrderStatus,
  UserRole,
} from "@alina/db/schema/enums";
import type { OrderEvent } from "@alina/realtime/events";

import { planOrderNotification } from "./order-notifications";
import type {
  NotificationConfigRow,
  NotificationSound,
} from "./order-notifications";

const MESERA = "mesera-1";
const OTHER_MESERA = "mesera-2";

/** A role's config with toast and sound on for every listed event */
const allOn = (
  role: UserRole,
  ...events: NotificationEvent[]
): NotificationConfigRow[] =>
  events.map((event) => ({ role, event, ephemeral: true, sound: true }));

describe("planOrderNotification", () => {
  it("tells the kitchen about a new order with a toast and the new-order sound", () => {
    const plan = planOrderNotification(
      { type: "order.created", orderId: "o-1", waitressId: MESERA },
      { role: "cocina", userId: "cocina-1" },
      allOn("cocina", "order_created")
    );

    expect(plan).toEqual({ toast: "Nuevo pedido", sound: "playNewOrder" });
  });

  it("does not tell a mesera about the order she created herself", () => {
    const plan = planOrderNotification(
      { type: "order.created", orderId: "o-1", waitressId: MESERA },
      { role: "mesera", userId: MESERA },
      allOn("mesera", "order_created")
    );

    expect(plan).toBeUndefined();
  });

  it("tells the kitchen about items added to an order", () => {
    const plan = planOrderNotification(
      { type: "order.items_added", orderId: "o-1", waitressId: MESERA },
      { role: "cocina", userId: "cocina-1" },
      allOn("cocina", "items_added")
    );

    expect(plan).toEqual({
      toast: "Ítems agregados al pedido",
      sound: "playNewOrder",
    });
  });
});

const statusChange = (
  from: OrderStatus,
  to: OrderStatus,
  waitressId = MESERA
): OrderEvent => ({
  type: "order.status_changed",
  orderId: "o-1",
  from,
  to,
  waitressId,
});

const STATUS_EVENTS: NotificationEvent[] = [
  "order_cancelled",
  "order_in_progress",
  "order_ready",
  "order_delivered",
  "order_paid",
];

describe("planOrderNotification for status changes", () => {
  const mesera = { role: "mesera", userId: MESERA } as const;
  const meseraConfig = allOn("mesera", ...STATUS_EVENTS);

  const notifiedTransitions: [
    OrderStatus,
    OrderStatus,
    string,
    NotificationSound,
  ][] = [
    [
      "pending",
      "in_progress",
      "Tu pedido está en preparación",
      "playItemReady",
    ],
    ["pending", "ready", "Pedido listo", "playItemReady"],
    ["in_progress", "ready", "Pedido listo", "playItemReady"],
    ["partially_ready", "ready", "Pedido listo", "playItemReady"],
    ["ready", "delivered", "Pedido entregado", "playItemReady"],
    ["partially_delivered", "delivered", "Pedido entregado", "playItemReady"],
    ["delivered", "paid", "Pedido pagado", "playItemReady"],
    ["in_progress", "cancelled", "Pedido cancelado", "playAlert"],
  ];

  it.each(notifiedTransitions)(
    "tells a mesera when her order goes from %s to %s",
    (from, to, toast, sound) => {
      expect(
        planOrderNotification(statusChange(from, to), mesera, meseraConfig)
      ).toEqual({ toast, sound });
    }
  );

  const quietTransitions: [OrderStatus, OrderStatus][] = [
    ["ready", "pending"],
    ["in_progress", "partially_ready"],
    ["delivered", "partially_delivered"],
    ["partially_ready", "in_progress"],
  ];

  it.each(quietTransitions)(
    "stays quiet when an order goes from %s to %s",
    (from, to) => {
      expect(
        planOrderNotification(statusChange(from, to), mesera, meseraConfig)
      ).toBeUndefined();
    }
  );

  it("does not tell a mesera about another mesera's order", () => {
    expect(
      planOrderNotification(
        statusChange("pending", "in_progress", OTHER_MESERA),
        mesera,
        meseraConfig
      )
    ).toBeUndefined();
  });

  it("tells the kitchen about any mesera's cancelled order with the alert sound", () => {
    expect(
      planOrderNotification(
        statusChange("pending", "cancelled", OTHER_MESERA),
        { role: "cocina", userId: "cocina-1" },
        allOn("cocina", "order_cancelled")
      )
    ).toEqual({ toast: "Pedido cancelado", sound: "playAlert" });
  });

  it("tells the cashier about any mesera's ready order", () => {
    expect(
      planOrderNotification(
        statusChange("in_progress", "ready", OTHER_MESERA),
        { role: "caja", userId: "caja-1" },
        allOn("caja", "order_ready")
      )
    ).toEqual({ toast: "Pedido listo", sound: "playItemReady" });
  });
});

const created = {
  type: "order.created",
  orderId: "o-1",
  waitressId: MESERA,
} as const;
const kitchen = { role: "cocina", userId: "cocina-1" } as const;

/** The kitchen's order_created row with the given toast and sound flags */
const configWith = (
  ephemeral: boolean,
  sound: boolean
): NotificationConfigRow[] => [
  { role: "cocina", event: "order_created", ephemeral, sound },
];

describe("planOrderNotification follows the notification config", () => {
  it("shows only the toast when the sound is off", () => {
    expect(
      planOrderNotification(created, kitchen, configWith(true, false))
    ).toEqual({ toast: "Nuevo pedido" });
  });

  it("plays only the sound when the toast is off", () => {
    expect(
      planOrderNotification(created, kitchen, configWith(false, true))
    ).toEqual({ sound: "playNewOrder" });
  });

  it("does nothing when both are off", () => {
    expect(
      planOrderNotification(created, kitchen, configWith(false, false))
    ).toBeUndefined();
  });

  it("does nothing while the config is not loaded or has no row for the event", () => {
    expect(planOrderNotification(created, kitchen, undefined)).toBeUndefined();
    expect(
      planOrderNotification(created, kitchen, allOn("cocina", "items_added"))
    ).toBeUndefined();
  });
});
