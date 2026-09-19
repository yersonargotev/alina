-- Apply after 0013 only within a separately authorized deployment.
-- Parallel ticket #14 owns 0016; this ticket owns 0017 only.
BEGIN;
ALTER TABLE encargo DROP CONSTRAINT IF EXISTS encargo_preparation_status_check;
ALTER TABLE encargo ADD CONSTRAINT encargo_preparation_status_check CHECK (
 preparation_status IN ('pending', 'scheduled', 'in_progress', 'ready')
);
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS scheduled_by text REFERENCES "user"(id);
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;
ALTER TABLE encargo ADD COLUMN IF NOT EXISTS planned_preparation_date date;
ALTER TABLE stock_reservation ADD COLUMN IF NOT EXISTS planned_use_date date;
COMMIT;
