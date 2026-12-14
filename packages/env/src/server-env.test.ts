import { describe, expect, it } from "bun:test";

import { spawnSync } from "bun";

import { createServerEnv } from "./server-env";

const validEnv = {
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5432/alina",
  BETTER_AUTH_SECRET: "a-test-secret-that-is-at-least-32-characters",
  BETTER_AUTH_URL: "http://localhost:3001",
  CORS_ORIGIN: "http://localhost:3001",
};

describe("server env", () => {
  it("validates an injected env object", () => {
    const env = createServerEnv({ ...validEnv, BETTER_AUTH_ALLOWED_HOSTS: "" });

    expect(env.DATABASE_URL).toBe(validEnv.DATABASE_URL);
    expect(env.BETTER_AUTH_ALLOWED_HOSTS).toBeUndefined();
    expect(env.NODE_ENV).toBe("development");
  });

  it("names the missing variable when an injected env object is incomplete", () => {
    const { DATABASE_URL: _missing, ...incomplete } = validEnv;

    expect(() => createServerEnv(incomplete)).toThrow(
      /Invalid environment variables: DATABASE_URL/
    );
  });

  it("names the missing variable when process.env is incomplete", () => {
    const { DATABASE_URL: _missing, ...incomplete } = validEnv;
    const result = spawnSync(
      [process.execPath, "--no-env-file", `${import.meta.dir}/server.ts`],
      { env: { PATH: process.env.PATH ?? "", ...incomplete } }
    );

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toString()).toMatch(
      /Invalid environment variables: DATABASE_URL/
    );
  });
});
