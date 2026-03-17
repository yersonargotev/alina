import { describe, expect, it } from "bun:test";

import {
  getBetterAuthAllowedHosts,
  getBetterAuthTrustedOrigins,
} from "./origins";

describe("getBetterAuthAllowedHosts", () => {
  it("adds local defaults and trims duplicates", () => {
    expect(
      getBetterAuthAllowedHosts(
        " pan-de-yuca.vercel.app, *.vercel.app , pan-de-yuca.vercel.app "
      )
    ).toEqual([
      "localhost",
      "127.0.0.1",
      "pan-de-yuca.vercel.app",
      "*.vercel.app",
    ]);
  });
});

describe("getBetterAuthTrustedOrigins", () => {
  it("includes canonical and local origins without duplicates", () => {
    expect(
      getBetterAuthTrustedOrigins(
        "https://pan-de-yuca.vercel.app",
        "https://pan-de-yuca-git-main-yersons-projects-bc657f62.vercel.app,http://localhost:3001"
      )
    ).toEqual([
      "https://pan-de-yuca.vercel.app",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:3001",
      "http://127.0.0.1:3001",
      "https://pan-de-yuca-git-main-yersons-projects-bc657f62.vercel.app",
    ]);
  });
});
