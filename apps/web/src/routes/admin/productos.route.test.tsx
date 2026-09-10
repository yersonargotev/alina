import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { JSDOM } from "jsdom";
import type React from "react";

import { ModifierDialog } from "./_components/modifier-dialog";
import {
  FulfillmentModeField,
  ProductFormDialog,
} from "./_components/product-form";

interface MutationRecord {
  create: unknown[];
  update: unknown[];
}

const mutationRecord: MutationRecord = {
  create: [],
  update: [],
};

const queryState = {
  categories: [{ id: "cat-1", name: "Bebidas" }],
  products: [
    {
      categoryId: "cat-1",
      description: null,
      fulfillmentMode: "ready_to_serve" as const,
      id: "prod-1",
      image: null,
      lowStockThreshold: null,
      modifierGroups: [],
      name: "Jugo embotellado",
      price: 850,
      stockCount: null,
      isAvailable: true,
    },
  ],
};

const noop = () => {
  // noop
};

const NEW_PRODUCT_BUTTON_NAME = /Nuevo Producto/;

const makeMutationOptions = (kind: "create" | "update" | "misc") => ({
  __kind: kind,
});

const assignDomGlobals = (window: Window) => {
  globalThis.window = window as typeof globalThis.window;
  globalThis.document = window.document;
  globalThis.navigator = window.navigator;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Element = window.Element;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.MouseEvent = window.MouseEvent;
  globalThis.KeyboardEvent = window.KeyboardEvent;
  globalThis.FocusEvent = window.FocusEvent;
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  globalThis.matchMedia = window.matchMedia
    ? window.matchMedia.bind(window)
    : (query: string) =>
        ({
          matches: false,
          media: query,
          onchange: null,
          addEventListener: noop,
          removeEventListener: noop,
          addListener: noop,
          removeListener: noop,
          dispatchEvent: () => false,
        }) as MediaQueryList;
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(cb, 0);
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
  globalThis.MutationObserver = window.MutationObserver;
};

let RouteComponent: React.ComponentType;

beforeEach(async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  assignDomGlobals(dom.window);
  mutationRecord.create = [];
  mutationRecord.update = [];
  mock.module("@/utils/trpc", () => ({
    useTRPC: () => ({
      categories: {
        list: {
          queryOptions: () => ({ queryKey: ["categories"] }),
        },
      },
      products: {
        create: {
          mutationOptions: (options: object) => ({
            ...options,
            ...makeMutationOptions("create"),
          }),
        },
        deleteModifier: {
          mutationOptions: (options: object) => ({
            ...options,
            ...makeMutationOptions("misc"),
          }),
        },
        deleteModifierGroup: {
          mutationOptions: (options: object) => ({
            ...options,
            ...makeMutationOptions("misc"),
          }),
        },
        list: {
          queryKey: () => ["products"],
          queryOptions: () => ({ queryKey: ["products"] }),
        },
        priceHistory: {
          queryKey: () => ["priceHistory"],
          queryOptions: ({ productId }: { productId: string }) => ({
            queryKey: ["priceHistory", productId],
          }),
        },
        toggleAvailability: {
          mutationOptions: (options: object) => ({
            ...options,
            ...makeMutationOptions("misc"),
          }),
        },
        update: {
          mutationOptions: (options: object) => ({
            ...options,
            ...makeMutationOptions("update"),
          }),
        },
        updateStock: {
          mutationOptions: (options: object) => ({
            ...options,
            ...makeMutationOptions("misc"),
          }),
        },
        createModifier: {
          mutationOptions: (options: object) => ({
            ...options,
            ...makeMutationOptions("misc"),
          }),
        },
        createModifierGroup: {
          mutationOptions: (options: object) => ({
            ...options,
            ...makeMutationOptions("misc"),
          }),
        },
      },
    }),
  }));

  mock.module("@tanstack/react-query", () => ({
    useMutation: (options: { __kind?: string; onSuccess?: () => void }) => {
      const kind = options.__kind ?? "misc";
      if (kind === "create") {
        return {
          isPending: false,
          mutate: (payload: unknown) => {
            mutationRecord.create.push(payload);
            options.onSuccess?.();
          },
        };
      }
      if (kind === "update") {
        return {
          isPending: false,
          mutate: (payload: unknown) => {
            mutationRecord.update.push(payload);
            options.onSuccess?.();
          },
        };
      }
      return {
        isPending: false,
        mutate: noop,
      };
    },
    useQuery: (options: { queryKey?: string[] }) => {
      if (options.queryKey?.[0] === "products") {
        return { data: queryState.products, isLoading: false };
      }
      if (options.queryKey?.[0] === "priceHistory") {
        return { data: [], isPending: false, isError: false };
      }
      return { data: queryState.categories, isLoading: false };
    },
    useQueryClient: () => ({
      invalidateQueries: noop,
    }),
  }));

  mock.module("./_components/modifier-dialog", () => ({
    ModifierDialog: () => null,
  }));

  mock.module("./_components/product-form", () => ({
    ProductFormDialog: ({
      form,
      open,
      onSetForm,
      onSubmit,
      onPriceChangeReason,
    }: {
      form: { fulfillmentMode: string };
      open: boolean;
      onSetForm: (updater: (prev: any) => any) => void;
      onSubmit: (e: React.FormEvent) => void;
      onPriceChangeReason: (reason: string) => void;
    }) =>
      open ? (
        <div>
          <button onClick={() => onPriceChangeReason("   ")} type="button">
            Motivo vacío
          </button>
          <button
            onClick={() => onPriceChangeReason(" Nuevo menú ")}
            type="button"
          >
            Indicar motivo
          </button>
          <button
            onClick={() =>
              onSetForm((prev) => ({ ...prev, name: "Nuevo nombre" }))
            }
            type="button"
          >
            Renombrar
          </button>
          <span data-testid="fulfillment-mode">{form.fulfillmentMode}</span>
          <button
            onClick={() =>
              onSetForm((prev) => ({
                ...prev,
                categoryId: "cat-1",
                description: "Nueva bebida",
                fulfillmentMode: "ready_to_serve",
                image: "",
                name: "Limonada",
                price: "12.50",
                stockCount: "",
                lowStockThreshold: "",
              }))
            }
            type="button"
          >
            Preparar creación
          </button>
          <button
            onClick={() =>
              onSubmit({ preventDefault: noop } as React.FormEvent)
            }
            type="button"
          >
            Guardar producto
          </button>
        </div>
      ) : null,
  }));

  const route = await import("./productos");
  RouteComponent = route.Route.options.component as React.ComponentType;
  mock.restore();
});

afterEach(() => {
  cleanup();
  mock.module("./_components/modifier-dialog", () => ({
    ModifierDialog,
  }));
  mock.module("./_components/product-form", () => ({
    FulfillmentModeField,
    ProductFormDialog,
  }));
  mock.restore();
});

describe("AdminProductos route wiring", () => {
  it("sends ready_to_serve when creating a product", () => {
    const view = render(<RouteComponent />);

    fireEvent.click(
      view.getByRole("button", { name: NEW_PRODUCT_BUTTON_NAME })
    );
    expect(view.getByTestId("fulfillment-mode").textContent).toBe(
      "kitchen_required"
    );
    fireEvent.click(view.getByRole("button", { name: "Preparar creación" }));
    fireEvent.click(view.getByRole("button", { name: "Guardar producto" }));

    expect(mutationRecord.create).toHaveLength(1);
    expect(mutationRecord.create[0]).toMatchObject({
      categoryId: "cat-1",
      fulfillmentMode: "ready_to_serve",
      name: "Limonada",
      price: 1250,
    });
  });

  it("preserves ready_to_serve when editing an existing product", () => {
    const view = render(<RouteComponent />);

    fireEvent.click(view.getByRole("button", { name: "Editar" }));

    expect(view.getByTestId("fulfillment-mode").textContent).toBe(
      "ready_to_serve"
    );

    fireEvent.click(view.getByRole("button", { name: "Guardar producto" }));

    expect(mutationRecord.update).toHaveLength(1);
    expect(mutationRecord.update[0]).toMatchObject({
      fulfillmentMode: "ready_to_serve",
      id: "prod-1",
    });
  });
  it("requires a nonblank reason only when the product price changes", () => {
    const view = render(<RouteComponent />);
    fireEvent.click(view.getByRole("button", { name: "Editar" }));
    fireEvent.click(view.getByRole("button", { name: "Preparar creación" }));
    fireEvent.click(view.getByRole("button", { name: "Motivo vacío" }));
    fireEvent.click(view.getByRole("button", { name: "Guardar producto" }));
    expect(mutationRecord.update).toHaveLength(0);
    fireEvent.click(view.getByRole("button", { name: "Indicar motivo" }));
    fireEvent.click(view.getByRole("button", { name: "Guardar producto" }));
    expect(mutationRecord.update).toHaveLength(1);
    expect(mutationRecord.update[0]).toMatchObject({
      price: 1250,
      reason: "Nuevo menú",
    });
  });

  it("allows renaming without a price change or reason", () => {
    const view = render(<RouteComponent />);
    fireEvent.click(view.getByRole("button", { name: "Editar" }));
    fireEvent.click(view.getByRole("button", { name: "Renombrar" }));
    fireEvent.click(view.getByRole("button", { name: "Guardar producto" }));
    expect(mutationRecord.update).toHaveLength(1);
    expect(mutationRecord.update[0]).toMatchObject({
      name: "Nuevo nombre",
      price: 850,
    });
  });
});
