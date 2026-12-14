import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { check, integer, text } from "drizzle-orm/sqlite-core";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

/** Current time as UTC epoch milliseconds, evaluated by SQLite. */
export const nowMs = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

/** A new random revision token, evaluated by SQLite. */
export const randomRevision = sql`(lower(hex(randomblob(16))))`;

/** Instant stored as UTC epoch milliseconds. */
export const timestamp = (name: string) =>
  integer(name, { mode: "timestamp_ms" });

export const boolean = (name: string) => integer(name, { mode: "boolean" });

/** Calendar date stored as `YYYY-MM-DD` text, which sorts chronologically. */
export const date = (name: string) => text(name);

/** JSON document stored as text; type it with `.$type<T>()`. */
export const json = (name: string) => text(name, { mode: "json" });

/**
 * Exact decimal stored as the canonical string from `quantityString()` /
 * `costString()` (TEXT affinity, never NUMERIC, so no float rounding).
 *
 * TEXT compares lexicographically: never `ORDER BY`, compare (`gt`, `lt`,
 * `between`, …), `sum()`, `min()` or `max()` these columns in SQL. Read
 * them and do the arithmetic with `Exact` (decimal.js) instead. In a CHECK,
 * compare `exactNumber(column)`, which is only precise enough for signs.
 */
export type ExactDecimal = string;

/** Stock quantity in canonical units (up to 14 integer and 6 decimal digits). */
export const quantity = (name: string) => text(name).$type<ExactDecimal>();

/** Money or valuation amount (up to 18 integer and 10 decimal digits). */
export const money = (name: string) => text(name).$type<ExactDecimal>();

/** An exact-decimal column as a number, for sign checks in a CHECK only. */
export const exactNumber = (column: AnySQLiteColumn): SQL =>
  sql`cast(${column} as numeric)`;

const sqlLiteral = (value: string) =>
  sql.raw(`'${value.replaceAll("'", "''")}'`);

/** CHECK that a text enum column holds one of `values` (or is NULL). */
export const enumCheck = (
  name: string,
  column: AnySQLiteColumn,
  values: readonly string[]
) =>
  check(name, sql`${column} in (${sql.join(values.map(sqlLiteral), sql`, `)})`);

/** Portable form of Postgres num_nonnulls(...) = 1. */
export const exactlyOneSet = (...columns: AnySQLiteColumn[]): SQL =>
  sql`(${sql.join(
    columns.map((column) => sql`(${column} is not null)`),
    sql` + `
  )}) = 1`;

/**
 * Insertion order, assigned by an AFTER INSERT trigger in the custom
 * migration (`max + 1` under SQLite's single writer). Millisecond timestamps
 * can tie, so history queries order by this column after the timestamp.
 */
export const sequence = () => integer("sequence");
