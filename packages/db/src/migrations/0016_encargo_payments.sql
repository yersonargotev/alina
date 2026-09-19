-- Apply after 0015 only within a separately authorized deployment.
-- Parallel ticket #15 owns scheduling; this ticket owns 0016 only.
-- Payment rows are immutable monetary events. Refunds (#16) must not mutate
-- these rows; they add later events that reference the original payments.
BEGIN;
CREATE TABLE IF NOT EXISTS encargo_payment (
 id text PRIMARY KEY,
 encargo_id text NOT NULL REFERENCES encargo(id),
 kind text NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment')),
 amount integer NOT NULL CHECK (amount > 0),
 payment_method text NOT NULL CHECK (
  payment_method IN ('efectivo', 'tarjeta', 'transferencia')
 ),
 occurred_at timestamptz NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor_id text NOT NULL REFERENCES "user"(id),
 source text NOT NULL CHECK (source IN ('caja', 'admin')),
 cash_shift_id text NOT NULL REFERENCES cash_shift(id),
 collection_channel text NOT NULL CHECK (
  collection_channel IN ('pickup', 'delivery')
 ),
 collector_name text,
 collector_user_id text REFERENCES "user"(id),
 reference text,
 CONSTRAINT encargo_payment_delivery_collector_check CHECK (
  collection_channel <> 'delivery'
  OR (
   collector_name IS NOT NULL
   AND length(btrim(collector_name)) > 0
  )
 )
);
CREATE INDEX IF NOT EXISTS encargo_payment_encargo_idx
 ON encargo_payment(encargo_id);
CREATE INDEX IF NOT EXISTS encargo_payment_shift_idx
 ON encargo_payment(cash_shift_id);
CREATE INDEX IF NOT EXISTS encargo_payment_occurred_idx
 ON encargo_payment(occurred_at);
ALTER TABLE encargo_payment ENABLE ROW LEVEL SECURITY;
COMMIT;
