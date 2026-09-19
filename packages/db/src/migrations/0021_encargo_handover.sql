-- Apply after 0020 only within a separately authorized deployment.
-- Parallel tickets own 0016-0020; this ticket owns 0021 only.
-- Dispatch is a delivery event. Completed handover is customer receipt
-- after the current agreement is fully paid. They are not the same.
BEGIN;
ALTER TABLE encargo DROP CONSTRAINT IF EXISTS encargo_handover_status_check;
ALTER TABLE encargo ADD CONSTRAINT encargo_handover_status_check CHECK (
 handover_status IN ('pending', 'dispatched', 'completed')
);
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS dispatched_by text REFERENCES "user"(id);
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS completed_by text REFERENCES "user"(id);
CREATE TABLE IF NOT EXISTS encargo_handover_event (
 id text PRIMARY KEY,
 encargo_id text NOT NULL REFERENCES encargo(id),
 kind text NOT NULL CHECK (kind IN ('dispatch', 'complete')),
 operation_id text NOT NULL,
 actor_id text NOT NULL REFERENCES "user"(id),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 notes text
);
CREATE INDEX IF NOT EXISTS encargo_handover_event_encargo_idx
 ON encargo_handover_event(encargo_id);
CREATE UNIQUE INDEX IF NOT EXISTS encargo_handover_event_operation_idx
 ON encargo_handover_event(operation_id);
CREATE UNIQUE INDEX IF NOT EXISTS encargo_handover_event_complete_idx
 ON encargo_handover_event(encargo_id)
 WHERE kind = 'complete';
CREATE UNIQUE INDEX IF NOT EXISTS encargo_handover_event_dispatch_idx
 ON encargo_handover_event(encargo_id)
 WHERE kind = 'dispatch';
ALTER TABLE encargo_handover_event ENABLE ROW LEVEL SECURITY;
COMMIT;
