import { afterEach, describe, expect, it, mock } from "bun:test";

import type * as React from "react";

import { installJsdom } from "@/test/jsdom";

installJsdom();

const item = (overrides: Record<string, unknown>) => ({
  archived: false,
  availableQuantity: "10.0000000000",
  canonicalUnit: "g",
  expiredQuantity: "0",
  expiryAlertDays: 3,
  id: "item-1",
  increment: "1",
  lots: [],
  lotTracked: false,
  lowStock: false,
  lowStockThreshold: "0",
  name: "Harina",
  physicalQuantity: "10.0000000000",
  purchaseUnits: [{ factor: "1000", id: "unit-1", name: "Bolsa" }],
  reservedQuantity: "0",
  unknownEligibilityQuantity: "0",
  valuation: { averageCost: "2", status: "complete", stockValue: "500" },
  ...overrides,
});

const ITEMS = [
  item({}),
  item({
    availableQuantity: "1",
    expiredQuantity: "2",
    id: "item-2",
    lowStock: true,
    lowStockThreshold: "5",
    name: "Leche",
    physicalQuantity: "3",
  }),
  item({ archived: true, id: "item-3", name: "Azúcar vieja" }),
];

const DETAIL = {
  canonicalUnit: "g",
  corrections: [],
  lots: [],
  movements: [],
  receipts: [],
  removals: [],
};

const REVIEW = {
  blockers: [],
  canFinalize: false,
  canRollbackFinalize: false,
  finalized: true,
  products: [],
  rollback: { beforeWrites: true },
};

const CONVERSIONS = [
  {
    actualYield: "8",
    compatibilityIdentity: "torta",
    configuredYield: "8",
    consumedValue: "1200",
    id: "conversion-1",
    lossValue: "0.0000000000",
    outputItemName: "Porción de torta",
    outputs: [],
    recordedAt: "2026-03-28T10:00:00.000Z",
    remainingOutputQuantity: "5",
    sourceItemName: "Torta entera",
    sourceLotLabel: "L1",
    sourceQuantity: "1",
    valuationStatus: "complete",
  },
  {
    actualYield: "6",
    compatibilityIdentity: "pie",
    configuredYield: null,
    consumedValue: null,
    id: "conversion-2",
    lossValue: null,
    outputItemName: "Porción de pie",
    outputs: [],
    recordedAt: "2026-03-28T11:00:00.000Z",
    remainingOutputQuantity: "0",
    sourceItemName: "Pie entero",
    sourceLotLabel: null,
    sourceQuantity: "1",
    valuationStatus: "incomplete",
  },
];

const PRODUCTIONS = [
  {
    compatibilityIdentity: "salsa",
    consumedValue: "300",
    id: "production-1",
    inputs: [],
    modifierIds: [],
    outputItemName: "Salsa base",
    outputQuantity: null,
    outputValue: null,
    outputs: [],
    productName: "Salsa de la casa",
    recipeRevisionId: "abcdef1234",
    recordedAt: "2026-03-28T10:00:00.000Z",
    status: "in_progress",
    theoreticalOutput: "2",
    valuationStatus: "complete",
  },
];

const QUERY_DATA: Record<string, (input: unknown) => unknown> = {
  "inventory.conversions": () => CONVERSIONS,
  "inventory.cutoverReview": () => REVIEW,
  "inventory.portionPolicies": () => [],
  "inventory.productions": () => PRODUCTIONS,
  "products.list": () => [],
  "inventory.detail": () => DETAIL,
  "inventory.list": (input) =>
    (input as { includeArchived?: boolean }).includeArchived
      ? ITEMS
      : ITEMS.filter((row) => !row.archived),
};

/** Stands in for the tRPC proxy: any procedure path yields query options */
const procedure = (path: string[]): unknown =>
  new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string") {
          return;
        }
        const key = path.join(".");
        if (prop === "queryOptions") {
          return (input: unknown, options: object = {}) => ({
            ...options,
            queryFn: () => QUERY_DATA[key]?.(input) ?? null,
            queryKey: [key, input],
          });
        }
        if (prop === "mutationOptions") {
          return (options: object = {}) => ({
            ...options,
            mutationFn: () => Promise.resolve(null),
          });
        }
        if (prop === "pathKey") {
          return () => [key];
        }
        return procedure([...path, prop]);
      },
    }
  );

mock.module("@/utils/trpc", () => ({ useTRPC: () => procedure([]) }));

// React DOM must load after jsdom, so Testing Library and the page come in late.
const { cleanup, fireEvent, render, within } =
  await import("@testing-library/react");
const { QueryClient, QueryClientProvider } =
  await import("@tanstack/react-query");
const { InventoryPage } = await import("./inventory-page");
const { PortionsPage } = await import("./portions-page");
const { ProductionPage } = await import("./production-page");

afterEach(() => {
  cleanup();
});

const renderWithQueries = (page: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {page}
    </QueryClientProvider>
  );

const renderPage = (userRole: "admin" | "mesera" | "cocina" | "caja") =>
  renderWithQueries(<InventoryPage userRole={userRole} />);

const findTable = async (view: ReturnType<typeof render>) =>
  within(await view.findByRole("table", { name: "Artículos de inventario" }));

const openDetail = async (view: ReturnType<typeof render>, name: string) => {
  const table = await findTable(view);
  const row = table
    .getAllByRole("row")
    .find((candidate) => candidate.textContent?.includes(name));
  if (!row) {
    throw new Error(`No row for ${name}`);
  }
  fireEvent.click(within(row).getByRole("button", { name: "Ver" }));
  return within(await view.findByRole("dialog"));
};

describe("InventoryPage list", () => {
  it("lists active items with filter counts and a low-stock badge", async () => {
    const view = renderPage("admin");
    const table = await findTable(view);

    // Header row plus the two active items
    expect(table.getAllByRole("row")).toHaveLength(3);
    expect(table.getByText("Bajo mínimo")).toBeTruthy();
    expect(table.getByText("Vencido 2 g")).toBeTruthy();
    expect(table.getAllByText("$5.00")).toHaveLength(2);
    expect(view.getByRole("button", { name: /^Activos\s*2$/ })).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: /^Bajo mínimo\s*1$/ }));
    expect((await findTable(view)).getAllByRole("row")).toHaveLength(2);

    fireEvent.change(
      view.getByRole("searchbox", { name: "Buscar artículo por nombre" }),
      { target: { value: "harina" } }
    );
    expect(
      view.getAllByText("No hay artículos que coincidan con los filtros").length
    ).toBeGreaterThan(0);
  });

  it("loads archived items only when their filter is chosen", async () => {
    const view = renderPage("mesera");
    await findTable(view);

    fireEvent.click(view.getByRole("button", { name: /^Archivados/ }));

    const table = await findTable(view);
    expect(await table.findByText("Azúcar vieja")).toBeTruthy();
    expect(table.getByText("Archivado")).toBeTruthy();
    expect(table.queryByText("Harina")).toBeNull();
  });
});

describe("InventoryPage detail actions", () => {
  it("offers every stock action to admin and opens the chosen form", async () => {
    const view = renderPage("admin");
    const detail = await openDetail(view, "Harina");

    for (const action of [
      "Recibir",
      "Retirar",
      "Corregir inventario",
      "Editar",
      "Archivar",
    ]) {
      expect(detail.getByRole("button", { name: action })).toBeTruthy();
    }
    fireEvent.click(detail.getByRole("button", { name: "Recibir" }));
    expect(await view.findByText("Recibir Harina")).toBeTruthy();
  });

  it("gives cocina removals only and mesera no actions", async () => {
    const cocina = renderPage("cocina");
    const cocinaDetail = await openDetail(cocina, "Leche");
    expect(cocinaDetail.getByRole("button", { name: "Retirar" })).toBeTruthy();
    expect(cocinaDetail.queryByRole("button", { name: "Recibir" })).toBeNull();
    cleanup();

    const mesera = renderPage("mesera");
    const meseraDetail = await openDetail(mesera, "Leche");
    expect(meseraDetail.queryByRole("button", { name: "Retirar" })).toBeNull();
    expect(meseraDetail.getByLabelText("Existencias")).toBeTruthy();
  });
});

describe("PortionsPage list", () => {
  it("lists conversions and filters the used-up ones", async () => {
    const view = renderWithQueries(<PortionsPage userRole="admin" />);
    const table = within(
      await view.findByRole("table", { name: "Conversiones a porciones" })
    );
    expect(table.getAllByRole("row")).toHaveLength(3);
    expect(table.getByText("$12.00")).toBeTruthy();
    expect(table.getByText("Valoración incompleta")).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: /^Agotadas\s*1$/ }));
    expect(table.getAllByRole("row")).toHaveLength(2);
    expect(table.getByText("Pie entero")).toBeTruthy();

    fireEvent.click(table.getByRole("button", { name: "Ver" }));
    const detail = within(await view.findByRole("dialog"));
    expect(detail.getByLabelText("Resumen de la conversión")).toBeTruthy();
  });
});

describe("ProductionPage list", () => {
  it("opens an in-progress run and reaches its completion form", async () => {
    const view = renderWithQueries(<ProductionPage userRole="cocina" />);
    const table = within(
      await view.findByRole("table", { name: "Producciones" })
    );
    expect(table.getByText("En preparación")).toBeTruthy();
    expect(table.getByText("Pendiente")).toBeTruthy();

    fireEvent.click(table.getByRole("button", { name: "Ver" }));
    const detail = within(await view.findByRole("dialog"));
    fireEvent.click(detail.getByRole("button", { name: "Registrar producto" }));
    expect(await view.findByText("Registrar producto obtenido")).toBeTruthy();
  });
});
