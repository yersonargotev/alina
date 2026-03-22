import { describe, expect, it } from "bun:test";

describe("@alina/db schema exports", () => {
  it("exposes the schema barrel for workspace imports", async () => {
    const schema = await import("@alina/db/schema");

    expect(schema).toHaveProperty("user");
    expect(schema).toHaveProperty("category");
  });
});
