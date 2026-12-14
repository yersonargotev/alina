import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";

import { is } from "drizzle-orm";
import {
  SQLiteSyncDialect,
  SQLiteTable,
  getTableConfig,
} from "drizzle-orm/sqlite-core";

import * as schema from "./index";

// Every CHECK the schema declares: the names the Postgres migrations used
// (explicit names, or <table>_<column>_check for column CHECKs), plus one
// <table>_<column>_check per former Postgres enum column.
const SCHEMA_CHECKS: Record<string, string[]> = {
  cash_shift: ["cash_shift_status_check"],
  encargo: [
    "encargo_confirmation_status_check",
    "encargo_fulfillment_channel_check",
    "encargo_handover_status_check",
    "encargo_payment_status_check",
    "encargo_preparation_status_check",
  ],
  encargo_agreement_line: ["encargo_agreement_line_quantity_check"],
  encargo_disposition: [
    "encargo_disposition_destination_check",
    "encargo_disposition_quantity_check",
  ],
  encargo_handover_event: ["encargo_handover_event_kind_check"],
  encargo_payment: [
    "encargo_payment_amount_check",
    "encargo_payment_collection_channel_check",
    "encargo_payment_delivery_collector_check",
    "encargo_payment_kind_check",
    "encargo_payment_payment_method_check",
    "encargo_payment_refund_auth_check",
    "encargo_payment_source_check",
  ],
  encargo_refund_authorization: [
    "encargo_refund_authorization_amount_check",
    "encargo_refund_authorization_execution_check",
    "encargo_refund_authorization_reason_check",
    "encargo_refund_authorization_retained_amount_check",
    "encargo_refund_authorization_status_check",
  ],
  encargo_requirement: [
    "encargo_requirement_allocated_quantity_check",
    "encargo_requirement_required_quantity_check",
    "encargo_requirement_shortage_quantity_check",
  ],
  inventory_cutover_event: ["inventory_cutover_event_kind_check"],
  notification: ["notification_event_check", "notification_role_check"],
  notification_config: [
    "notification_config_event_check",
    "notification_config_role_check",
  ],
  order: ["order_kind_check", "order_kind_table_check", "order_status_check"],
  order_item: [
    "order_item_delivery_status_check",
    "order_item_fulfillment_mode_check",
    "order_item_preparation_status_check",
  ],
  portion_conversion: [
    "portion_conversion_actual_yield_check",
    "portion_conversion_loss_quantity_check",
    "portion_conversion_source_quantity_check",
    "portion_conversion_valuation_status_check",
  ],
  portion_conversion_output: ["portion_conversion_output_quantity_check"],
  portion_conversion_policy: [
    "portion_conversion_policy_configured_yield_check",
  ],
  product: ["product_fulfillment_mode_check", "product_inventory_policy_check"],
  product_stock_mapping: ["product_stock_mapping_quantity_per_unit_check"],
  production: [
    "production_quantity_check",
    "production_status_check",
    "production_theoretical_output_check",
    "production_valuation_status_check",
  ],
  production_input: ["production_input_quantity_check"],
  production_output: ["production_output_quantity_check"],
  recipe_revision: ["recipe_revision_yield_quantity_check"],
  recipe_revision_component: [
    "recipe_revision_component_quantity_check",
    "recipe_revision_component_role_check",
  ],
  recipe_revision_option_effect: [
    "recipe_revision_option_effect_kind_check",
    "recipe_revision_option_effect_quantity_check",
    "recipe_revision_option_effect_role_check",
  ],
  stock_correction: [
    "stock_correction_kind_check",
    "stock_correction_reason_check",
    "stock_correction_source_check",
  ],
  stock_lot: ["stock_lot_origin_check"],
  stock_movement: ["stock_movement_source_check"],
  stock_reservation: [
    "stock_reservation_quantity_check",
    "stock_reservation_status_check",
  ],
};

const POSTGRES_ONLY = /num_nonnulls|btrim|::/i;

const dialect = new SQLiteSyncDialect();
const tableConfigs = Object.values(schema).flatMap((value) =>
  is(value, SQLiteTable) ? [getTableConfig(value)] : []
);

describe("schema CHECK constraints", () => {
  it("declares every CHECK under its existing name", () => {
    const declared: Record<string, string[]> = {};
    for (const { name, checks } of tableConfigs) {
      if (checks.length > 0) {
        declared[name] = checks.map((check) => check.name).toSorted();
      }
    }

    expect(declared).toEqual(SCHEMA_CHECKS);
  });

  it("writes every CHECK with portable SQL", () => {
    const expressions = tableConfigs.flatMap(({ checks }) =>
      checks.map((check) => ({
        name: check.name,
        sql: dialect.sqlToQuery(check.value).sql,
      }))
    );

    expect(expressions.length).toBeGreaterThan(0);
    expect(
      expressions.filter((expression) => POSTGRES_ONLY.test(expression.sql))
    ).toEqual([]);
  });

  it("emits every CHECK in the baseline migration", async () => {
    const baseline = await readFile(
      new URL("../migrations/0000_baseline.sql", import.meta.url),
      "utf-8"
    );
    const names = tableConfigs.flatMap(({ checks }) =>
      checks.map((check) => check.name)
    );

    expect(
      names.filter((name) => !baseline.includes(`CONSTRAINT "${name}" CHECK`))
    ).toEqual([]);
  });
});
