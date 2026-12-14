import { afterEach, describe, expect, it } from "bun:test";

import { installJsdom } from "@/test/jsdom";

import type { AdminLiveOrder } from "./ordenes.helpers";

installJsdom();

// React DOM must load after jsdom, so the view and Testing Library come in late.
const { cleanup, fireEvent, render, within } =
  await import("@testing-library/react");
const { AdminOrdersView } = await import("./ordenes");

afterEach(() => {
  cleanup();
});

const ORDERS: AdminLiveOrder[] = [
  {
    createdAt: new Date("2026-03-28T10:00:00.000Z"),
    id: "order-1",
    items: [
      {
        id: "item-1",
        deliveryStatus: "pending",
        fulfillmentMode: "kitchen_required",
        notes: null,
        preparationStatus: "pending",
        product: { name: "Capuccino" },
        quantity: 1,
        unitPrice: 900,
      },
    ],
    notes: "Sin azúcar",
    status: "pending",
    table: { label: "Terraza 7", number: 7 },
    waitress: { name: "Ana" },
  },
];

const READY_ORDERS: AdminLiveOrder[] = [
  {
    createdAt: new Date("2026-03-28T10:00:00.000Z"),
    id: "order-2",
    items: [
      {
        id: "item-2",
        deliveryStatus: "pending",
        fulfillmentMode: "kitchen_required",
        notes: null,
        preparationStatus: "ready",
        product: { name: "Capuccino" },
        quantity: 1,
        unitPrice: 900,
      },
    ],
    notes: null,
    status: "ready",
    table: { label: "Mesa 3", number: 3 },
    waitress: { name: "Ana" },
  },
];

const noop = () => {
  // noop handler
};

/** Opens an order's detail from its desktop row */
const openDetail = async (view: ReturnType<typeof render>) => {
  const table = within(view.getByRole("table", { name: "Órdenes activas" }));
  fireEvent.click(table.getByRole("button", { name: "Ver" }));
  return within(await view.findByRole("dialog"));
};

describe("AdminOrdersView detail", () => {
  it("shows the order without actions when no handlers are passed", async () => {
    const view = render(<AdminOrdersView isLoading={false} orders={ORDERS} />);

    const detail = await openDetail(view);

    expect(detail.getByText("Mesera: Ana")).toBeTruthy();
    expect(detail.getByText("Nota: Sin azúcar")).toBeTruthy();
    expect(
      detail.queryByRole("button", { name: /Marcar entregada/ })
    ).toBeNull();
    expect(detail.queryByRole("button", { name: /Cancelar/ })).toBeNull();
  });

  it("offers the admin actions when handlers are provided", async () => {
    const view = render(
      <AdminOrdersView
        isLoading={false}
        onAction={noop}
        onItemAction={noop}
        orders={READY_ORDERS}
      />
    );

    const detail = await openDetail(view);

    expect(
      detail.getByRole("button", { name: /Marcar entregada/ })
    ).toBeTruthy();
  });
});

describe("AdminOrdersView filters", () => {
  it("filters by status pill and shows the filtered empty state", () => {
    const view = render(
      <AdminOrdersView
        isLoading={false}
        orders={[...ORDERS, ...READY_ORDERS]}
      />
    );
    const table = () =>
      within(view.getByRole("table", { name: "Órdenes activas" }));
    expect(table().getAllByRole("row")).toHaveLength(3);

    fireEvent.click(view.getByRole("button", { name: /^Listas/ }));
    expect(table().getAllByRole("row")).toHaveLength(2);
    expect(table().getByText("Mesa 3")).toBeTruthy();

    fireEvent.change(
      view.getByRole("searchbox", { name: "Buscar por mesa o mesera" }),
      {
        target: { value: "vip" },
      }
    );
    expect(
      view.getAllByText("No hay órdenes que coincidan con los filtros").length
    ).toBeGreaterThan(0);
  });
});
