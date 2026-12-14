import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { migrateDatabase } from "@alina/db/migrate";
import { $, Glob, sleep, spawn } from "bun";
import type { Subprocess } from "bun";

const e2e = process.argv.includes("--e2e");
const serve = process.argv.includes("--serve") || e2e;
const suites = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const baseURL = serve ? "http://localhost:3104" : "http://localhost:3001";
const root = path.resolve(import.meta.dir, "../../..");
const name = `alina-procedure-${randomUUID()}`;
const directory = await mkdtemp(`${tmpdir()}/alina-procedure-`);
const databaseFile = path.resolve(directory, "alina.db");
const readinessAttempts = 60;
const readinessDelayMs = 500;
let tursoDev: Subprocess | undefined;

const waitUntilReady = async (url: string, what: string) => {
  for (let attempt = 0; attempt < readinessAttempts; attempt += 1) {
    try {
      if ((await fetch(url)).ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    await sleep(readinessDelayMs);
  }
  throw new Error(`${what} did not become ready`);
};

const freePort = () => {
  const probe = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(null, { status: 204 }),
  });
  const { port } = probe;
  void probe.stop(true);
  return port;
};

// Browser runs use the same libSQL HTTP path as local development: a
// `turso dev` server whose database file lives in the temporary directory.
const startTursoDev = async () => {
  const port = freePort();
  tursoDev = spawn(
    ["turso", "dev", "--db-file", databaseFile, "--port", String(port)],
    { cwd: directory, stdout: "ignore", stderr: "inherit" }
  );
  const url = `http://127.0.0.1:${port}`;
  await waitUntilReady(`${url}/health`, "turso dev");
  return url;
};

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// `turso dev` runs the database as a child `sqld` and leaves it running when
// it is killed, so stop that child too and wait until it has exited.
const stopTursoDev = async (turso: Subprocess) => {
  const children = (await $`pgrep -P ${turso.pid}`.nothrow().text())
    .split("\n")
    .filter(Boolean)
    .map(Number);
  turso.kill();
  await turso.exited;
  for (const child of children) {
    if (isRunning(child)) {
      process.kill(child, "SIGTERM");
    }
  }
  for (let attempt = 0; attempt < readinessAttempts; attempt += 1) {
    if (!children.some(isRunning)) {
      return;
    }
    await sleep(readinessDelayMs);
  }
  throw new Error(`sqld did not stop (pid ${children.join(", ")})`);
};

const cleanup = async () => {
  try {
    if (tursoDev) {
      await stopTursoDev(tursoDev);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

const runBrowserSuite = async (env: Record<string, string>) => {
  await waitUntilReady(`${baseURL}/login`, "Disposable web server");
  const playwrightConfig = path.resolve(directory, "playwright.config.ts");
  await writeFile(
    playwrightConfig,
    `import base from ${JSON.stringify(path.resolve(root, "apps/web/playwright.config.ts"))};
export default { ...base, webServer: undefined, globalSetup: ${JSON.stringify(path.resolve(root, "apps/web/e2e/global-setup.ts"))}, testDir: ${JSON.stringify(path.resolve(root, "apps/web/e2e/specs"))}, projects: base.projects.map(p => p.name === 'setup' ? {...p, testDir: ${JSON.stringify(path.resolve(root, "apps/web/e2e/fixtures"))}} : p), use: {...base.use, baseURL: ${JSON.stringify(baseURL)}}, outputDir: ${JSON.stringify(path.resolve(directory, "test-results"))}, reporter: [['list']] };`
  );
  const tests = spawn(
    [
      "bun",
      path.resolve(root, "apps/web/node_modules/@playwright/test/cli.js"),
      "test",
      "--config",
      playwrightConfig,
      ...suites,
    ],
    {
      cwd: path.resolve(root, "apps/web"),
      env,
      stdout: "inherit",
      stderr: "inherit",
    }
  );
  return await tests.exited;
};

const runServer = async (env: Record<string, string>) => {
  const fixtures = spawn(
    ["bun", path.resolve(import.meta.dir, "browser-fixtures.ts")],
    { cwd: directory, env, stdout: "inherit", stderr: "inherit" }
  );
  if ((await fixtures.exited) !== 0) {
    throw new Error("Browser fixtures failed");
  }
  const server = spawn(
    [
      "bun",
      "run",
      "--cwd",
      path.resolve(root, "apps/web"),
      "dev",
      "--port",
      "3104",
      "--strictPort",
    ],
    { cwd: directory, env, stdout: "inherit", stderr: "inherit" }
  );
  process.on("SIGINT", () => server.kill());
  process.on("SIGTERM", () => server.kill());
  process.stdout.write(
    `Disposable browser verification: ${baseURL} (admin@alina.com / Alina.312)\n`
  );
  if (!e2e) {
    return await server.exited;
  }
  try {
    return await runBrowserSuite(env);
  } finally {
    server.kill();
    await server.exited;
  }
};

const runIntegrationSuites = async (env: Record<string, string>) => {
  const files = [
    ...new Glob("*.integration.ts").scanSync({
      cwd: import.meta.dir,
      absolute: true,
    }),
  ]
    .filter(
      (file) =>
        suites.length === 0 ||
        suites.some((suite) => path.basename(file).startsWith(suite))
    )
    .toSorted();
  const run = spawn(["bun", "test", ...files], {
    cwd: directory,
    env,
    stdout: "inherit",
    stderr: "inherit",
  });
  return await run.exited;
};

try {
  // Integration suites open the database file directly; nothing outside the
  // temporary directory is read or written, so runs are parallel-safe.
  const databaseURL = serve ? await startTursoDev() : `file:${databaseFile}`;
  await migrateDatabase(databaseURL);
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    TURSO_DATABASE_URL: databaseURL,
    // The dev server runs the Worker in workerd, which sees only the vars
    // Wrangler hands it; this hands it the variables set here.
    CLOUDFLARE_INCLUDE_PROCESS_ENV: "true",
    ALINA_PROCEDURE_TEST: name,
    BETTER_AUTH_SECRET: "disposable-test-secret-at-least-32-characters",
    BETTER_AUTH_URL: baseURL,
    CORS_ORIGIN: baseURL,
    VITE_SITE_URL: baseURL,
    NODE_ENV: "test",
    TZ: "UTC",
    ALINA_BROWSER_MODE: e2e ? "e2e" : "manual",
    ALINA_E2E_AUTH_DIR: path.resolve(directory, "auth"),
  };
  process.exitCode = serve
    ? await runServer(env)
    : await runIntegrationSuites(env);
} finally {
  await cleanup();
}
