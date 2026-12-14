import { expect, it, mock } from "bun:test";

const workerEnv = {
  TURSO_DATABASE_URL: "libsql://alina-example.aws-us-east-1.turso.io",
  TURSO_AUTH_TOKEN: "a-token",
  BETTER_AUTH_SECRET: "a-test-secret-that-is-at-least-32-characters",
  BETTER_AUTH_URL: "https://alina.example.workers.dev",
  CORS_ORIGIN: "https://alina.example.workers.dev",
};

mock.module("cloudflare:workers", () => ({ env: workerEnv }));

it("validates the Worker's env from cloudflare:workers", async () => {
  const { env } = await import("./server-worker");

  expect(env.TURSO_DATABASE_URL).toBe(workerEnv.TURSO_DATABASE_URL);
  expect(env.TURSO_AUTH_TOKEN).toBe(workerEnv.TURSO_AUTH_TOKEN);
  expect(env.BETTER_AUTH_URL).toBe(workerEnv.BETTER_AUTH_URL);
});
