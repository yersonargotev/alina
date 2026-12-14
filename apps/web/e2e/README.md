# E2E Tests (Playwright)

## First-time setup

```bash
# 1. Install Playwright browsers (once per machine, from apps/web)
bunx playwright install chromium

# 2. Only for runs against apps/web/.env: start the local database and
#    migrate it (docs/local-dev.md), then seed test users (idempotent)
bun -F @alina/db seed:users
```

This creates 4 users, all with password `Alina.312`:

| Email            | Role   |
| ---------------- | ------ |
| admin@alina.com  | admin  |
| mesera@alina.com | mesera |
| cocina@alina.com | cocina |
| caja@alina.com   | caja   |

## Run

```bash
# Full suite on a throwaway `turso dev` database and app on :3104 (what CI runs;
# from the repository root; seeds its own users and catalog)
bun packages/api/integration/run.ts --e2e

# Full suite against the database in apps/web/.env
# (spins up `bun dev` on :3001 if not already running)
bun -F web test:e2e

# Interactive UI mode
bun -F web test:e2e:ui

# Open last HTML report
bun -F web test:e2e:report
```

## What runs

- `fixtures/auth.setup.ts` — logs each role via the real `/login` form once and persists `.auth/{role}.json` storageState.
- `global-setup.ts` — deletes every order (with the rows that depend on it) and every cash shift **before every run**. DESTRUCTIVE for orders in whatever DB `TURSO_DATABASE_URL` points to. Do NOT run against a shared/prod DB.
- `specs/smoke/login.e2e.ts` — 4 role landings + 2 unauth redirects.
- `specs/flows/*` — critical journeys (currently skipped pending catalog seed).

## Notes

- `workers: 1` — tests share DB state, parallelism would race.
- Storage states live in `.auth/` (gitignored). Delete them to force re-auth.
- Flow specs depend on seeded tables/products/categories that don't exist yet. Unskip them after a catalog seed is available.
