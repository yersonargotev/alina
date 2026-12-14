-- ============================================================================
-- Bootstrap first admin user (idempotent)
--
-- ⚠️  IMPORTANT: Use the TypeScript seed script instead of this file.
--     The TS script handles password hashing automatically via Better Auth:
--
--       bun run packages/db/scripts/seed-admin.ts
--
-- This SQL file is provided as reference only. Raw SQL cannot safely hash
-- passwords with bcrypt. If you must use SQL directly, you need to:
--
--   1. Generate a bcrypt hash externally:
--        node -e "import('better-auth/crypto').then(c=>c.hash('your-password').then(console.log))"
--
--   2. Replace '$2b$REPLACE_ME' below with the generated hash.
--
-- Environment variables for the TS seed script:
--   ADMIN_SEED_EMAIL    (default: admin@alina.com)
--   ADMIN_SEED_NAME     (default: Admin)
--   ADMIN_SEED_PASSWORD (default: changeme123)
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "user" WHERE email = 'admin@alina.com') THEN
    INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at, role, banned)
    VALUES (
      cast(gen_random_uuid() as text),
      'Admin',
      'admin@alina.com',
      false,
      now(),
      now(),
      'admin',
      false
    );

    INSERT INTO "account" (id, account_id, provider_id, user_id, password, created_at, updated_at)
    SELECT
      cast(gen_random_uuid() as text),
      u.id,
      'credential',
      u.id,
      '$2b$REPLACE_ME', -- ⚠️ Replace with actual bcrypt hash (see instructions above)
      now(),
      now()
    FROM "user" u
    WHERE u.email = 'admin@alina.com';

    RAISE NOTICE 'Admin user created: admin@alina.com';
  ELSE
    RAISE NOTICE 'Admin user already exists: admin@alina.com (no changes made)';
  END IF;
END
$$;
