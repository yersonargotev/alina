-- Stock receipt authority, separate from legacy sellable-product counters.
-- Apply only as part of a separately authorized deployment.
BEGIN;

CREATE TABLE IF NOT EXISTS stock_item (
  id text PRIMARY KEY,
  name text NOT NULL,
  canonical_unit text NOT NULL,
  increment numeric(20,6) NOT NULL,
  low_stock_threshold numeric(20,6) NOT NULL,
  lot_tracked boolean NOT NULL,
  expiry_tracked boolean NOT NULL,
  expiry_alert_days integer NOT NULL,
  purchase_units jsonb NOT NULL,
  archived boolean NOT NULL DEFAULT false,
  physical_quantity numeric(20,6) NOT NULL DEFAULT 0,
  stock_value numeric(28,10) DEFAULT 0,
  average_cost numeric(28,10) DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stock_receipt (
  id text PRIMARY KEY,
  item_id text NOT NULL REFERENCES stock_item(id),
  payload text NOT NULL,
  entered_quantity numeric(20,6) NOT NULL,
  purchase_unit text NOT NULL,
  factor numeric(20,6) NOT NULL,
  canonical_quantity numeric(20,6) NOT NULL,
  total_cost numeric(28,10),
  unit_cost numeric(28,10),
  currency text NOT NULL DEFAULT 'USD',
  effective_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL,
  actor_id text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS stock_lot (
  id text PRIMARY KEY,
  item_id text NOT NULL REFERENCES stock_item(id),
  receipt_id text NOT NULL REFERENCES stock_receipt(id),
  label text NOT NULL,
  quantity numeric(20,6) NOT NULL,
  received_date date NOT NULL,
  expiry_date date
);

CREATE TABLE IF NOT EXISTS stock_movement (
  id text PRIMARY KEY,
  item_id text NOT NULL REFERENCES stock_item(id),
  receipt_id text NOT NULL REFERENCES stock_receipt(id),
  quantity numeric(20,6) NOT NULL,
  value numeric(28,10),
  unit_cost numeric(28,10),
  currency text NOT NULL DEFAULT 'USD',
  lot_id text REFERENCES stock_lot(id),
  effective_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL DEFAULT 'receipt',
  actor_id text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS stock_receipt_item_idx ON stock_receipt(item_id);
CREATE INDEX IF NOT EXISTS stock_lot_item_expiry_idx ON stock_lot(item_id, expiry_date);
CREATE INDEX IF NOT EXISTS stock_movement_item_idx ON stock_movement(item_id);
CREATE INDEX IF NOT EXISTS stock_lot_receipt_idx ON stock_lot(receipt_id);
CREATE INDEX IF NOT EXISTS stock_movement_receipt_idx ON stock_movement(receipt_id);
CREATE INDEX IF NOT EXISTS stock_movement_lot_idx ON stock_movement(lot_id);

-- No browser-facing policies or realtime publication: only the server's
-- privileged connection may access these tables. Role-filtered tRPC projections
-- keep valuation and purchase facts out of operational responses.
ALTER TABLE stock_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_lot ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movement ENABLE ROW LEVEL SECURITY;

COMMIT;
