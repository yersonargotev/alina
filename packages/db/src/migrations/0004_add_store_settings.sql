CREATE TABLE IF NOT EXISTS "store_settings" (
  "id" text PRIMARY KEY NOT NULL,
  "key" text NOT NULL,
  "value" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "updated_by_id" text REFERENCES "user"("id"),
  CONSTRAINT "store_settings_key_unique" UNIQUE("key")
);

-- Add to realtime publication
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'store_settings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.store_settings;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Seed default setting
INSERT INTO "store_settings" ("id", "key", "value")
VALUES (gen_random_uuid()::text, 'caja_can_manage_orders', 'false'::jsonb)
ON CONFLICT ("key") DO NOTHING;
