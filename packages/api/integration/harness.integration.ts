import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { sql } = await import("drizzle-orm");

const temporaryDatabase = /^file:\/.+\/alina-procedure-[^/]+\/alina\.db$/;

const journal: { entries: unknown[] } = JSON.parse(
  await readFile(
    new URL("../../db/src/migrations/meta/_journal.json", import.meta.url),
    "utf-8"
  )
);

test("runs on a libSQL file database in a temporary directory", () => {
  expect(process.env.TURSO_DATABASE_URL).toMatch(temporaryDatabase);
});

test("applies every generated migration", async () => {
  const applied = await db.all(sql`select hash from __drizzle_migrations`);
  expect(applied).toHaveLength(journal.entries.length);
});

test("enforces foreign keys", async () => {
  expect(await db.get(sql`pragma foreign_keys`)).toEqual({ foreign_keys: 1 });
});
