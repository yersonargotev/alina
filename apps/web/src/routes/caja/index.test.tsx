import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import React from "react";

import { installJsdom } from "@/test/jsdom";

interface CajaTestOrderItem {
  deliveryStatus: string;
  fulfillmentMode: string;
  id: string;
  modifiers: { name: string; priceDelta: number }[];
  notes: string | null;
  preparationStatus: string;
  product: {
    name: string;
  };
  quantity: number;
  unitPrice: number;
}

interface CajaTestOrder {
  createdAt: Date;
  id: string;
  items: CajaTestOrderItem[];
  notes: string | null;
  status:
    | "delivered"
    | "in_progress"
    | "partially_delivered"
    | "partially_ready"
    | "pending"
    | "ready";
  table: {
    label: string | null;
    number: number;
  };
  waitress: {
    name: string;
  };
}

type MutationKind =
  | "markItemsDelivered"
  | "processPayment"
  | "unmarkItemsDelivered";

const noop = () => {
  // noop
};

const keyToString = (key: readonly unknown[]) => JSON.stringify(key);
const ACTIVE_ORDERS_KEY = ["orders", "getActive"] as const;
const DAILY_SUMMARY_KEY = ["orders", "getDailySummary"] as const;
const HISTORY_KEY = ["orders", "getHistory", { limit: 20 }] as const;
const SETTING_KEY = ["settings", "get", "caja_can_manage_orders"] as const;
const COBRAR_PILL_RE = /^Listos para cobrar\s*\d+$/;
const ALL_PILL_RE = /^Todos\s*\d+$/;
const CHARGE_BUTTON_RE = /^Cobrar \$/;
const PARTIAL_DELIVERY_SUMMARY_RE =
  /2\/2 ítems entregados|1\/2 ítems entregados/;

const store = new Map<string, unknown>();
const listeners = new Map<string, Set<() => void>>();
const invalidateCalls: string[] = [];
const realtimeSubscriptions: { callback: () => void; topic: string }[] = [];
const mutationBehaviors: Record<MutationKind, "error" | "success"> = {
  markItemsDelivered: "success",
  processPayment: "success",
  unmarkItemsDelivered: "success",
};

let RouteComponent: React.ComponentType;

const subscribe = (key: string, callback: () => void) => {
  const existing = listeners.get(key) ?? new Set<() => void>();
  existing.add(callback);
  listeners.set(key, existing);
  return () => {
    existing.delete(callback);
  };
};

const notify = (key: string) => {
  const callbacks = listeners.get(key);
  if (!callbacks) {
    return;
  }
  for (const listener of callbacks) {
    listener();
  }
};

const setQueryData = (key: readonly unknown[], value: unknown) => {
  const serializedKey = keyToString(key);
  store.set(serializedKey, value);
  notify(serializedKey);
};

const seedOrders = (orders: CajaTestOrder[]) => {
  setQueryData(ACTIVE_ORDERS_KEY, orders);
};

const seedManageOrders = (value: boolean) => {
  setQueryData(SETTING_KEY, {
    key: "caja_can_manage_orders",
    value,
  });
};

const createOrder = (
  orderId: string,
  status: CajaTestOrder["status"],
  tableNumber: number,
  items: CajaTestOrderItem[]
): CajaTestOrder => ({
  createdAt: new Date("2026-04-04T12:00:00.000Z"),
  id: orderId,
  items,
  notes: null,
  status,
  table: { label: `Mesa ${tableNumber}`, number: tableNumber },
  waitress: { name: `Mesera ${tableNumber}` },
});

const createItem = (
  itemId: string,
  overrides: Partial<CajaTestOrderItem> = {}
): CajaTestOrderItem => ({
  deliveryStatus: "pending",
  fulfillmentMode: "kitchen_required",
  id: itemId,
  modifiers: [],
  notes: null,
  preparationStatus: "pending",
  product: { name: `Producto ${itemId}` },
  quantity: 1,
  unitPrice: 1000,
  ...overrides,
});

beforeEach(async () => {
  installJsdom();
  store.clear();
  listeners.clear();
  invalidateCalls.length = 0;
  realtimeSubscriptions.length = 0;
  mutationBehaviors.markItemsDelivered = "success";
  mutationBehaviors.processPayment = "success";
  mutationBehaviors.unmarkItemsDelivered = "success";
  setQueryData(DAILY_SUMMARY_KEY, { totalSales: 0 });
  setQueryData(HISTORY_KEY, []);

  mock.module("@alina/realtime", () => ({
    useRealtimeTopic: (topic: string, callback: () => void) => {
      realtimeSubscriptions.push({ callback, topic });
    },
  }));

  mock.module("sonner", () => ({
    toast: {
      error: noop,
      success: noop,
    },
  }));

  mock.module("@/components/receipt/use-print-receipt", () => ({
    ReceiptPrintProvider: ({ children }: { children: React.ReactNode }) =>
      children,
    usePrintReceipt: () => () => {},
  }));

  mock.module("@/utils/trpc", () => ({
    useTRPC: () => ({
      orders: {
        getActive: {
          queryKey: () => ACTIVE_ORDERS_KEY,
          queryOptions: () => ({ queryKey: ACTIVE_ORDERS_KEY }),
        },
        getDailySummary: {
          queryKey: () => DAILY_SUMMARY_KEY,
          queryOptions: () => ({ queryKey: DAILY_SUMMARY_KEY }),
        },
        getHistory: {
          queryKey: () => HISTORY_KEY,
        },
        markItemsDelivered: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "markItemsDelivered",
          }),
        },
        processPayment: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "processPayment",
          }),
        },
        unmarkItemsDelivered: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "unmarkItemsDelivered",
          }),
        },
      },
      settings: {
        get: {
          queryKey: () => SETTING_KEY,
          queryOptions: () => ({ queryKey: SETTING_KEY }),
        },
      },
    }),
  }));

  mock.module("@tanstack/react-query", () => ({
    useMutation: (options: {
      __kind?: MutationKind;
      onError?: (error: Error, payload: unknown, context: unknown) => void;
      onMutate?: (payload: unknown) => unknown;
      onSettled?: () => void;
      onSuccess?: (
        data?: unknown,
        payload?: unknown,
        context?: unknown
      ) => void;
    }) => ({
      isPending: false,
      mutate: async (payload: unknown) => {
        const context = await options.onMutate?.(payload);
        const kind = options.__kind ?? "processPayment";
        const behavior = mutationBehaviors[kind];
        setTimeout(() => {
          if (behavior === "error") {
            options.onError?.(new Error("falló"), payload, context);
          } else {
            options.onSuccess?.({}, payload, context);
          }
          options.onSettled?.();
        }, 0);
      },
    }),
    useQuery: (options: { queryKey: readonly unknown[] }) => {
      const serializedKey = keyToString(options.queryKey);
      const data = React.useSyncExternalStore(
        (callback) => subscribe(serializedKey, callback),
        () => store.get(serializedKey),
        () => store.get(serializedKey)
      );

      return {
        data,
        error: null,
        isLoading: false,
      };
    },
    useQueryClient: () => ({
      cancelQueries: async () => {},
      getQueryData: (queryKey: readonly unknown[]) =>
        store.get(keyToString(queryKey)),
      invalidateQueries: ({ queryKey }: { queryKey: readonly unknown[] }) => {
        invalidateCalls.push(keyToString(queryKey));
      },
      setQueryData: <TData,>(
        queryKey: readonly unknown[],
        updater: TData | ((previous: TData | undefined) => TData)
      ) => {
        const serializedKey = keyToString(queryKey);
        const previous = store.get(serializedKey) as TData | undefined;
        const nextValue =
          typeof updater === "function"
            ? (updater as (previous: TData | undefined) => TData)(previous)
            : updater;
        store.set(serializedKey, nextValue);
        notify(serializedKey);
        return nextValue;
      },
    }),
  }));

  const route = await import("./index");
  (
    route.Route as unknown as { useRouteContext: () => unknown }
  ).useRouteContext = () => ({
    session: { user: { id: "u-test", name: "Cajera Test" } },
  });
  RouteComponent = route.Route.options.component as React.ComponentType;
});

afterEach(() => {
  cleanup();
  mock.restore();
});

describe("caja index UI", () => {
  it("renderiza los 6 grupos de caja con sus órdenes", () => {
    seedManageOrders(false);
    seedOrders([
      createOrder("order-delivered", "delivered", 1, [
        createItem("item-delivered"),
      ]),
      createOrder("order-partial-delivered", "partially_delivered", 2, [
        createItem("item-partial-a", {
          deliveryStatus: "delivered",
          preparationStatus: "ready",
        }),
        createItem("item-partial-b", { preparationStatus: "ready" }),
      ]),
      createOrder("order-ready", "ready", 3, [
        createItem("item-ready", { preparationStatus: "ready" }),
      ]),
      createOrder("order-partial-ready", "partially_ready", 4, [
        createItem("item-partial-ready-a", { preparationStatus: "ready" }),
        createItem("item-partial-ready-b", { preparationStatus: "preparing" }),
      ]),
      createOrder("order-progress", "in_progress", 5, [
        createItem("item-progress", { preparationStatus: "preparing" }),
      ]),
      createOrder("order-pending", "pending", 6, [createItem("item-pending")]),
    ]);

    const view = render(<RouteComponent />);

    expect(view.getByText("Listos para cobrar (1)")).toBeDefined();
    expect(view.getByText("Entrega parcial (1)")).toBeDefined();
    expect(view.getByText("Listos para entregar (1)")).toBeDefined();
    expect(view.getByText("Parcialmente listos (1)")).toBeDefined();
    expect(view.getByText("En preparación (1)")).toBeDefined();
    expect(view.getByText("Pendientes (1)")).toBeDefined();
    expect(view.getByText("Mesa 1")).toBeDefined();
    expect(view.getByText("Mesa 6")).toBeDefined();
  });

  it("filtra por estado con las pastillas sin perder las acciones de cobro", () => {
    seedManageOrders(false);
    seedOrders([
      createOrder("order-delivered", "delivered", 1, [
        createItem("item-delivered"),
      ]),
      createOrder("order-pending", "pending", 6, [createItem("item-pending")]),
    ]);

    const view = render(<RouteComponent />);

    fireEvent.click(view.getByRole("button", { name: COBRAR_PILL_RE }));

    expect(view.getByText("Listos para cobrar (1)")).toBeDefined();
    expect(view.queryByText("Pendientes (1)")).toBeNull();
    expect(view.getByRole("button", { name: CHARGE_BUTTON_RE })).toBeDefined();

    fireEvent.click(view.getByRole("button", { name: ALL_PILL_RE }));

    expect(view.getByText("Pendientes (1)")).toBeDefined();
  });

  it("oculta acciones de entrega cuando el flag está apagado y las muestra cuando está encendido", () => {
    seedOrders([
      createOrder("order-ready", "ready", 3, [
        createItem("item-ready", {
          preparationStatus: "ready",
          product: { name: "Limonada" },
        }),
      ]),
      createOrder("order-partial-delivered", "partially_delivered", 4, [
        createItem("item-delivered", {
          deliveryStatus: "delivered",
          preparationStatus: "ready",
          product: { name: "Arepa" },
        }),
        createItem("item-ready-2", {
          preparationStatus: "ready",
          product: { name: "Empanada" },
        }),
      ]),
    ]);

    seedManageOrders(false);
    const view = render(<RouteComponent />);

    expect(view.queryByRole("button", { name: "Entregar" })).toBeNull();
    expect(view.queryByRole("button", { name: "Revertir" })).toBeNull();
    expect(view.getByText("Pendiente de entrega por mesera")).toBeDefined();
    expect(view.getByText(PARTIAL_DELIVERY_SUMMARY_RE)).toBeDefined();

    view.unmount();

    seedManageOrders(true);
    const enabledView = render(<RouteComponent />);

    expect(
      enabledView.getAllByRole("button", { name: "Entregar" }).length
    ).toBe(2);
    expect(enabledView.getByRole("button", { name: "Revertir" })).toBeDefined();
  });

  it("aplica rollback visual cuando falla la entrega optimista", async () => {
    mutationBehaviors.markItemsDelivered = "error";
    seedManageOrders(true);
    seedOrders([
      createOrder("order-ready", "ready", 9, [
        createItem("item-ready", {
          preparationStatus: "ready",
          product: { name: "Sandwich" },
        }),
      ]),
    ]);

    const view = render(<RouteComponent />);

    expect(view.getByText("Listos para entregar (1)")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Entregar" }));

    await waitFor(() => {
      expect(view.getByText("Listos para cobrar (1)")).toBeDefined();
    });

    await waitFor(() => {
      expect(view.getByText("Listos para entregar (1)")).toBeDefined();
    });
  });

  it("invalida queries correctas ante realtime y refetch", () => {
    seedManageOrders(true);
    seedOrders([
      createOrder("order-ready", "ready", 11, [
        createItem("item-ready", { preparationStatus: "ready" }),
      ]),
    ]);

    render(<RouteComponent />);

    const orderSubscription = realtimeSubscriptions.find(
      (subscription) => subscription.topic === "order"
    );
    const orderItemSubscription = realtimeSubscriptions.find(
      (subscription) => subscription.topic === "order_item"
    );
    const settingsSubscription = realtimeSubscriptions.find(
      (subscription) => subscription.topic === "store_settings"
    );

    orderSubscription?.callback();
    orderItemSubscription?.callback();
    settingsSubscription?.callback();

    expect(invalidateCalls).toContain(keyToString(ACTIVE_ORDERS_KEY));
    expect(invalidateCalls).toContain(keyToString(DAILY_SUMMARY_KEY));
    expect(invalidateCalls).toContain(keyToString(SETTING_KEY));
  });
});
