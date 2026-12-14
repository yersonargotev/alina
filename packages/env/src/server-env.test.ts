import { describe, expect, it } from "bun:test";

import { spawnSync } from "bun";

import { createServerEnv } from "./server-env";

const validEnv = {
  TURSO_DATABASE_URL: "http://127.0.0.1:8080",
  BETTER_AUTH_SECRET: "a-test-secret-that-is-at-least-32-characters",
  BETTER_AUTH_URL: "http://localhost:3001",
  CORS_ORIGIN: "http://localhost:3001",
};

describe("server env", () => {
  it("validates an injected env object", () => {
    const env = createServerEnv({ ...validEnv, BETTER_AUTH_ALLOWED_HOSTS: "" });

    expect(env.TURSO_DATABASE_URL).toBe(validEnv.TURSO_DATABASE_URL);
    expect(env.BETTER_AUTH_ALLOWED_HOSTS).toBeUndefined();
    expect(env.NODE_ENV).toBe("development");
  });

  it("leaves the Turso auth token optional for a local database", () => {
    expect(createServerEnv(validEnv).TURSO_AUTH_TOKEN).toBeUndefined();
    expect(
      createServerEnv({ ...validEnv, TURSO_AUTH_TOKEN: "" }).TURSO_AUTH_TOKEN
    ).toBeUndefined();
  });

  it("reads the Turso Cloud database URL and auth token", () => {
    const env = createServerEnv({
      ...validEnv,
      TURSO_DATABASE_URL: "libsql://alina-example.aws-us-east-1.turso.io",
      TURSO_AUTH_TOKEN: "a-token",
    });

    expect(env.TURSO_DATABASE_URL).toBe(
      "libsql://alina-example.aws-us-east-1.turso.io"
    );
    expect(env.TURSO_AUTH_TOKEN).toBe("a-token");
  });

  it("names the missing variable when an injected env object is incomplete", () => {
    const { TURSO_DATABASE_URL: _missing, ...incomplete } = validEnv;

    expect(() => createServerEnv(incomplete)).toThrow(
      /Invalid environment variables: TURSO_DATABASE_URL/
    );
  });

  it("names the missing variable when process.env is incomplete", () => {
    const { TURSO_DATABASE_URL: _missing, ...incomplete } = validEnv;
    const result = spawnSync(
      [process.execPath, "--no-env-file", `${import.meta.dir}/server.ts`],
      { env: { PATH: process.env.PATH ?? "", ...incomplete } }
    );

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toString()).toMatch(
      /Invalid environment variables: TURSO_DATABASE_URL/
    );
  });
});
