-- Apply after 0012 only within a separately authorized deployment.
BEGIN;
CREATE TABLE IF NOT EXISTS portion_conversion_policy (
 source_item_id text PRIMARY KEY REFERENCES stock_item(id),
 output_item_id text NOT NULL REFERENCES stock_item(id),
 configured_yield numeric(20,6) NOT NULL CHECK (configured_yield > 0),
 source_product_id text REFERENCES product(id),
 output_product_id text REFERENCES product(id),
 payload text NOT NULL,
 operation_id text NOT NULL,
 actor_id text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS portion_conversion_policy_operation_uidx
 ON portion_conversion_policy(operation_id);
CREATE INDEX IF NOT EXISTS portion_conversion_policy_output_idx
 ON portion_conversion_policy(output_item_id);
CREATE TABLE IF NOT EXISTS portion_conversion (
 id text PRIMARY KEY,
 source_item_id text NOT NULL REFERENCES stock_item(id),
 source_lot_id text REFERENCES stock_lot(id),
 output_item_id text NOT NULL REFERENCES stock_item(id),
 source_product_id text REFERENCES product(id),
 output_product_id text REFERENCES product(id),
 compatibility_identity text NOT NULL,
 modifier_ids jsonb NOT NULL,
 source_quantity numeric(20,6) NOT NULL CHECK (source_quantity > 0),
 configured_yield numeric(20,6),
 actual_yield numeric(20,6) NOT NULL CHECK (actual_yield >= 0),
 loss_quantity numeric(20,6) NOT NULL CHECK (loss_quantity >= 0),
 payload text NOT NULL,
 consumed_value numeric(28,10),
 output_value numeric(28,10),
 loss_value numeric(28,10),
 valuation_status text NOT NULL CHECK (valuation_status IN ('complete','incomplete')),
 actor_id text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS portion_conversion_source_idx
 ON portion_conversion(source_item_id);
CREATE INDEX IF NOT EXISTS portion_conversion_output_idx
 ON portion_conversion(output_item_id);
CREATE TABLE IF NOT EXISTS portion_conversion_output (
 id text PRIMARY KEY,
 conversion_id text NOT NULL REFERENCES portion_conversion(id),
 item_id text NOT NULL REFERENCES stock_item(id),
 lot_id text REFERENCES stock_lot(id),
 quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
 unit_cost numeric(28,10),
 value numeric(28,10),
 compatibility_identity text NOT NULL,
 source_lot_ids jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS portion_conversion_output_conversion_idx
 ON portion_conversion_output(conversion_id);
CREATE INDEX IF NOT EXISTS portion_conversion_output_item_idx
 ON portion_conversion_output(item_id);
ALTER TABLE stock_lot ADD COLUMN IF NOT EXISTS conversion_id text REFERENCES portion_conversion(id);
ALTER TABLE stock_lot DROP CONSTRAINT IF EXISTS stock_lot_origin_check;
ALTER TABLE stock_lot ADD CONSTRAINT stock_lot_origin_check CHECK (
 (receipt_id IS NOT NULL AND production_id IS NULL AND conversion_id IS NULL)
 OR (receipt_id IS NULL AND production_id IS NOT NULL AND conversion_id IS NULL)
 OR (receipt_id IS NULL AND production_id IS NULL AND conversion_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS stock_lot_conversion_idx ON stock_lot(conversion_id);
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS conversion_id text REFERENCES portion_conversion(id);
CREATE INDEX IF NOT EXISTS stock_movement_conversion_idx ON stock_movement(conversion_id);
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS stock_movement_source_check;
ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_source_check CHECK (
 num_nonnulls(receipt_id, removal_id, order_item_id, correction_id, production_id, conversion_id) = 1
);
ALTER TABLE portion_conversion_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE portion_conversion ENABLE ROW LEVEL SECURITY;
ALTER TABLE portion_conversion_output ENABLE ROW LEVEL SECURITY;
COMMIT;
