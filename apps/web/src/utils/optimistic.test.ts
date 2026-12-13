import { beforeEach, describe, expect, it } from "bun:test";

import { QueryClient } from "@tanstack/react-query";

import {
  createMultiKeyOptimisticHandlers,
  createOptimisticHandlers,
} from "./optimistic";

/**
 * Unit tests for optimistic.ts
 *
 * Uses a real QueryClient (no DOM, no React).
 * Tests cover: createOptimisticHandlers and createMultiKeyOptimisticHandlers.
 */

const TEST_KEY = ["test"] as const;
const TEST_KEY_2 = ["test2"] as const;

let queryClient: QueryClient;

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });
});

// ── createOptimisticHandlers ───────────────────────────────────────────────

describe("createOptimisticHandlers", () => {
  it("ESC-8: onMutate aplica el updater y retorna previousData", async () => {
    queryClient.setQueryData(TEST_KEY, ["a"]);

    const { onMutate } = createOptimisticHandlers<string[], undefined>({
      queryClient,
      queryKey: TEST_KEY,
      updater: (old, _vars) => [...old, "b"],
    });

    const context = await onMutate(undefined);

    expect(context.previousData).toEqual(["a"]);
    expect(queryClient.getQueryData<string[]>(TEST_KEY)).toEqual(["a", "b"]);
  });

  it("ESC-9: onError restaura el snapshot anterior", () => {
    queryClient.setQueryData(TEST_KEY, ["a", "b"]);

    const { onError } = createOptimisticHandlers<string[], undefined>({
      queryClient,
      queryKey: TEST_KEY,
      updater: (old, _vars) => old,
    });

    onError(new Error("fail"), undefined, { previousData: ["a"] });

    expect(queryClient.getQueryData<string[]>(TEST_KEY)).toEqual(["a"]);
  });

  it("ESC-10: onError con context undefined no modifica la caché ni lanza", () => {
    queryClient.setQueryData(TEST_KEY, ["a"]);

    const { onError } = createOptimisticHandlers<string[], undefined>({
      queryClient,
      queryKey: TEST_KEY,
      updater: (old, _vars) => old,
    });

    expect(() =>
      onError(new Error("fail"), undefined, undefined)
    ).not.toThrow();
    expect(queryClient.getQueryData<string[]>(TEST_KEY)).toEqual(["a"]);
  });

  it("ESC-11: onSettled invalida la query (la marca como stale)", () => {
    queryClient.setQueryData(TEST_KEY, ["a"]);

    const { onSettled } = createOptimisticHandlers<string[], undefined>({
      queryClient,
      queryKey: TEST_KEY,
      updater: (old, _vars) => old,
    });

    onSettled();

    const queryState = queryClient.getQueryState(TEST_KEY);
    // After invalidation the query becomes stale
    expect(queryState?.isInvalidated).toBe(true);
  });
});

// ── createMultiKeyOptimisticHandlers ──────────────────────────────────────

describe("createMultiKeyOptimisticHandlers", () => {
  it("ESC-12: onMutate captura snapshots de múltiples keys", async () => {
    queryClient.setQueryData(TEST_KEY, ["a"]);
    queryClient.setQueryData(TEST_KEY_2, ["x"]);

    const { onMutate } = createMultiKeyOptimisticHandlers<undefined>([
      {
        queryClient,
        queryKey: TEST_KEY,
        updater: (old) => [...(old as string[]), "b"],
      },
      {
        queryClient,
        queryKey: TEST_KEY_2,
        updater: (old) => [...(old as string[]), "y"],
      },
    ]);

    const context = await onMutate(undefined);

    expect(context.snapshots.get(JSON.stringify(TEST_KEY))).toEqual(["a"]);
    expect(context.snapshots.get(JSON.stringify(TEST_KEY_2))).toEqual(["x"]);
    expect(queryClient.getQueryData<string[]>(TEST_KEY)).toEqual(["a", "b"]);
    expect(queryClient.getQueryData<string[]>(TEST_KEY_2)).toEqual(["x", "y"]);
  });

  it("ESC-13: onError restaura todas las keys del snapshot", () => {
    queryClient.setQueryData(TEST_KEY, ["a", "b"]);
    queryClient.setQueryData(TEST_KEY_2, ["x", "y"]);

    const { onError } = createMultiKeyOptimisticHandlers<undefined>([
      {
        queryClient,
        queryKey: TEST_KEY,
        updater: (old) => old,
      },
      {
        queryClient,
        queryKey: TEST_KEY_2,
        updater: (old) => old,
      },
    ]);

    const snapshots = new Map<string, unknown>([
      [JSON.stringify(TEST_KEY), ["a"]],
      [JSON.stringify(TEST_KEY_2), ["x"]],
    ]);

    onError(new Error("fail"), undefined, { snapshots });

    expect(queryClient.getQueryData<string[]>(TEST_KEY)).toEqual(["a"]);
    expect(queryClient.getQueryData<string[]>(TEST_KEY_2)).toEqual(["x"]);
  });

  it("ESC-14: onError con context undefined hace early return sin lanzar", () => {
    queryClient.setQueryData(TEST_KEY, ["a"]);

    const { onError } = createMultiKeyOptimisticHandlers<undefined>([
      {
        queryClient,
        queryKey: TEST_KEY,
        updater: (old) => old,
      },
    ]);

    expect(() =>
      onError(new Error("fail"), undefined, undefined)
    ).not.toThrow();
    expect(queryClient.getQueryData<string[]>(TEST_KEY)).toEqual(["a"]);
  });
});
