import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import React from "react";

import { installJsdom } from "@/test/jsdom";

const noop = () => {
  // noop
};

const ACTIVE_ORDERS_KEY = ["orders", "getActive"] as const;
const SETTING_KEY = ["settings", "get", "caja_can_manage_orders"] as const;

const keyToString = (key: readonly unknown[]) => JSON.stringify(key);
const store = new Map<string, unknown>();
const listeners = new Map<string, Set<() => void>>();
const mutationBehavior = { updateSetting: "error" as "error" | "success" };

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

beforeEach(async () => {
  installJsdom();
  store.clear();
  listeners.clear();
  mutationBehavior.updateSetting = "error";
  setQueryData(ACTIVE_ORDERS_KEY, []);
  setQueryData(SETTING_KEY, {
    key: "caja_can_manage_orders",
    value: false,
  });
  const actualTanStackRouter = await import("@tanstack/react-router");

  mock.module("@alina/realtime", () => ({
    useRealtimeTopic: noop,
  }));

  mock.module("sonner", () => ({
    toast: {
      error: noop,
      success: noop,
    },
  }));

  mock.module("@alina/ui/components/button", () => ({
    Button: ({ children, ...props }: React.ComponentProps<"button">) => (
      <button type="submit" {...props}>
        {children}
      </button>
    ),
  }));

  mock.module("@alina/ui/components/card", () => ({
    Card: ({ children }: { children?: React.ReactNode }) => (
      <div>{children}</div>
    ),
    CardContent: ({ children }: { children?: React.ReactNode }) => (
      <div>{children}</div>
    ),
    CardFooter: ({ children }: { children?: React.ReactNode }) => (
      <div>{children}</div>
    ),
    CardHeader: ({ children }: { children?: React.ReactNode }) => (
      <div>{children}</div>
    ),
    CardTitle: ({ children }: { children?: React.ReactNode }) => (
      <div>{children}</div>
    ),
  }));

  mock.module("@alina/ui/components/input", () => ({
    Input: (props: React.ComponentProps<"input">) => <input {...props} />,
  }));

  mock.module("@alina/ui/components/label", () => ({
    Label: ({ children, ...props }: React.ComponentProps<"div">) => (
      <div {...props}>{children}</div>
    ),
  }));

  mock.module("@alina/ui/components/skeletons/card-grid-skeleton", () => ({
    CardGridSkeleton: () => <div>Loading</div>,
  }));

  mock.module("@alina/ui/components/switch", () => ({
    Switch: ({
      checked = false,
      id,
      onCheckedChange,
    }: {
      checked?: boolean;
      id?: string;
      onCheckedChange?: (checked: boolean) => void;
    }) => (
      <input
        checked={checked}
        data-testid={id}
        id={id}
        onChange={(event) => onCheckedChange?.(event.target.checked)}
        type="checkbox"
      />
    ),
  }));

  mock.module("@tanstack/react-router", () => ({
    ...actualTanStackRouter,
    Link: ({
      activeOptions: _activeOptions,
      activeProps: _activeProps,
      children,
      to,
      ...props
    }: React.ComponentProps<"a"> & {
      activeOptions?: unknown;
      activeProps?: unknown;
      to?: string;
    }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
    createFileRoute: () => (options: object) => ({ options }),
  }));

  mock.module("@/utils/trpc", () => ({
    useTRPC: () => ({
      orders: {
        cancel: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "orders.cancel",
          }),
        },
        getActive: {
          queryKey: () => ACTIVE_ORDERS_KEY,
          queryOptions: () => ({ queryKey: ACTIVE_ORDERS_KEY }),
        },
        markDelivered: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "orders.markDelivered",
          }),
        },
        markItemsDelivered: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "orders.markItemsDelivered",
          }),
        },
        removeItem: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "orders.removeItem",
          }),
        },
        unmarkItemsDelivered: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "orders.unmarkItemsDelivered",
          }),
        },
      },
      settings: {
        get: {
          queryKey: () => SETTING_KEY,
          queryOptions: () => ({ queryKey: SETTING_KEY }),
        },
        update: {
          mutationOptions: (options: object) => ({
            ...options,
            __kind: "settings.update",
          }),
        },
      },
    }),
  }));

  mock.module("@tanstack/react-query", () => ({
    useMutation: (options: {
      __kind?: string;
      onError?: (error: Error, payload: unknown, context: unknown) => void;
      onMutate?: (payload: unknown) => Promise<unknown> | unknown;
      onSuccess?: (
        data?: { value: boolean },
        payload?: unknown,
        context?: unknown
      ) => void;
    }) => ({
      isPending: false,
      mutate: async (payload: { value?: boolean }) => {
        if (options.__kind !== "settings.update") {
          options.onSuccess?.({ value: true }, payload, undefined);
          return;
        }

        const context = await options.onMutate?.(payload);
        setTimeout(() => {
          if (mutationBehavior.updateSetting === "error") {
            options.onError?.(new Error("falló"), payload, context);
            return;
          }
          options.onSuccess?.(
            { value: payload.value ?? false },
            payload,
            context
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
      invalidateQueries: noop,
      setQueryData: (
        queryKey: readonly unknown[],
        updater: unknown | ((previous: unknown) => unknown)
      ) => {
        const serializedKey = keyToString(queryKey);
        const previous = store.get(serializedKey);
        const nextValue =
          typeof updater === "function"
            ? (updater as (previous: unknown) => unknown)(previous)
            : updater;
        store.set(serializedKey, nextValue);
        notify(serializedKey);
        return nextValue;
      },
    }),
  }));

  const route = await import("./ordenes");
  RouteComponent = route.Route.options.component as React.ComponentType;
});

afterEach(() => {
  cleanup();
  mock.restore();
});

describe("admin órdenes toggle", () => {
  it("hace rollback visual del switch cuando falla la mutación", async () => {
    const view = render(<RouteComponent />);
    const toggle = view.getByTestId(
      "admin-caja-manage-toggle"
    ) as HTMLInputElement;

    expect(toggle.checked).toBe(false);

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(toggle.checked).toBe(true);
    });

    await waitFor(() => {
      expect(toggle.checked).toBe(false);
    });
  });
});
