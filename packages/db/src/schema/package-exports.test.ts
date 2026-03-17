import { describe, expect, it } from "bun:test";

describe("@pan-de-yuca/db schema exports", () => {
  it("exposes the schema barrel for workspace imports", async () => {
    const schema = await import("@pan-de-yuca/db/schema");

    expect(schema).toHaveProperty("user");
    expect(schema).toHaveProperty("category");
  });
});
