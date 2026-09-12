BEGIN;
ALTER TABLE order_item ADD COLUMN IF NOT EXISTS removed_at timestamptz;
CREATE TABLE IF NOT EXISTS product_stock_mapping (
 product_id text PRIMARY KEY REFERENCES product(id),
 item_id text NOT NULL REFERENCES stock_item(id),
 quantity_per_unit numeric(20,6) NOT NULL CHECK (quantity_per_unit > 0),
 activated_at timestamptz NOT NULL DEFAULT now(),
 operation_id text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS stock_reservation (
 id text PRIMARY KEY,
 order_item_id text NOT NULL REFERENCES order_item(id),
 item_id text NOT NULL REFERENCES stock_item(id),
 lot_id text REFERENCES stock_lot(id),
 quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
 status text NOT NULL CHECK (status IN ('active','released','consumed','shortage')),
 actor_id text NOT NULL,
 resolved_at timestamptz,
 resolved_by text,
 resolution_reason text,
 replaces_reservation_id text REFERENCES stock_reservation(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE stock_reservation ADD COLUMN IF NOT EXISTS resolved_at timestamptz;
ALTER TABLE stock_reservation ADD COLUMN IF NOT EXISTS resolved_by text;
ALTER TABLE stock_reservation ADD COLUMN IF NOT EXISTS resolution_reason text;
ALTER TABLE stock_reservation ADD COLUMN IF NOT EXISTS replaces_reservation_id text REFERENCES stock_reservation(id);
CREATE INDEX IF NOT EXISTS stock_reservation_item_idx ON stock_reservation(item_id);
CREATE INDEX IF NOT EXISTS stock_reservation_order_item_idx ON stock_reservation(order_item_id);
CREATE TABLE IF NOT EXISTS order_operation (id text PRIMARY KEY, payload text NOT NULL, result jsonb NOT NULL);
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS order_item_id text REFERENCES order_item(id);
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS reservation_id text REFERENCES stock_reservation(id);
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS stock_movement_source_check;
ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_source_check CHECK (
 num_nonnulls(receipt_id, removal_id, order_item_id) = 1
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_movement_reservation_idx ON stock_movement(reservation_id);
ALTER TABLE product_stock_mapping ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_reservation ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_operation ENABLE ROW LEVEL SECURITY;
COMMIT;
