import { beforeEach, describe, expect, it, mock } from "bun:test";
import { TRPCError } from "@trpc/server";

/**
 * Unit tests for orders/helpers.ts
 *
 * Mocks @alina/db and @alina/db/schema to avoid a real database.
 * Tests cover: validateSelectedModifiers, validateGroupConstraints, getTableLabel,
 * validateModifiersAndComputePrices, insertModifiersAndDecrementStock.
 */

// ── Mock state ─────────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};
let mockUpdateValues: unknown[] = [];
let mockInsertValues: unknown[] = [];

const createMockTx = () => ({
  insert: mock(() => ({
    values: mock((vals: unknown) => {
      mockInsertValues.push(vals);
      return Promise.resolve([]);
    }),
  })),
  update: mock(() => ({
    set: mock((vals: unknown) => {
      mockUpdateValues.push(vals);
      return {
        where: mock(() => ({
          returning: mock(async () => mockQueryResults.updateReturning ?? []),
        })),
      };
    }),
  })),
});

const mockDb = {
  query: {
    modifierGroup: {
      findMany: mock(async () => mockQueryResults.modifierGroupMany ?? []),
    },
  },
};

mock.module("@alina/db", () => ({ db: mockDb }));

mock.module("@alina/db/schema", () => ({
  modifierGroup: {
    id: "modifierGroup.id",
    productId: "modifierGroup.productId",
  },
  orderItemModifier: {
    id: "orderItemModifier.id",
    orderItemId: "orderItemModifier.orderItemId",
  },
  product: {
    id: "product.id",
    isAvailable: "product.isAvailable",
    stockCount: "product.stockCount",
  },
}));

// ── Import after mocks ─────────────────────────────────────────────────────

const {
  getTableLabel,
  insertModifiersAndDecrementStock,
  validateGroupConstraints,
  validateModifiersAndComputePrices,
  validateSelectedModifiers,
} = await import("./helpers");

// ── beforeEach ─────────────────────────────────────────────────────────────

beforeEach(() => {
  mockQueryResults = {};
  mockUpdateValues = [];
  mockInsertValues = [];
});

// ── validateSelectedModifiers ──────────────────────────────────────────────

describe("validateSelectedModifiers", () => {
  it("ESC-1: acepta modificadores válidos del producto", () => {
    const modifierMap = new Map([
      [
        "mod-A",
        {
          id: "mod-A",
          name: "Extra queso",
          groupId: "group-1",
          isAvailable: true,
          priceDelta: 0,
        },
      ],
    ]);
    const groups = [
      {
        id: "group-1",
        productId: "prod-1",
        name: "Extras",
        isActive: true,
        minSelect: 0,
        maxSelect: 5,
        modifiers: [],
      },
    ];

    expect(() =>
      validateSelectedModifiers(
        ["mod-A"],
        "prod-1",
        "Hamburguesa",
        modifierMap as never,
        groups as never
      )
    ).not.toThrow();
  });

  it("ESC-2: lanza TRPCError cuando el modificador no existe", () => {
    const modifierMap = new Map();
    const groups: never[] = [];

    expect(() =>
      validateSelectedModifiers(
        ["mod-unknown"],
        "prod-1",
        "Hamburguesa",
        modifierMap,
        groups
      )
    ).toThrow(TRPCError);

    try {
      validateSelectedModifiers(
        ["mod-unknown"],
        "prod-1",
        "Hamburguesa",
        modifierMap,
        groups
      );
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("mod-unknown");
    }
  });

  it("ESC-3: lanza TRPCError cuando el modificador pertenece a otro producto", () => {
    const modifierMap = new Map([
      [
        "mod-B",
        {
          id: "mod-B",
          name: "Extra bacon",
          groupId: "group-2",
          isAvailable: true,
          priceDelta: 0,
        },
      ],
    ]);
    // group-2 belongs to prod-2, not prod-1
    const groups = [
      {
        id: "group-2",
        productId: "prod-2",
        name: "Extras",
        isActive: true,
        minSelect: 0,
        maxSelect: 5,
        modifiers: [],
      },
    ];

    try {
      validateSelectedModifiers(
        ["mod-B"],
        "prod-1",
        "Hamburguesa",
        modifierMap as never,
        groups as never
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("ESC-4: lanza TRPCError cuando el modificador no está disponible", () => {
    const modifierMap = new Map([
      [
        "mod-C",
        {
          id: "mod-C",
          name: "Sin gluten",
          groupId: "group-1",
          isAvailable: false,
          priceDelta: 0,
        },
      ],
    ]);
    const groups = [
      {
        id: "group-1",
        productId: "prod-1",
        name: "Opciones",
        isActive: true,
        minSelect: 0,
        maxSelect: 5,
        modifiers: [],
      },
    ];

    try {
      validateSelectedModifiers(
        ["mod-C"],
        "prod-1",
        "Pan",
        modifierMap as never,
        groups as never
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("Sin gluten");
    }
  });
});

// ── validateGroupConstraints ───────────────────────────────────────────────

describe("validateGroupConstraints", () => {
  it("lanza TRPCError cuando minSelect no se cumple", () => {
    const modifierMap = new Map([
      [
        "mod-1",
        {
          id: "mod-1",
          name: "Opción 1",
          groupId: "group-1",
          isAvailable: true,
          priceDelta: 0,
        },
      ],
    ]);
    const groups = [
      {
        id: "group-1",
        productId: "prod-1",
        name: "Tamaño",
        isActive: true,
        minSelect: 2,
        maxSelect: 3,
        modifiers: [],
      },
    ];

    try {
      validateGroupConstraints(
        ["mod-1"],
        groups as never,
        modifierMap as never
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("Tamaño");
    }
  });

  it("lanza TRPCError cuando maxSelect se excede", () => {
    const modifierMap = new Map([
      [
        "mod-1",
        {
          id: "mod-1",
          name: "Opción 1",
          groupId: "group-1",
          isAvailable: true,
          priceDelta: 0,
        },
      ],
      [
        "mod-2",
        {
          id: "mod-2",
          name: "Opción 2",
          groupId: "group-1",
          isAvailable: true,
          priceDelta: 0,
        },
      ],
    ]);
    const groups = [
      {
        id: "group-1",
        productId: "prod-1",
        name: "Bebida",
        isActive: true,
        minSelect: 0,
        maxSelect: 1,
        modifiers: [],
      },
    ];

    try {
      validateGroupConstraints(
        ["mod-1", "mod-2"],
        groups as never,
        modifierMap as never
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("acepta selección dentro de los límites", () => {
    const modifierMap = new Map([
      [
        "mod-1",
        {
          id: "mod-1",
          name: "Opción 1",
          groupId: "group-1",
          isAvailable: true,
          priceDelta: 0,
        },
      ],
    ]);
    const groups = [
      {
        id: "group-1",
        productId: "prod-1",
        name: "Tamaño",
        isActive: true,
        minSelect: 1,
        maxSelect: 2,
        modifiers: [],
      },
    ];

    expect(() =>
      validateGroupConstraints(["mod-1"], groups as never, modifierMap as never)
    ).not.toThrow();
  });

  it("ignora grupos inactivos aunque no se cumpla minSelect", () => {
    const modifierMap = new Map();
    const groups = [
      {
        id: "group-1",
        productId: "prod-1",
        name: "Extras",
        isActive: false,
        minSelect: 2,
        maxSelect: 5,
        modifiers: [],
      },
    ];

    expect(() =>
      validateGroupConstraints([], groups as never, modifierMap)
    ).not.toThrow();
  });
});

// ── getTableLabel ──────────────────────────────────────────────────────────

describe("getTableLabel", () => {
  it("retorna el label explícito cuando se provee", () => {
    const result = getTableLabel({ label: "VIP 1", number: 5 });
    expect(result).toBe("VIP 1");
  });

  it("retorna 'Mesa N' cuando hay number pero no label", () => {
    const result = getTableLabel({ number: 3 });
    expect(result).toBe("Mesa 3");
  });

  it("retorna 'Mesa' cuando no se provee objeto de mesa", () => {
    const result = getTableLabel();
    expect(result).toBe("Mesa");
  });

  it("retorna 'Mesa' cuando label es null y no hay number", () => {
    const result = getTableLabel({ label: null });
    expect(result).toBe("Mesa");
  });
});

// ── validateModifiersAndComputePrices ──────────────────────────────────────

describe("validateModifiersAndComputePrices", () => {
  it("ESC-5: retorna precio base cuando no hay modificadores", async () => {
    mockQueryResults.modifierGroupMany = [];

    const productMap = new Map([
      [
        "prod-1",
        {
          id: "prod-1",
          name: "Café",
          price: 5000,
          isAvailable: true,
          stockCount: null,
        },
      ],
    ]);

    const result = await validateModifiersAndComputePrices(
      [{ productId: "prod-1", modifiers: [] }],
      productMap as never
    );

    expect(result.itemPrices).toEqual([5000]);
  });

  it("ESC-5: acumula priceDelta de los modificadores seleccionados", async () => {
    mockQueryResults.modifierGroupMany = [
      {
        id: "group-1",
        productId: "prod-1",
        name: "Extras",
        isActive: true,
        minSelect: 0,
        maxSelect: 5,
        modifiers: [
          {
            id: "mod-1",
            name: "Extra queso",
            groupId: "group-1",
            isAvailable: true,
            priceDelta: 5,
          },
        ],
      },
    ];

    const productMap = new Map([
      [
        "prod-1",
        {
          id: "prod-1",
          name: "Hamburguesa",
          price: 10,
          isAvailable: true,
          stockCount: null,
        },
      ],
    ]);

    const result = await validateModifiersAndComputePrices(
      [{ productId: "prod-1", modifiers: [{ modifierId: "mod-1" }] }],
      productMap as never
    );

    expect(result.itemPrices).toEqual([15]);
  });
});

// ── insertModifiersAndDecrementStock ───────────────────────────────────────

describe("insertModifiersAndDecrementStock", () => {
  it("ESC-6: decrementa stock exitosamente", async () => {
    mockQueryResults.updateReturning = [{ id: "prod-1", stockCount: 4 }];

    const tx = createMockTx();
    const productMap = new Map([
      [
        "prod-1",
        {
          id: "prod-1",
          name: "Tamal",
          price: 3000,
          isAvailable: true,
          stockCount: 5,
        },
      ],
    ]);
    const modifierMap = new Map();

    await insertModifiersAndDecrementStock(
      tx as never,
      [{ productId: "prod-1", quantity: 1 }],
      [{ id: "order-item-1" }],
      modifierMap,
      productMap as never
    );

    // The update should have been called for stock decrement
    expect(mockUpdateValues.length).toBeGreaterThan(0);
  });

  it("ESC-7: auto-deshabilita el producto cuando stockCount llega a 0", async () => {
    // First update: returns stockCount = 0 (triggers auto-disable)
    // Second update: disables the product
    let updateCallCount = 0;
    const tx = createMockTx();

    // Override update mock to return stockCount=0 on first call
    tx.update.mockImplementation(() => ({
      set: mock((vals: unknown) => {
        mockUpdateValues.push(vals);
        updateCallCount++;
        return {
          where: mock(() => ({
            returning: mock(() => {
              if (updateCallCount === 1) {
                // First update: stock decrement result
                return Promise.resolve([{ id: "prod-1", stockCount: 0 }]);
              }
              // Second update: auto-disable
              return Promise.resolve([{ id: "prod-1", stockCount: 0 }]);
            }),
          })),
        };
      }),
    }));

    const productMap = new Map([
      [
        "prod-1",
        {
          id: "prod-1",
          name: "Último tamal",
          price: 3000,
          isAvailable: true,
          stockCount: 1,
        },
      ],
    ]);
    const modifierMap = new Map();

    await insertModifiersAndDecrementStock(
      tx as never,
      [{ productId: "prod-1", quantity: 1 }],
      [{ id: "order-item-1" }],
      modifierMap,
      productMap as never
    );

    // Should have called update twice: stock decrement + auto-disable
    expect(mockUpdateValues.length).toBe(2);
    // The second update should set isAvailable = false
    const disableUpdate = mockUpdateValues.find(
      (v) =>
        (v as Record<string, unknown>).isAvailable === false ||
        (v as Record<string, unknown>).isAvailable === "false"
    );
    expect(disableUpdate).toBeDefined();
  });

  it("ESC-8 / stock insuficiente: lanza TRPCError BAD_REQUEST", async () => {
    mockQueryResults.updateReturning = [];

    const tx = createMockTx();
    const productMap = new Map([
      [
        "prod-1",
        {
          id: "prod-1",
          name: "Tamal agotado",
          price: 3000,
          isAvailable: false,
          stockCount: 0,
        },
      ],
    ]);
    const modifierMap = new Map();

    try {
      await insertModifiersAndDecrementStock(
        tx as never,
        [{ productId: "prod-1", quantity: 1 }],
        [{ id: "order-item-1" }],
        modifierMap,
        productMap as never
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("Tamal agotado");
    }
  });
});
