-- Apply after 0012 only within a separately authorized deployment.
BEGIN;
ALTER TABLE production
 ADD COLUMN IF NOT EXISTS assigned_order_item_id text REFERENCES order_item(id);
CREATE UNIQUE INDEX IF NOT EXISTS production_assigned_order_item_uidx
 ON production(assigned_order_item_id)
 WHERE assigned_order_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS production_assigned_order_item_idx
 ON production(assigned_order_item_id);
CREATE TABLE IF NOT EXISTS order_item_recipe (
 order_item_id text PRIMARY KEY REFERENCES order_item(id),
 recipe_revision_id text NOT NULL REFERENCES recipe_revision(id),
 compatibility_identity text NOT NULL
);
ALTER TABLE order_item_recipe ENABLE ROW LEVEL SECURITY;
COMMIT;
