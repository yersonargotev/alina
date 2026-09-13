-- Apply after 0009 only within a separately authorized deployment.
BEGIN;
ALTER TABLE stock_item ADD COLUMN IF NOT EXISTS revision text NOT NULL DEFAULT gen_random_uuid()::text;
CREATE TABLE IF NOT EXISTS stock_correction (
 id text PRIMARY KEY,
 item_id text NOT NULL REFERENCES stock_item(id),
 lot_id text REFERENCES stock_lot(id),
 kind text NOT NULL CHECK (kind IN ('count','lot_dates','valuation')),
 payload text NOT NULL,
 reason text NOT NULL CHECK (length(trim(reason)) > 0),
 source text NOT NULL CHECK (length(trim(source)) > 0),
 "before" jsonb NOT NULL,
 "after" jsonb NOT NULL,
 actor_id text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS stock_correction_item_idx ON stock_correction(item_id);
ALTER TABLE stock_correction ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS correction_id text REFERENCES stock_correction(id);
CREATE INDEX IF NOT EXISTS stock_movement_correction_idx ON stock_movement(correction_id);
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS stock_movement_source_check;
ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_source_check CHECK (
 num_nonnulls(receipt_id, removal_id, order_item_id, correction_id) = 1
);
-- Revision changes on every relevant write, including reservations and A-to-B-to-A edits.
CREATE OR REPLACE FUNCTION revise_stock_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.revision := gen_random_uuid()::text;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS revise_stock_item ON stock_item;
CREATE TRIGGER revise_stock_item BEFORE UPDATE ON stock_item FOR EACH ROW EXECUTE FUNCTION revise_stock_item();
CREATE OR REPLACE FUNCTION revise_related_stock_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN
  UPDATE stock_item SET revision = gen_random_uuid()::text WHERE id = OLD.item_id;
 END IF;
 IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.item_id IS DISTINCT FROM OLD.item_id) THEN
  UPDATE stock_item SET revision = gen_random_uuid()::text WHERE id = NEW.item_id;
 END IF;
 RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS revise_stock_lot ON stock_lot;
CREATE TRIGGER revise_stock_lot AFTER INSERT OR UPDATE OR DELETE ON stock_lot FOR EACH ROW EXECUTE FUNCTION revise_related_stock_item();
DROP TRIGGER IF EXISTS revise_stock_reservation ON stock_reservation;
CREATE TRIGGER revise_stock_reservation AFTER INSERT OR UPDATE OR DELETE ON stock_reservation FOR EACH ROW EXECUTE FUNCTION revise_related_stock_item();
COMMIT;
