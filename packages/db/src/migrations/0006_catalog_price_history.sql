-- Apply before deploying agreement-aware application readers/writers.
-- Existing descriptions remain unknown; never copy today's catalog into old agreements.
ALTER TABLE order_item ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD';
ALTER TABLE order_item ADD COLUMN IF NOT EXISTS product_name text;
ALTER TABLE order_item ADD COLUMN IF NOT EXISTS product_description text;

CREATE TABLE IF NOT EXISTS price_history (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES product(id),
  modifier_id text,
  subject_name text NOT NULL,
  previous_amount integer,
  new_amount integer NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  actor_id text,
  reason text,
  effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS price_history_product_recorded_idx
  ON price_history(product_id, recorded_at);

-- Modifier and actor identifiers intentionally have no cascading foreign key:
-- deleting an option or account cannot erase the recorded price change.
ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
-- Access is through the server's existing admin-only procedures, never browser SQL.

-- Record only the value known at rollout, with no invented earlier amount or actor.
INSERT INTO price_history (id, product_id, subject_name, previous_amount, new_amount, actor_id, reason)
SELECT 'baseline-product-' || p.id, p.id, p.name, NULL, p.price, NULL, 'Registro inicial durante la migración'
FROM product p
WHERE NOT EXISTS (SELECT 1 FROM price_history h WHERE h.product_id = p.id AND h.modifier_id IS NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO price_history (id, product_id, modifier_id, subject_name, previous_amount, new_amount, actor_id, reason)
SELECT 'baseline-option-' || m.id, g.product_id, m.id, m.name, NULL, m.price_delta, NULL, 'Registro inicial durante la migración'
FROM modifier m JOIN modifier_group g ON g.id = m.group_id
WHERE NOT EXISTS (SELECT 1 FROM price_history h WHERE h.modifier_id = m.id)
ON CONFLICT (id) DO NOTHING;
