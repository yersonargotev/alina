import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import React from "react";

import { installJsdom } from "@/test/jsdom";

const noop = () => {
  // noop
};

const SETTING_KEY = ["settings", "get", "caja_can_manage_orders"] as const;
const SUMMARY_KEY = ["orders", "getDailySummary"] as const;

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
  for (const callback of callbacks) {
    callback();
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
  setQueryData(SETTING_KEY, {
    key: "caja_can_manage_orders",
    value: false,
  });
  setQueryData(SUMMARY_KEY, { totalSales: 0 });

  mock.module("@alina/realtime", () => ({
    useRealtimeTable: noop,
  }));

  mock.module("@/components/notification-bell", () => ({
    NotificationBell: () => <div>Bell</div>,
  }));

  mock.module("@/components/notification-provider", () => ({
    NotificationProvider: ({ children }: { children?: React.ReactNode }) => (
      <>{children}</>
    ),
  }));

  mock.module("@/components/theme-toggle", () => ({
    ThemeToggle: () => <div>Theme</div>,
  }));

  mock.module("@/lib/auth-client", () => ({
    authClient: {
      signOut: noop,
    },
  }));

  mock.module("@/lib/role-guard", () => ({
    createRoleGuard: () => noop,
  }));

  mock.module("@/lib/seo", () => ({
    getPrivatePageHead: () => ({ title: "Caja" }),
  }));

  mock.module("sonner", () => ({
    toast: {
      error: noop,
      success: noop,
    },
  }));

  mock.module("@/utils/trpc", () => ({
    useTRPC: () => ({
      orders: {
        getDailySummary: {
          queryOptions: () => ({ queryKey: SUMMARY_KEY }),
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
      onError?: (error: Error, payload: unknown, context: unknown) => void;
      onMutate?: (payload: unknown) => Promise<unknown> | unknown;
      onSuccess?: (
        data: { value: boolean },
        payload: unknown,
        context: unknown
      ) => void;
    }) => ({
      isPending: false,
      mutate: (payload: { value: boolean }) => {
        return Promise.resolve(options.onMutate?.(payload)).then((context) => {
          setTimeout(() => {
            if (mutationBehavior.updateSetting === "error") {
              options.onError?.(new Error("falló"), payload, context);
              return;
            }
            options.onSuccess?.({ value: payload.value }, payload, context);
          }, 0);
        });
      },
    }),
    useQuery: (options: { queryKey: readonly unknown[] }) => {
      const serializedKey = keyToString(options.queryKey);
      const data = React.useSyncExternalStore(
        (callback) => subscribe(serializedKey, callback),
        () => store.get(serializedKey),
        () => store.get(serializedKey)
      );
      return { data, isLoading: false };
    },
    useQueryClient: () => ({
      cancelQueries: async () => undefined,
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

  const routeModule = await import("./route");
  routeModule.Route.useRouteContext = (() => ({
    session: { user: { id: "user-1", name: "Ana" } },
  })) as typeof routeModule.Route.useRouteContext;
  RouteComponent = routeModule.Route.options.component as React.ComponentType;
});

afterEach(() => {
  cleanup();
  mock.restore();
});

const renderWithRouter = () => {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
  });
  const layoutRoute = createRoute({
    component: () => <RouteComponent />,
    getParentRoute: () => rootRoute,
    path: "caja",
  });
  const indexRoute = createRoute({
    component: () => <div>Child</div>,
    getParentRoute: () => layoutRoute,
    path: "child",
  });
  const router = createRouter({
    context: {},
    history: createMemoryHistory({ initialEntries: ["/caja/child"] }),
    routeTree: rootRoute.addChildren([layoutRoute.addChildren([indexRoute])]),
  });

  return render(<RouterProvider router={router} />);
};

const getToggleState = (element: HTMLElement): boolean => {
  if (element instanceof HTMLInputElement) {
    return element.checked;
  }

  return element.getAttribute("aria-checked") === "true";
};

describe("caja route toggle", () => {
  it("hace rollback visual del switch cuando falla la mutación", async () => {
    const view = renderWithRouter();
    const desktopSwitch = (await waitFor(() => {
      const element = view.container.querySelector("#caja-manage-toggle");
      if (!(element instanceof HTMLElement)) {
        throw new Error("switch not ready");
      }
      return element;
    })) as HTMLElement;

    expect(getToggleState(desktopSwitch)).toBe(false);

    fireEvent.click(desktopSwitch);

    await waitFor(() => {
      expect(getToggleState(desktopSwitch)).toBe(true);
    });

    await waitFor(() => {
      expect(getToggleState(desktopSwitch)).toBe(false);
    });
  });
});
