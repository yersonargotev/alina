-- Non-sale stock removals (waste and own consumption) with linked audited corrections.
-- Apply only as part of a separately authorized deployment, after 0007_stock_receipts.sql.
BEGIN;

-- Current lot balance. No removal exists before this migration, so every lot
-- starts with its full received quantity still available.
ALTER TABLE stock_lot ADD COLUMN IF NOT EXISTS remaining_quantity numeric(20,6);
UPDATE stock_lot SET remaining_quantity = quantity WHERE remaining_quantity IS NULL;
ALTER TABLE stock_lot ALTER COLUMN remaining_quantity SET NOT NULL;
ALTER TABLE stock_lot ALTER COLUMN remaining_quantity SET DEFAULT 0;

-- Immutable source operation for each removal or removal correction.
CREATE TABLE IF NOT EXISTS stock_removal (
  id text PRIMARY KEY,
  item_id text NOT NULL REFERENCES stock_item(id),
  lot_id text REFERENCES stock_lot(id),
  payload text NOT NULL,
  quantity numeric(20,6) NOT NULL,
  reason text NOT NULL,
  unit_cost numeric(28,10),
  value numeric(28,10),
  currency text NOT NULL DEFAULT 'USD',
  effective_at timestamptz NOT NULL DEFAULT now(),
  corrects_removal_id text REFERENCES stock_removal(id),
  actor_id text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS stock_removal_item_idx ON stock_removal(item_id);
CREATE INDEX IF NOT EXISTS stock_removal_lot_idx ON stock_removal(lot_id);
CREATE UNIQUE INDEX IF NOT EXISTS stock_removal_corrects_removal_uidx ON stock_removal(corrects_removal_id);

-- Removal movements share the ledger: exactly one source per movement.
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS removal_id text REFERENCES stock_removal(id);
ALTER TABLE stock_movement ALTER COLUMN receipt_id DROP NOT NULL;
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS stock_movement_source_check;
ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_source_check CHECK (
  (receipt_id IS NOT NULL AND removal_id IS NULL) OR
  (receipt_id IS NULL AND removal_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS stock_movement_removal_idx ON stock_movement(removal_id);

-- No browser-facing policies or realtime publication: only the server's
-- privileged connection may access these tables. Role-filtered tRPC projections
-- keep valuation and purchase facts out of operational responses.
ALTER TABLE stock_removal ENABLE ROW LEVEL SECURITY;

COMMIT;
