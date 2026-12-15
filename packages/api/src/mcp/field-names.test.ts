import { describe, expect, test } from "bun:test";

import { camelCaseKeys, snakeCaseKeys } from "./field-names";

describe("field names", () => {
  test("tool input reaches the API in camelCase, nested objects and arrays included", () => {
    expect(
      camelCaseKeys({
        operation_id: "op",
        lines: [{ product_id: "p", option_ids: ["o"], quantity: 2 }],
        customer: "Ana",
      })
    ).toEqual({
      operationId: "op",
      lines: [{ productId: "p", optionIds: ["o"], quantity: 2 }],
      customer: "Ana",
    });
  });

  test("API values reach agents in snake_case; values themselves are untouched", () => {
    const occurredAt = new Date("2032-01-01T00:00:00Z");
    expect(
      snakeCaseKeys({
        revisionId: "r",
        payment: { totalAmount: "1.00", events: [{ occurredAt }] },
        note: "keepThisValue",
      })
    ).toEqual({
      revision_id: "r",
      payment: { total_amount: "1.00", events: [{ occurred_at: occurredAt }] },
      note: "keepThisValue",
    });
  });
});
