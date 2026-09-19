-- Apply after 0011 only within a separately authorized deployment.
BEGIN;
CREATE TABLE IF NOT EXISTS production (
 id text PRIMARY KEY,
 recipe_revision_id text NOT NULL REFERENCES recipe_revision(id),
 product_id text NOT NULL REFERENCES product(id),
 output_item_id text NOT NULL REFERENCES stock_item(id),
 compatibility_identity text NOT NULL,
 modifier_ids jsonb NOT NULL,
 quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
 theoretical_output numeric(20,6) NOT NULL CHECK (theoretical_output > 0),
 status text NOT NULL CHECK (status IN ('in_progress','completed')),
 start_payload text NOT NULL,
 complete_payload text,
 complete_operation_id text,
 consumed_value numeric(28,10),
 output_quantity numeric(20,6),
 output_value numeric(28,10),
 loss_value numeric(28,10),
 valuation_status text NOT NULL CHECK (valuation_status IN ('complete','incomplete')),
 actor_id text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 completed_at timestamptz,
 completed_by text
);
CREATE INDEX IF NOT EXISTS production_product_idx ON production(product_id);
CREATE INDEX IF NOT EXISTS production_status_idx ON production(status);
CREATE UNIQUE INDEX IF NOT EXISTS production_complete_operation_uidx
 ON production(complete_operation_id);
CREATE TABLE IF NOT EXISTS production_input (
 id text PRIMARY KEY,
 production_id text NOT NULL REFERENCES production(id),
 item_id text NOT NULL REFERENCES stock_item(id),
 lot_id text REFERENCES stock_lot(id),
 quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
 role text NOT NULL,
 unit_cost numeric(28,10),
 value numeric(28,10),
 unit_factor jsonb,
 reservation_id text REFERENCES stock_reservation(id)
);
CREATE INDEX IF NOT EXISTS production_input_production_idx ON production_input(production_id);
CREATE INDEX IF NOT EXISTS production_input_item_idx ON production_input(item_id);
CREATE TABLE IF NOT EXISTS production_output (
 id text PRIMARY KEY,
 production_id text NOT NULL REFERENCES production(id),
 item_id text NOT NULL REFERENCES stock_item(id),
 lot_id text REFERENCES stock_lot(id),
 quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
 unit_cost numeric(28,10),
 value numeric(28,10),
 compatibility_identity text NOT NULL,
 source_lot_ids jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS production_output_production_idx ON production_output(production_id);
CREATE INDEX IF NOT EXISTS production_output_item_idx ON production_output(item_id);
ALTER TABLE stock_lot ALTER COLUMN receipt_id DROP NOT NULL;
ALTER TABLE stock_lot ADD COLUMN IF NOT EXISTS production_id text REFERENCES production(id);
ALTER TABLE stock_lot DROP CONSTRAINT IF EXISTS stock_lot_origin_check;
ALTER TABLE stock_lot ADD CONSTRAINT stock_lot_origin_check CHECK (
 (receipt_id IS NOT NULL AND production_id IS NULL)
 OR (receipt_id IS NULL AND production_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS stock_lot_production_idx ON stock_lot(production_id);
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS production_id text REFERENCES production(id);
CREATE INDEX IF NOT EXISTS stock_movement_production_idx ON stock_movement(production_id);
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS stock_movement_source_check;
ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_source_check CHECK (
 num_nonnulls(receipt_id, removal_id, order_item_id, correction_id, production_id) = 1
);
ALTER TABLE production ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_input ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_output ENABLE ROW LEVEL SECURITY;
COMMIT;
