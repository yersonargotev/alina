-- Apply after 0011 only within a separately authorized deployment.
-- Parallel ticket #10 owns 0012; this ticket owns 0013 only.
-- Encargo snapshot IDs for stock items and recipe revisions are not FKs
-- so inventory rehearsal can DROP stock_item/recipe_revision independently.
BEGIN;
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'table';
ALTER TABLE "order" DROP CONSTRAINT IF EXISTS order_kind_check;
ALTER TABLE "order" ADD CONSTRAINT order_kind_check CHECK (
 kind IN ('table', 'encargo')
);
ALTER TABLE "order" ALTER COLUMN table_id DROP NOT NULL;
ALTER TABLE "order" DROP CONSTRAINT IF EXISTS order_kind_table_check;
ALTER TABLE "order" ADD CONSTRAINT order_kind_table_check CHECK (
 (kind = 'table' AND table_id IS NOT NULL)
 OR (kind = 'encargo' AND table_id IS NULL)
);
CREATE INDEX IF NOT EXISTS order_kind_idx ON "order"(kind);
CREATE TABLE IF NOT EXISTS encargo (
 id text PRIMARY KEY,
 order_id text NOT NULL REFERENCES "order"(id),
 customer_name text NOT NULL,
 customer_phone text NOT NULL,
 fulfillment_date date NOT NULL,
 fulfillment_channel text NOT NULL CHECK (
  fulfillment_channel IN ('pickup', 'delivery')
 ),
 delivery_address text,
 delivery_details text,
 notes text,
 confirmation_status text NOT NULL DEFAULT 'confirmed' CHECK (
  confirmation_status IN ('confirmed')
 ),
 preparation_status text NOT NULL DEFAULT 'pending' CHECK (
  preparation_status IN ('pending')
 ),
 handover_status text NOT NULL DEFAULT 'pending' CHECK (
  handover_status IN ('pending')
 ),
 payment_status text NOT NULL DEFAULT 'unpaid' CHECK (
  payment_status IN ('unpaid', 'partial', 'paid')
 ),
 total_amount integer NOT NULL,
 paid_amount integer NOT NULL DEFAULT 0,
 current_revision_id text NOT NULL,
 confirmed_by text NOT NULL REFERENCES "user"(id),
 confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS encargo_order_idx ON encargo(order_id);
CREATE INDEX IF NOT EXISTS encargo_fulfillment_date_idx
 ON encargo(fulfillment_date);
CREATE INDEX IF NOT EXISTS encargo_customer_idx ON encargo(customer_name);
CREATE TABLE IF NOT EXISTS encargo_agreement_revision (
 id text PRIMARY KEY,
 encargo_id text NOT NULL REFERENCES encargo(id),
 revision_number integer NOT NULL,
 payload text NOT NULL,
 total_amount integer NOT NULL,
 actor_id text NOT NULL REFERENCES "user"(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS encargo_agreement_revision_number_idx
 ON encargo_agreement_revision(encargo_id, revision_number);
CREATE INDEX IF NOT EXISTS encargo_agreement_revision_encargo_idx
 ON encargo_agreement_revision(encargo_id);
CREATE TABLE IF NOT EXISTS encargo_agreement_line (
 id text PRIMARY KEY,
 revision_id text NOT NULL REFERENCES encargo_agreement_revision(id),
 order_item_id text NOT NULL REFERENCES order_item(id),
 product_id text NOT NULL,
 product_name text NOT NULL,
 product_description text,
 quantity integer NOT NULL CHECK (quantity > 0),
 unit_price integer NOT NULL,
 currency text NOT NULL DEFAULT 'USD',
 catalog_price_history_id text REFERENCES price_history(id),
 recipe_revision_id text,
 compatibility_identity text,
 options jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS encargo_agreement_line_revision_idx
 ON encargo_agreement_line(revision_id);
CREATE INDEX IF NOT EXISTS encargo_agreement_line_item_idx
 ON encargo_agreement_line(order_item_id);
CREATE TABLE IF NOT EXISTS encargo_requirement (
 id text PRIMARY KEY,
 revision_id text NOT NULL REFERENCES encargo_agreement_revision(id),
 item_id text NOT NULL,
 required_quantity numeric(20,6) NOT NULL CHECK (required_quantity > 0),
 available_quantity numeric(20,6) NOT NULL,
 shortage_quantity numeric(20,6) NOT NULL CHECK (shortage_quantity >= 0),
 allocated_quantity numeric(20,6) NOT NULL CHECK (allocated_quantity >= 0)
);
CREATE INDEX IF NOT EXISTS encargo_requirement_revision_idx
 ON encargo_requirement(revision_id);
CREATE INDEX IF NOT EXISTS encargo_requirement_item_idx
 ON encargo_requirement(item_id);
ALTER TABLE encargo ENABLE ROW LEVEL SECURITY;
ALTER TABLE encargo_agreement_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE encargo_agreement_line ENABLE ROW LEVEL SECURITY;
ALTER TABLE encargo_requirement ENABLE ROW LEVEL SECURITY;
COMMIT;
