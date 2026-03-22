import { describe, expect, it } from "bun:test";

import {
  getBetterAuthAllowedHosts,
  getBetterAuthTrustedOrigins,
} from "./origins";

describe("getBetterAuthAllowedHosts", () => {
  it("adds local defaults and trims duplicates", () => {
    expect(
      getBetterAuthAllowedHosts(
        " alinareposteria.vercel.app, *.vercel.app , alinareposteria.vercel.app "
      )
    ).toEqual([
      "localhost",
      "127.0.0.1",
      "alinareposteria.vercel.app",
      "*.vercel.app",
    ]);
  });
});

describe("getBetterAuthTrustedOrigins", () => {
  it("includes canonical and local origins without duplicates", () => {
    expect(
      getBetterAuthTrustedOrigins(
        "https://alinareposteria.vercel.app",
        "https://alinareposteria-git-main-yersons-projects-bc657f62.vercel.app,http://localhost:3001"
      )
    ).toEqual([
      "https://alinareposteria.vercel.app",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:3001",
      "http://127.0.0.1:3001",
      "https://alinareposteria-git-main-yersons-projects-bc657f62.vercel.app",
    ]);
  });
});
