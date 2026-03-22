# Database Migrations

This project uses `drizzle-kit push` for development and keeps manual SQL
migration files here for production deployments.

## Applying migrations

Run these files against your production database in order:

```bash
# From the project root, connect to your Supabase DB and run:
psql "$DATABASE_URL" -f packages/db/src/migrations/0001_admin_plugin.sql
```

## Files

- `0001_admin_plugin.sql` — Adds `banned`, `ban_reason`, `ban_expires` to
  `user` table and `impersonated_by` to `session` table (Better Auth admin
  plugin fields). Safe to run on existing databases — uses `IF NOT EXISTS`.
