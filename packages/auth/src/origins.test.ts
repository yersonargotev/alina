import { describe, expect, it } from "bun:test";

import {
  getBetterAuthAllowedHosts,
  getBetterAuthTrustedOrigins,
} from "./origins";

describe("getBetterAuthAllowedHosts", () => {
  it("adds local defaults and trims duplicates", () => {
    expect(
      getBetterAuthAllowedHosts(
        " alina.example.workers.dev, *.alina.example , alina.example.workers.dev "
      )
    ).toEqual([
      "localhost",
      "127.0.0.1",
      "alina.example.workers.dev",
      "*.alina.example",
    ]);
  });
});

describe("getBetterAuthTrustedOrigins", () => {
  it("includes canonical and local origins without duplicates", () => {
    expect(
      getBetterAuthTrustedOrigins(
        "https://alina.example.workers.dev",
        "https://staging.alina.example.workers.dev,http://localhost:3001"
      )
    ).toEqual([
      "https://alina.example.workers.dev",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:3001",
      "http://127.0.0.1:3001",
      "https://staging.alina.example.workers.dev",
    ]);
  });
});
