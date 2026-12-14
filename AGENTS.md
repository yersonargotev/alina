# Agent guide

Formatting and linting are automatic: Ultracite (Oxlint + Oxfmt) runs after every Claude Code edit, on commit through lint-staged, and in CI (`bun run check`). Run `bun fix` / `bun check` if your agent has no hook. Don't restate lint rules here; fix what the linter reports.

- When a hook dependency rule fires, first check whether the effect is needed, and whether adding the dependency changes when it runs.
- For an existing TODO or FIXME, do the task, delete it if it's done, or leave it; never reword it to get past `no-warning-comments`.
- Don't commit `.only` or `.skip` in tests; no lint rule catches them here.

---

## E2E Playwright Workflow

### Test Credentials

For runs against the local database (`bun -F web test:e2e`, manual testing), run the seed first:

```bash
bun -F @alina/db seed:users
```

This creates the following users with password `Alina.312`:

| Email              | Role   |
| ------------------ | ------ |
| <admin@alina.com>  | admin  |
| <mesera@alina.com> | mesera |
| <cocina@alina.com> | cocina |
| <caja@alina.com>   | caja   |

### Commands

```bash
# Full E2E suite on a disposable database and port 3104 (what CI runs; seeds its own users)
bun packages/api/integration/run.ts --e2e

# Full E2E suite against the database in apps/web/.env
bun -F web test:e2e

# Interactive mode
bun -F web test:e2e:ui

# Open last report
bun -F web test:e2e:report
```

### Safety Notes

- `bun -F @alina/db seed:users` is DESTRUCTIVE: it deletes every order and every row that depends on one before recreating the 4 test users.
- `apps/web/e2e/global-setup.ts` is also destructive: before each Playwright run it deletes every order (with its dependent rows) and every cash shift.
- Both act on whatever database `TURSO_DATABASE_URL` points to (`apps/web/.env` unless set in the environment). Never point them at a shared or production database (Turso Cloud); `bun packages/api/integration/run.ts --e2e` uses its own throwaway database.

---

## Local development and deploys

Local setup (`turso dev` + `bun -F web dev`), environment variables, tests, Wrangler deploys, cloud migrations, and resetting the local database live in `docs/local-dev.md`. Reach for it when starting the local stack, changing which database `apps/web/.env` points to, running the test suites, or deploying.

## Design system

UI tokens (color, status tones, type, radius, density, motion) and their rules live in `docs/design-system.md`. Read it before styling UI; use tokens, never raw Tailwind palette colors.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues. Before tracker operations, read `docs/agents/issue-tracker.md`.

### Triage labels

Use the five canonical triage labels. Before triaging issues, read `docs/agents/triage-labels.md`.

### Domain docs

Use a single-context layout. Before exploring the codebase, read `docs/agents/domain.md`.
