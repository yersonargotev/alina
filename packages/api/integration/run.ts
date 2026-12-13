import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Glob, sleep, spawn, spawnSync } from "bun";
import { z } from "zod";

const e2e = process.argv.includes("--e2e");
const serve = process.argv.includes("--serve") || e2e;
const baseURL = serve ? "http://localhost:3104" : "http://localhost:3001";
const root = path.resolve(import.meta.dir, "../../..");
const name = `alina-procedure-${randomUUID()}`;
const directory = await mkdtemp(`${tmpdir()}/alina-procedure-`);
const database = "alina_disposable_test";
const password = randomUUID();
let containerId: string | undefined;

async function command(args: string[], env?: Record<string, string>) {
  const result = spawn(args, {
    cwd: directory,
    env: env ?? process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(result.stdout).text(),
    new Response(result.stderr).text(),
    result.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`${args[0]} failed: ${stderr}`);
  }
  return stdout.trim();
}

async function cleanup() {
  if (containerId) {
    const label = await command([
      "docker",
      "inspect",
      "--format",
      '{{ index .Config.Labels "alina.procedure-test" }}',
      containerId,
    ]);
    if (label !== name) {
      throw new Error(
        "Refusing cleanup: disposable container identity did not match"
      );
    }
    await command(["docker", "stop", containerId]);
  }
  await rm(directory, { recursive: true, force: true });
}

try {
  containerId = await command([
    "docker",
    "run",
    "--detach",
    "--rm",
    "--name",
    name,
    "--label",
    `alina.procedure-test=${name}`,
    "-e",
    `POSTGRES_PASSWORD=${password}`,
    "-e",
    `POSTGRES_DB=${database}`,
    "-p",
    "127.0.0.1::5432",
    "postgres:17-alpine",
  ]);
  const [inspect] = z
    .array(
      z.object({
        Config: z.object({ Labels: z.record(z.string(), z.string()) }),
        NetworkSettings: z.object({
          Ports: z.object({
            "5432/tcp": z
              .array(
                z.object({
                  HostIp: z.string(),
                  HostPort: z.string().regex(/^\d+$/),
                })
              )
              .nonempty(),
          }),
        }),
      })
    )
    .nonempty()
    .parse(JSON.parse(await command(["docker", "inspect", containerId])));
  if (!inspect) {
    throw new Error("Disposable container inspection was empty");
  }
  const [binding] = inspect.NetworkSettings.Ports["5432/tcp"];
  if (
    !binding ||
    inspect.Config.Labels["alina.procedure-test"] !== name ||
    binding.HostIp !== "127.0.0.1"
  ) {
    throw new Error(
      "Refusing setup: disposable container identity did not match"
    );
  }
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const result = spawnSync([
      "docker",
      "exec",
      containerId,
      "pg_isready",
      // The image starts a temporary socket-only server during initialization.
      // TCP readiness identifies the final server after that bootstrap restarts.
      "-h",
      "127.0.0.1",
      "-U",
      "postgres",
      "-d",
      database,
    ]);
    if (result.exitCode === 0) {
      ready = true;
      break;
    }
    await sleep(500);
  }
  if (!ready) {
    throw new Error("Disposable PostgreSQL did not become ready");
  }
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    DATABASE_URL: `postgresql://postgres:${password}@127.0.0.1:${binding.HostPort}/${database}`,
    ALINA_PROCEDURE_TEST: name,
    BETTER_AUTH_SECRET: "disposable-test-secret-at-least-32-characters",
    BETTER_AUTH_URL: baseURL,
    CORS_ORIGIN: baseURL,
    VITE_SITE_URL: baseURL,
    VITE_SUPABASE_URL: "http://127.0.0.1:54321",
    VITE_SUPABASE_ANON_KEY: "disposable-verification",
    NODE_ENV: "test",
    TZ: "UTC",
    ALINA_BROWSER_MODE: e2e ? "e2e" : "manual",
    ALINA_E2E_AUTH_DIR: path.resolve(directory, "auth"),
  };
  const config = path.resolve(directory, "drizzle.config.ts");
  await writeFile(
    config,
    `export default ${JSON.stringify({
      schema: path.resolve(root, "packages/db/src/schema/!(*.test).ts"),
      dialect: "postgresql",
      dbCredentials: { url: env.DATABASE_URL },
    })};`
  );
  await command(
    [
      "bun",
      path.resolve(root, "packages/db/node_modules/drizzle-kit/bin.cjs"),
      "push",
      `--config=${config}`,
      "--force",
    ],
    env
  );
  // Rehearse the actual deployment DDL from empty inventory tables, then its retry,
  // inside the already verified disposable container before any fixtures are created.
  const inventoryMigrations = [
    "0007_stock_receipts.sql",
    "0008_stock_removals.sql",
    "0009_direct_stock.sql",
    "0010_stock_corrections.sql",
    "0011_recipes.sql",
    "0012_production.sql",
    "0013_encargos.sql",
    "0014_recipe_service.sql",
    "0015_portions.sql",
    "0016_encargo_payments.sql",
    "0017_encargo_schedule.sql",
    "0018_encargo_refunds.sql",
    "0019_encargo_revisions.sql",
    "0020_encargo_prepared_disposition.sql",
    "0021_encargo_handover.sql",
    "0022_inventory_cutover.sql",
  ].map(
    async (file) =>
      await readFile(
        path.resolve(root, "packages/db/src/migrations", file),
        "utf-8"
      )
  );
  const inventoryMigration = (await Promise.all(inventoryMigrations)).join(
    "\n"
  );
  await command([
    "docker",
    "exec",
    containerId,
    "psql",
    "-U",
    "postgres",
    "-d",
    database,
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    "DROP TABLE inventory_cutover_event, encargo_handover_event, encargo_disposition, encargo_payment, encargo_refund_authorization, encargo_requirement, encargo_agreement_line, encargo_agreement_revision, encargo, portion_conversion_output, portion_conversion_policy, portion_conversion, production_output, production_input, production, order_item_recipe, recipe_revision_option_effect, recipe_revision_component, recipe, recipe_revision, stock_movement, stock_correction, stock_reservation, product_stock_mapping, order_operation, stock_removal, stock_lot, stock_receipt, stock_item",
  ]);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await command([
      "docker",
      "exec",
      containerId,
      "psql",
      "-U",
      "postgres",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      inventoryMigration,
    ]);
  }
  if (serve) {
    await command(
      ["bun", path.resolve(import.meta.dir, "browser-fixtures.ts")],
      env
    );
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
      {
        cwd: directory,
        env,
        stdout: "inherit",
        stderr: "inherit",
      }
    );
    process.on("SIGINT", () => server.kill());
    process.on("SIGTERM", () => server.kill());
    process.stdout.write(
      `Disposable browser verification: ${baseURL} (admin@alina.com / Alina.312)\n`
    );
    if (e2e) {
      try {
        let available = false;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          try {
            available = (await fetch(`${baseURL}/login`)).ok;
          } catch {
            available = false;
          }
          if (available) {
            break;
          }
          await sleep(500);
        }
        if (!available) {
          throw new Error("Disposable web server did not become ready");
        }
        const playwrightConfig = path.resolve(
          directory,
          "playwright.config.ts"
        );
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
          ],
          {
            cwd: path.resolve(root, "apps/web"),
            env,
            stdout: "inherit",
            stderr: "inherit",
          }
        );
        process.exitCode = await tests.exited;
      } finally {
        server.kill();
        await server.exited;
      }
    } else {
      process.exitCode = await server.exited;
    }
  } else {
    const run = spawn(
      [
        "bun",
        "test",
        ...[
          ...new Glob("*.integration.ts").scanSync({
            cwd: import.meta.dir,
            absolute: true,
          }),
        ].toSorted(),
      ],
      { cwd: directory, env, stdout: "inherit", stderr: "inherit" }
    );
    process.exitCode = await run.exited;
  }
} finally {
  await cleanup();
}
