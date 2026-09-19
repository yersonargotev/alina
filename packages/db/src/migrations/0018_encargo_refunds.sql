-- Apply after 0016 and 0017 only within a separately authorized deployment.
-- Parallel tickets own 0016/0017; this ticket owns 0018 only.
-- Payment rows stay immutable. Refunds are later events that reference the
-- authorization; remaining due is payments minus refunds.
BEGIN;
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS cancelled_by text REFERENCES "user"(id);
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS cancellation_reason text;
CREATE TABLE IF NOT EXISTS encargo_refund_authorization (
 id text PRIMARY KEY,
 encargo_id text NOT NULL REFERENCES encargo(id),
 amount integer NOT NULL CHECK (amount >= 0),
 retained_amount integer NOT NULL CHECK (retained_amount >= 0),
 reason text NOT NULL CHECK (length(btrim(reason)) > 0),
 status text NOT NULL DEFAULT 'pending' CHECK (
  status IN ('pending', 'executed', 'superseded')
 ),
 authorized_by text NOT NULL REFERENCES "user"(id),
 authorized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 executed_by text REFERENCES "user"(id),
 executed_at timestamptz,
 execution_operation_id text,
 CONSTRAINT encargo_refund_authorization_execution_check CHECK (
  (
   status = 'pending'
   AND executed_by IS NULL
   AND executed_at IS NULL
   AND execution_operation_id IS NULL
  )
  OR (
   status = 'executed'
   AND executed_by IS NOT NULL
   AND executed_at IS NOT NULL
   AND (
    amount = 0
    OR execution_operation_id IS NOT NULL
   )
  )
  OR status = 'superseded'
 )
);
CREATE INDEX IF NOT EXISTS encargo_refund_authorization_encargo_idx
 ON encargo_refund_authorization(encargo_id);
CREATE UNIQUE INDEX IF NOT EXISTS encargo_refund_authorization_pending_idx
 ON encargo_refund_authorization(encargo_id)
 WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS encargo_refund_authorization_execution_idx
 ON encargo_refund_authorization(execution_operation_id)
 WHERE execution_operation_id IS NOT NULL;
ALTER TABLE encargo_payment DROP CONSTRAINT IF EXISTS encargo_payment_kind_check;
ALTER TABLE encargo_payment ADD CONSTRAINT encargo_payment_kind_check
 CHECK (kind IN ('payment', 'refund'));
ALTER TABLE encargo_payment ADD COLUMN IF NOT EXISTS authorization_id text
 REFERENCES encargo_refund_authorization(id);
ALTER TABLE encargo_payment DROP CONSTRAINT IF EXISTS encargo_payment_refund_auth_check;
ALTER TABLE encargo_payment ADD CONSTRAINT encargo_payment_refund_auth_check
 CHECK (
  (kind = 'payment' AND authorization_id IS NULL)
  OR (kind = 'refund' AND authorization_id IS NOT NULL)
 );
CREATE UNIQUE INDEX IF NOT EXISTS encargo_payment_refund_authorization_idx
 ON encargo_payment(authorization_id)
 WHERE kind = 'refund';
ALTER TABLE encargo_refund_authorization ENABLE ROW LEVEL SECURITY;
COMMIT;
