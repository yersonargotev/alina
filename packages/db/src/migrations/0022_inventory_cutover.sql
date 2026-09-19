-- Catalog cutover audit. Apply after 0021 only within a separately
-- authorized deployment. This ticket owns 0022 only.
-- Finalize and rollback are application operations. Restoring an older
-- database snapshot after new movements exist is not an application rollback.
BEGIN;
CREATE TABLE IF NOT EXISTS inventory_cutover_event (
 id text PRIMARY KEY,
 kind text NOT NULL CHECK (kind IN ('finalize', 'rollback')),
 payload text NOT NULL,
 result jsonb NOT NULL,
 actor_id text NOT NULL REFERENCES "user"(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE inventory_cutover_event ENABLE ROW LEVEL SECURITY;
COMMIT;
