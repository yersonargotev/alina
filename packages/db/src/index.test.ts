import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { sql } from "drizzle-orm";

let directory = "";
const databaseURL = (name: string) =>
  `file:${path.join(directory, `${name}.db`)}`;

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "alina-db-scope-"));
  process.env.TURSO_DATABASE_URL = databaseURL("process");
  process.env.BETTER_AUTH_SECRET =
    "a-test-secret-that-is-at-least-32-characters";
  process.env.BETTER_AUTH_URL = "http://localhost:3001";
  process.env.CORS_ORIGIN = "http://localhost:3001";
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

// Imported after the env is set: the process database reads it.
const loadDatabaseModule = async () => await import("./index");

const markedDatabase = async (name: string) => {
  const { createDatabase } = await loadDatabaseModule();
  const database = createDatabase(databaseURL(name));
  await database.run(sql`create table if not exists marker (name text)`);
  await database.run(sql`delete from marker`);
  await database.run(sql`insert into marker (name) values (${name})`);
  return database;
};

const readMarker = async () => {
  const { db } = await loadDatabaseModule();
  const rows = await db.all<{ name: string }>(sql`select name from marker`);
  return rows.map((row) => row.name);
};

describe("request-scoped database", () => {
  it("sends queries to the database of the current request", async () => {
    const { withDatabase } = await loadDatabaseModule();
    const requestDatabase = await markedDatabase("request");

    expect(await withDatabase(requestDatabase, readMarker)).toEqual([
      "request",
    ]);
  });

  it("keeps overlapping requests on their own databases", async () => {
    const { withDatabase } = await loadDatabaseModule();
    const [first, second] = await Promise.all([
      markedDatabase("first"),
      markedDatabase("second"),
    ]);
    const slowRead = async () => {
      await Bun.sleep(20);
      return await readMarker();
    };

    expect(
      await Promise.all([
        withDatabase(first, slowRead),
        withDatabase(second, readMarker),
        withDatabase(first, readMarker),
      ])
    ).toEqual([["first"], ["second"], ["first"]]);
  });

  it("runs transactions on the database of the current request", async () => {
    const { db, withDatabase } = await loadDatabaseModule();
    const requestDatabase = await markedDatabase("transaction");

    await withDatabase(requestDatabase, async () => {
      await db.transaction(async (tx) => {
        await tx.run(sql`insert into marker (name) values ('written')`);
      });
    });

    expect(await withDatabase(requestDatabase, readMarker)).toEqual([
      "transaction",
      "written",
    ]);
  });

  it("uses the configured database outside a request", async () => {
    await markedDatabase("process");

    expect(await readMarker()).toEqual(["process"]);
  });
});
