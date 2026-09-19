-- Apply after 0019 only within a separately authorized deployment.
-- Parallel tickets own 0016-0019; this ticket owns 0020 only.
-- Prepared output dispositions are physical history. Refunds stay
-- separate monetary events; remaining due is payments minus refunds.
BEGIN;
CREATE TABLE IF NOT EXISTS encargo_disposition (
 id text PRIMARY KEY,
 encargo_id text NOT NULL REFERENCES encargo(id),
 revision_id text REFERENCES encargo_agreement_revision(id),
 operation_id text NOT NULL,
 order_item_id text NOT NULL REFERENCES order_item(id),
 production_id text REFERENCES production(id),
 item_id text NOT NULL REFERENCES stock_item(id),
 lot_id text REFERENCES stock_lot(id),
 destination text NOT NULL CHECK (
  destination IN (
   'another_sale',
   'waste',
   'own_consumption',
   'consumed_loss'
  )
 ),
 quantity numeric(20,6) NOT NULL CHECK (quantity >= 0),
 removal_id text REFERENCES stock_removal(id),
 actor_id text NOT NULL REFERENCES "user"(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS encargo_disposition_encargo_idx
 ON encargo_disposition(encargo_id);
CREATE INDEX IF NOT EXISTS encargo_disposition_operation_idx
 ON encargo_disposition(operation_id);
CREATE INDEX IF NOT EXISTS encargo_disposition_revision_idx
 ON encargo_disposition(revision_id);
ALTER TABLE encargo_disposition ENABLE ROW LEVEL SECURITY;
COMMIT;
