import { expect, test } from "bun:test";
import path from "node:path";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { NOTIFICATION_CONFIG_DEFAULTS } =
  await import("@alina/db/notification-config-defaults");
const { notificationConfig } = await import("@alina/db/schema");
const { and, eq } = await import("drizzle-orm");

const DB_PACKAGE = path.resolve(import.meta.dir, "../../db");

const runSeed = async () => {
  const seed = Bun.spawn(["bun", "run", "seed:notification-config"], {
    cwd: DB_PACKAGE,
    env: process.env,
    stdout: "pipe",
    stderr: "inherit",
  });
  const [exitCode] = await Promise.all([
    seed.exited,
    new Response(seed.stdout).text(),
  ]);
  return exitCode;
};

test("the notification config seed loads every default and keeps an admin's changes", async () => {
  await db.delete(notificationConfig);
  // The admin silenced the kitchen's new-order sound before the seed ran
  await db.insert(notificationConfig).values({
    role: "cocina",
    event: "order_created",
    ephemeral: true,
    persisted: true,
    sound: false,
  });

  expect(await runSeed()).toBe(0);
  expect(await runSeed()).toBe(0);

  const rows = await db.select().from(notificationConfig);
  expect(rows).toHaveLength(NOTIFICATION_CONFIG_DEFAULTS.length);
  const [kitchen] = await db
    .select()
    .from(notificationConfig)
    .where(
      and(
        eq(notificationConfig.role, "cocina"),
        eq(notificationConfig.event, "order_created")
      )
    );
  expect(kitchen?.sound).toBe(false);
});
