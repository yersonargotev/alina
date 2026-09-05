import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { JSDOM } from "jsdom";
import React from "react";

const noop = () => {
  // noop
};

const keyToString = (key: readonly unknown[]) => JSON.stringify(key);
const CURRENT_KEY = ["cashShifts", "getCurrent"] as const;
const HISTORY_KEY = ["cashShifts", "getHistory", { limit: 20 }] as const;
const OPENING_CASH_LABEL = /Fondo inicial/;
const COUNTED_CASH_LABEL = /Conteo de efectivo/;
const SHORTAGE_AMOUNT_TEXT = /\$30\.00/;

const store = new Map<string, unknown>();
const listeners = new Map<string, Set<() => void>>();
const invalidateCalls: string[] = [];
const mutateCalls: Array<{ kind: string; payload: unknown }> = [];

type MutationKind = "open" | "close";
const mutationBehaviors: Record<MutationKind, "error" | "success"> = {
  open: "success",
  close: "success",
};
const closeSuccessPayload = { difference: 0, kind: "exact" };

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
  for (const callback of callbacks) {
    callback();
  }
};

const setQueryData = (key: readonly unknown[], value: unknown) => {
  const serializedKey = keyToString(key);
  store.set(serializedKey, value);
  notify(serializedKey);
};

const assignDomGlobals = (window: Window) => {
  globalThis.window = window as typeof globalThis.window;
  globalThis.document = window.document;
  globalThis.navigator = window.navigator;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.HTMLInputElement = window.HTMLInputElement;
  globalThis.Element = window.Element;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.MouseEvent = window.MouseEvent;
  globalThis.KeyboardEvent = window.KeyboardEvent;
  globalThis.FocusEvent = window.FocusEvent;
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  globalThis.MutationObserver = window.MutationObserver;
};

const openShiftPayload = {
  shift: {
    id: "shift-1",
    openedAt: "2026-09-04T14:00:00.000Z",
    openedById: "user-1",
    openedBy: { name: "Ana" },
    openingCash: 10_000,
    notes: null,
  },
  summary: {
    cardSales: 8000,
    cashSales: 5000,
    expectedCash: 15_000,
    orderCount: 2,
    transferSales: 0,
  },
};

beforeEach(async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  assignDomGlobals(dom.window);
  store.clear();
  listeners.clear();
  invalidateCalls.length = 0;
  mutateCalls.length = 0;
  mutationBehaviors.open = "success";
  mutationBehaviors.close = "success";
  closeSuccessPayload.difference = 0;
  closeSuccessPayload.kind = "exact";
  setQueryData(CURRENT_KEY, null);
  setQueryData(HISTORY_KEY, []);

  mock.module("@alina/realtime", () => ({
    useRealtimeTable: noop,
  }));

  mock.module("sonner", () => ({
    toast: {
      error: noop,
      success: noop,
      warning: noop,
    },
  }));

  mock.module("@/utils/trpc", () => ({
    useTRPC: () => ({
      cashShifts: {
        getCurrent: {
          queryKey: () => CURRENT_KEY,
          queryOptions: () => ({ queryKey: CURRENT_KEY }),
        },
        getHistory: {
          queryKey: () => HISTORY_KEY,
          queryOptions: () => ({ queryKey: HISTORY_KEY }),
        },
        open: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "open",
          }),
        },
        close: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "close",
          }),
        },
      },
    }),
  }));

  mock.module("@tanstack/react-query", () => ({
    useMutation: (options: {
      __kind?: MutationKind;
      onError?: (error: Error, payload: unknown, context: unknown) => void;
      onSuccess?: (data: unknown, payload: unknown, context: unknown) => void;
    }) => ({
      isPending: false,
      mutate: (payload: unknown) => {
        const kind = options.__kind ?? "open";
        mutateCalls.push({ kind, payload });
        setTimeout(() => {
          if (mutationBehaviors[kind] === "error") {
            options.onError?.(new Error("falló"), payload, undefined);
            return;
          }
          options.onSuccess?.(
            kind === "close" ? closeSuccessPayload : { id: "shift-1" },
            payload,
            undefined
          );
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
      return { data, error: null, isLoading: false };
    },
    useQueryClient: () => ({
      invalidateQueries: (options: { queryKey: readonly unknown[] }) => {
        invalidateCalls.push(keyToString(options.queryKey));
      },
    }),
  }));

  const routeModule = await import("./cierre");
  RouteComponent = routeModule.Route.options.component as React.ComponentType;
});

afterEach(() => {
  cleanup();
  mock.restore();
});

describe("caja cierre", () => {
  it("muestra el formulario de apertura sin turno abierto", async () => {
    const view = render(<RouteComponent />);

    await waitFor(() => {
      expect(view.getByRole("button", { name: "Abrir turno" })).toBeTruthy();
    });
    expect(view.getByLabelText(OPENING_CASH_LABEL)).toBeTruthy();
  });

  it("abre un turno con el fondo capturado", async () => {
    const view = render(<RouteComponent />);

    await waitFor(() => {
      expect(view.getByLabelText(OPENING_CASH_LABEL)).toBeTruthy();
    });
    const input = view.getByLabelText(OPENING_CASH_LABEL) as HTMLInputElement;
    input.value = "100";

    fireEvent.click(view.getByRole("button", { name: "Abrir turno" }));

    await waitFor(() => {
      expect(
        mutateCalls.some(
          (call) =>
            call.kind === "open" &&
            (call.payload as { openingCash: number }).openingCash === 10_000
        )
      ).toBe(true);
    });
  });

  it("no abre el turno con un fondo inválido", async () => {
    const view = render(<RouteComponent />);

    await waitFor(() => {
      expect(view.getByLabelText(OPENING_CASH_LABEL)).toBeTruthy();
    });
    const input = view.getByLabelText(OPENING_CASH_LABEL) as HTMLInputElement;
    input.value = "abc";

    fireEvent.click(view.getByRole("button", { name: "Abrir turno" }));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mutateCalls).toHaveLength(0);
  });

  it("muestra el esperado en vivo con turno abierto", async () => {
    setQueryData(CURRENT_KEY, openShiftPayload);
    const view = render(<RouteComponent />);

    await waitFor(() => {
      expect(view.getByText("Efectivo esperado en caja")).toBeTruthy();
    });
    expect(view.getByText("$150.00")).toBeTruthy();
  });

  it("cierra el turno con el conteo capturado", async () => {
    setQueryData(CURRENT_KEY, openShiftPayload);
    const view = render(<RouteComponent />);

    await waitFor(() => {
      expect(view.getByLabelText(COUNTED_CASH_LABEL)).toBeTruthy();
    });
    const input = view.getByLabelText(COUNTED_CASH_LABEL) as HTMLInputElement;
    input.value = "160";

    fireEvent.click(view.getByRole("button", { name: "Cerrar turno" }));

    await waitFor(() => {
      expect(
        mutateCalls.some(
          (call) =>
            call.kind === "close" &&
            (call.payload as { closingCash: number }).closingCash === 16_000
        )
      ).toBe(true);
    });
  });

  it("no cierra el turno con un conteo inválido", async () => {
    setQueryData(CURRENT_KEY, openShiftPayload);
    const view = render(<RouteComponent />);

    await waitFor(() => {
      expect(view.getByLabelText(COUNTED_CASH_LABEL)).toBeTruthy();
    });
    const input = view.getByLabelText(COUNTED_CASH_LABEL) as HTMLInputElement;
    input.value = "xyz";

    fireEvent.click(view.getByRole("button", { name: "Cerrar turno" }));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mutateCalls).toHaveLength(0);
  });

  it("lista el historial con diferencias", async () => {
    setQueryData(HISTORY_KEY, [
      {
        difference: -3000,
        kind: "shortage",
        shift: {
          id: "shift-0",
          openedAt: "2026-09-03T14:00:00.000Z",
          openedBy: { name: "Ana" },
          closedAt: "2026-09-03T22:00:00.000Z",
          closedBy: { name: "Luis" },
          closingCash: 12_000,
          expectedCash: 15_000,
          cashSales: 5000,
          orderCount: 1,
        },
      },
    ]);
    const view = render(<RouteComponent />);

    await waitFor(() => {
      expect(view.getByText("Historial de cierres")).toBeTruthy();
    });
    expect(view.getByText(SHORTAGE_AMOUNT_TEXT)).toBeTruthy();
  });
});
