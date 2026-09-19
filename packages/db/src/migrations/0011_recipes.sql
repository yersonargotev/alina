-- Apply after 0010 only within a separately authorized deployment.
BEGIN;
ALTER TABLE product ADD COLUMN IF NOT EXISTS inventory_policy text;
ALTER TABLE product DROP CONSTRAINT IF EXISTS product_inventory_policy_check;
ALTER TABLE product ADD CONSTRAINT product_inventory_policy_check CHECK (
 inventory_policy IS NULL
 OR inventory_policy IN ('untracked','direct_stock','recipe')
);
CREATE TABLE IF NOT EXISTS recipe_revision (
 id text PRIMARY KEY,
 product_id text NOT NULL REFERENCES product(id),
 payload text NOT NULL,
 yield_quantity numeric(20,6) NOT NULL CHECK (yield_quantity > 0),
 output_item_id text NOT NULL REFERENCES stock_item(id),
 compatibility_identity text NOT NULL,
 unit_factors jsonb NOT NULL,
 actor_id text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS recipe_revision_product_idx ON recipe_revision(product_id);
CREATE INDEX IF NOT EXISTS recipe_revision_output_idx ON recipe_revision(output_item_id);
CREATE TABLE IF NOT EXISTS recipe (
 product_id text PRIMARY KEY REFERENCES product(id),
 current_revision_id text NOT NULL REFERENCES recipe_revision(id)
);
CREATE TABLE IF NOT EXISTS recipe_revision_component (
 id text PRIMARY KEY,
 revision_id text NOT NULL REFERENCES recipe_revision(id),
 item_id text NOT NULL REFERENCES stock_item(id),
 quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
 role text NOT NULL CHECK (role IN ('ingredient','packaging','prepared_component'))
);
CREATE INDEX IF NOT EXISTS recipe_revision_component_revision_idx
 ON recipe_revision_component(revision_id);
CREATE INDEX IF NOT EXISTS recipe_revision_component_item_idx
 ON recipe_revision_component(item_id);
CREATE TABLE IF NOT EXISTS recipe_revision_option_effect (
 id text PRIMARY KEY,
 revision_id text NOT NULL REFERENCES recipe_revision(id),
 modifier_id text NOT NULL,
 modifier_name text NOT NULL,
 kind text NOT NULL CHECK (kind IN ('extra','remove','substitute')),
 target_item_id text REFERENCES stock_item(id),
 item_id text REFERENCES stock_item(id),
 quantity numeric(20,6) CHECK (quantity IS NULL OR quantity > 0),
 role text CHECK (
  role IS NULL OR role IN ('ingredient','packaging','prepared_component')
 )
);
CREATE INDEX IF NOT EXISTS recipe_revision_option_revision_idx
 ON recipe_revision_option_effect(revision_id);
ALTER TABLE recipe_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_revision_component ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_revision_option_effect ENABLE ROW LEVEL SECURITY;
COMMIT;
