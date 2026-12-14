import { beforeEach, describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";

let mockQueryResults: Record<string, unknown> = {};
let mockInsertValues: unknown[] = [];

const mockDb = {
  query: {
    storeSettings: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.storeSettingsFirst ?? null)
      ),
    },
  },
  insert: mock(() => ({
    values: mock((vals: unknown) => {
      mockInsertValues.push(vals);
      return {
        onConflictDoUpdate: mock(() => ({
          returning: mock(() =>
            Promise.resolve(mockQueryResults.insertReturning ?? [])
          ),
        })),
      };
    }),
  })),
};

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

mock.module("@alina/db", () => ({
  db: mockDb,
}));

mock.module("@alina/db/schema", () => ({
  storeSettings: {
    key: "storeSettings.key",
  },
}));

const { settingsRouter } = await import("./settings");
const { t } = await import("../index");

const createCaller = (role: string) =>
  t.createCallerFactory(t.router({ settings: settingsRouter }))({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);

beforeEach(() => {
  mockQueryResults = {};
  mockInsertValues = [];
});

describe("settings.get", () => {
  it("returns the key and value when the setting exists", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };

    const caller = createCaller("caja");
    const result = await caller.settings.get({
      key: "caja_can_manage_orders",
    });

    expect(result).toEqual({
      key: "caja_can_manage_orders",
      value: false,
    });
  });

  it("returns null when the setting does not exist", async () => {
    const caller = createCaller("admin");
    const result = await caller.settings.get({ key: "missing" });

    expect(result).toBeNull();
  });
});

describe("settings.update", () => {
  it("allows caja to update the setting and records updatedById", async () => {
    mockQueryResults.insertReturning = [
      {
        key: "caja_can_manage_orders",
        value: true,
        updatedAt: new Date("2026-04-04T00:00:00.000Z"),
        updatedById: "user-1",
      },
    ];

    const caller = createCaller("caja");
    const result = await caller.settings.update({
      key: "caja_can_manage_orders",
      value: true,
    });

    expect(result?.value).toBe(true);
    expect(result?.updatedById).toBe("user-1");
    expect(mockInsertValues[0]).toMatchObject({
      key: "caja_can_manage_orders",
      updatedById: "user-1",
      value: true,
    });
  });

  it("rejects mesera updating the setting", async () => {
    const caller = createCaller("mesera");

    await expect(
      caller.settings.update({
        key: "caja_can_manage_orders",
        value: true,
      })
    ).rejects.toBeInstanceOf(TRPCError);
  });
});
