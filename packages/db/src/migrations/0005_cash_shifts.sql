-- Migration: cash register shifts (cierre de caja / arqueo)
-- Idempotent: safe to run before or after `db:push` (drizzle creates the
-- same columns/tables from the schema; IF NOT EXISTS guards no-op then).
-- Covers what db:push cannot: payment-time backfill + realtime publication.

-- 1. Payment timestamp on orders (shift windows are computed on paidAt)
ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "paid_at" timestamp;--> statement-breakpoint

-- Backfill: orders already paid get paidAt = last update (payment is terminal)
UPDATE "order" SET "paid_at" = "updated_at" WHERE "status" = 'paid' AND "paid_at" IS NULL;--> statement-breakpoint

-- 2. cash_shift_status enum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'cash_shift_status') THEN
    CREATE TYPE "public"."cash_shift_status" AS ENUM('open', 'closed');
  END IF;
END
$$;--> statement-breakpoint

-- 3. cash_shift table
CREATE TABLE IF NOT EXISTS "cash_shift" (
  "id" text PRIMARY KEY NOT NULL,
  "status" "cash_shift_status" DEFAULT 'open' NOT NULL,
  "opened_by_id" text NOT NULL REFERENCES "user"("id"),
  "closed_by_id" text REFERENCES "user"("id"),
  "opened_at" timestamp DEFAULT now() NOT NULL,
  "closed_at" timestamp,
  "opening_cash" integer DEFAULT 0 NOT NULL,
  "expected_cash" integer,
  "closing_cash" integer,
  "cash_sales" integer DEFAULT 0 NOT NULL,
  "card_sales" integer DEFAULT 0 NOT NULL,
  "transfer_sales" integer DEFAULT 0 NOT NULL,
  "other_sales" integer DEFAULT 0 NOT NULL,
  "order_count" integer DEFAULT 0 NOT NULL,
  "notes" text
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "cashShift_status_idx" ON "cash_shift" ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cashShift_openedAt_idx" ON "cash_shift" ("opened_at");--> statement-breakpoint

-- 4. Realtime publication (live shift summary in caja)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'cash_shift'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.cash_shift;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
