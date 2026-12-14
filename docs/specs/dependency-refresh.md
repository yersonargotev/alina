# Dependency refresh

Canonical specification for [issue #35](https://github.com/yersonargotev/alina/issues/35). Decisions Q1–Q20 from the dependency-refresh grilling session are confirmed. Breaking-change evidence, sources, and the peer-dependency matrix live in [Dependency refresh: breaking changes](../research/dependency-refresh-breaking-changes.md). This document describes intended work; publication does not mean it has been implemented.

## Context

Alina will later move from Vercel + Supabase (Postgres, Realtime) to Cloudflare Workers + Turso (libSQL/SQLite). That migration has its own spec and will own the platform ADR. Until then, Vercel remains the production deploy target. This refresh therefore invests only in dependencies that survive the migration, and does no dedicated work on anything tied to Supabase, Postgres, or Vercel.

## Problem Statement

The monorepo's dependencies have not been updated for about three months. Several have shipped majors (TypeScript, Vite, recharts, lucide-react, the shadcn CLI, jsdom), and others have shipped minors with breaking or behavioral changes (TanStack Start/Router, Better Auth, tRPC, Zod, Base UI, Playwright). The installed drizzle-orm has a high-severity SQL-injection CVE, recharts 2 is deprecated and may render the admin reports blank, and Better Auth security and Workers fixes exist only on 1.7.x. The versions also depend on each other: current TanStack Start needs Vite 8, Vite 8 needs a newer Tailwind Vite plugin, current tRPC needs a newer React Query, and Better Auth 1.7 needs newer Drizzle and Zod. Upgrading them piecemeal without a plan risks breaking login, routing, or the production build for every role, and the longer the gap grows, the harder the later Cloudflare + Turso migration becomes.

## Solution

Bring every surviving dependency to its current release in a sequence of small pull requests, ordered by risk and coupling, with the full CI suite green after each one so the product keeps working throughout. Remove dead dependencies and dead configuration instead of upgrading them. Put every dependency shared by more than one workspace in the Bun catalog so each library has one version. Leave Supabase-, Postgres-, and Vercel-bound packages at whatever their current ranges resolve to, and defer every decision that belongs to the Cloudflare + Turso migration.

## User Stories

1. As a maintainer, I want every surviving dependency on its current release, so that the codebase receives security fixes and current documentation applies to it.
2. As a maintainer, I want the drizzle-orm SQL-injection CVE fixed, so that the API is not exposed to a known vulnerability.
3. As a maintainer, I want each shared dependency declared once in the Bun catalog, so that workspaces cannot drift to different versions and later updates touch one place.
4. As a maintainer, I want unused dependencies removed, so that installs are smaller and nobody upgrades code nobody runs.
5. As a maintainer, I want dead TypeScript configuration removed, so that the compiler upgrade has nothing obsolete to trip over.
6. As a maintainer, I want the refresh split into batches ordered by risk, so that a failure points at one change set.
7. As a maintainer, I want each batch to keep CI fully green, so that the product works after every merged PR.
8. As a maintainer, I want the production build and preview checked for batches that touch the build toolchain, so that bundling regressions CI cannot see are caught before deploy.
9. As a maintainer, I want the Vercel deployment to keep working through the refresh, so that production stays available until the Cloudflare migration.
10. As a maintainer, I want no effort spent on Supabase, Postgres, or Vercel-specific upgrades, so that work is not thrown away by the migration.
11. As a maintainer, I want Vite 8 adopted, so that current TanStack Start and the official Cloudflare Vite plugin are usable.
12. As a maintainer, I want Vite's built-in tsconfig path resolution instead of a plugin, so that the build has one fewer dependency.
13. As a maintainer, I want TanStack Start and Router on current releases, so that the framework receives fixes and matches its Cloudflare deployment guide.
14. As a maintainer, I want TypeScript 7, so that type-checking is several times faster and matches current tooling.
15. As a developer using VS Code or Zed, I want the editor configured for TypeScript 7, so that in-editor diagnostics match CI.
16. As a maintainer, I want deprecated React Query and tRPC APIs replaced, so that the next upgrade does not have to remove them.
17. As an admin, I want to sign in and manage users after the Better Auth upgrade, so that authentication keeps working.
18. As a mesera, cocina, or caja user, I want to sign in and reach my area after the Better Auth upgrade, so that service is not interrupted.
19. As a maintainer, I want Better Auth to validate its schema at startup, so that a schema mismatch fails loudly instead of corrupting auth data.
20. As a maintainer, I want a documented recovery if existing password hashes or sessions do not survive the auth upgrade, so that a failed login has a known fix.
21. As an admin, I want the report charts to render their data, so that I can read sales and order analytics.
22. As an admin, I want report tooltips to show correctly formatted quantities and revenue, so that the values I hover are readable.
23. As a user on a touch device, I want the sheet panel to support swipe and scroll locking, so that side panels behave correctly on tablets and phones.
24. As a developer, I want no Base UI console error from the sheet in development, so that real errors are not hidden by noise.
25. As a maintainer, I want icons to keep rendering after the lucide-react 1.x upgrade, so that the UI is unchanged.
26. As a maintainer, I want the shadcn CLI kept as a development tool rather than a runtime dependency, so that it stays out of the app's runtime dependencies while still being available for later component work.
27. As a maintainer, I want jsdom pinned to a version that works under Bun, so that unit tests keep running until Bun ships its fix.
28. As a developer, I want react-grab kept working in development without the discontinued MCP package, so that the dev tool does not install a second copy of itself.
29. As a maintainer, I want auth-middleware failures to reach the client as a generic error, so that the new Start error propagation does not leak internal messages.
30. As a mesera, cocina, or caja user, I want role-guard redirects to keep working after the router's error-boundary change, so that I land in the right area or the sign-in page.
31. As a maintainer, I want the e2e suite to pass on the new Playwright release, so that browser coverage remains trustworthy.
32. As a maintainer, I want the pre-existing admin self-role guard defect recorded, so that it is fixed separately with its own test.
33. As a maintainer, I want the reasons for temporary pins recorded, so that nobody removes them early or keeps them forever.
34. As the engineer of the Cloudflare + Turso migration, I want deferred items listed, so that I know what this refresh left for me.

## Implementation Decisions

### Scope and policy

- Supabase-, Postgres-, and Vercel-bound packages (`pg`, `@types/pg`, `@supabase/supabase-js`, Nitro and its Vercel preset) receive only what their current ranges resolve to when the lockfile is refreshed; no code or configuration work. Nitro stays on its installed beta and moves to the RC only if the Vite 8 build fails with the beta. The RC requires Node ≥22.22, so check that Vercel's runtime meets it before bumping.
- Every dependency used by more than one workspace moves to the Bun catalog (including `typescript` and `drizzle-orm`). Ranges use `^`, except `better-auth` (exact) and `jsdom` (exact, temporary).
- Remove instead of upgrading: `web-vitals` (never imported), `@tanstack/react-router-with-query` (never imported, discontinued), `@react-grab/mcp` and its dev-only import (discontinued; would install a second react-grab), `vite-tsconfig-paths` (replaced by Vite's built-in tsconfig path resolution), and `@tanstack/router-plugin` if the build and route generation confirm the Start plugin covers it.
- The `shadcn` package moves to the UI package's development dependencies; it is not ejected.
- Deprecated API uses found by the research are removed in the batch that upgrades their library: the two React Query `fetchQuery` calls and the deprecated tRPC generics.
- Browser support follows Vite 8's default build target; no custom target.

### Delivery batches

Each batch is one pull request. The next batch starts after the previous one merges.

1. **Removals and dead configuration.** Dependency removals above; `shadcn` to dev dependencies; delete the deprecated `baseUrl` from the web and UI tsconfigs (paths are already relative); delete the unused declaration, composite, and output options from the db package and the other packages that copied them; introduce the catalog entries. Everything here is valid on TypeScript 5.9.
2. **Low-risk bumps on the current toolchain.** drizzle-orm 0.45.4 and drizzle-kit 0.31.11; Zod 4.6.x (catalog floor ≥4.6.6); React and React DOM 19.3.x with matching types; `@types/bun` to the Bun runtime version; `@t3-oss/env-core`; turbo 2.11.x; oxfmt 0.82.x followed by a formatter run; Playwright 1.66.x; dotenv 18; lucide-react 1.x (no icon renames: every imported name, including the non-deprecated aliases, still exists); tailwind-merge; Base UI 1.9.x with the sheet popup wrapped in the drawer viewport; TanStack Form; react-grab 0.2.x; jsdom 31.0.1 exact.
3. **Data client.** React Query and its devtools 5.108.x together with tRPC 11.36.x (tRPC ≥11.28 requires React Query ≥5.106), and replace the deprecated uses.
4. **Auth.** Better Auth 1.7.30, pinned exactly, after batch 2 supplies its Drizzle and Zod floors. Never install 1.7.0–1.7.2. Startup schema validation stays enabled; the auth schema must pass it. The existing `allowedHosts` + `protocol: "auto"` + fallback base-URL configuration needs no trusted-proxy opt-in. If existing password hashes or sessions do not survive the upgrade, rerun the user seed against a local database; there is no production data to preserve, and invalidated sessions are acceptable.
5. **Charts.** recharts 3.x with `react-is` as a web-app dependency; fix the two typings that break (`labelFormatter` label type, the unnecessary `Bar` cast); fix the tooltip formatters so they match the series names the charts actually pass. Accept recharts 3's accessibility layer and render-order defaults.
6. **Build toolchain, in three pull requests.**
   - 6a: Tailwind CSS and its Vite plugin 4.3.x, still on Vite 7.
   - 6b: Vite 8 and `@vitejs/plugin-react` 6 on the installed Start; replace `vite-tsconfig-paths` with `resolve.tsconfigPaths`; keep the installed Nitro beta unless the build fails.
   - 6c: TanStack Start 1.170.x, Router 1.171.x, Router devtools, and removal of `@tanstack/router-plugin` if confirmed unnecessary. Make the auth middleware throw a generic unauthorized error, because Start 1.169 forwards request-middleware error messages to the client. Confirm that same-origin server-function calls pass the automatic CSRF check, and that role guards in `beforeLoad` still redirect correctly now that errors render at the failing route's boundary.
7. **TypeScript 7.0.x last**, so that new errors are attributable to the compiler rather than to library typings. Same PR: catalog `typescript` to 7, editor setup for TypeScript 7 (the VS Code native-preview extension, the Zed tsgo extension and settings). If a tool that needs the old JavaScript compiler API appears later, install `@typescript/typescript6` alongside 7 instead of downgrading.

### Decisions

- **TypeScript 7 over 6.** TypeScript 6 requires the same `baseUrl` removal and only matters for tools that load the old JavaScript compiler API; none in this repo do. Reversible by a version change, so no ADR.
- **Drizzle stays on 0.45.x.** Drizzle v1 is still a release candidate and still breaking between RCs; adopting it means rewriting the relations and queries that the SQLite migration will rewrite anyway. Decided in the Cloudflare + Turso spec.
- **jsdom pinned to 31.0.1.** jsdom ≥31.1 throws under Bun ([oven-sh/bun#50422](https://github.com/oven-sh/bun/issues/50422)). Remove the exact pin once a Bun release containing the fix ([oven-sh/bun#50428](https://github.com/oven-sh/bun/pull/50428)) is the repo's Bun version and unit tests pass on the latest jsdom.
- **Better Auth pinned exactly.** It keeps its existing exact pin because auth minors have shipped breaking schema and validation changes.
- **No new ADRs.** None of these decisions is both hard to reverse and a lasting architectural choice; the platform ADR belongs to the migration spec.

## Testing Decisions

- A good test here checks behavior a user or deploy depends on (signing in, reaching a role's area, rendering a report, a production build), not library internals or version numbers.
- The seams are the existing ones; no new seam is introduced. Each batch must pass the CI gates: formatter and lint check, `check-types` across workspaces, unit tests run per file with Bun, the API integration suite, and the Playwright e2e suite. These cover tRPC procedures, auth middleware, role guards, and the main mesera, cocina, caja, and admin flows.
- Build-toolchain batches (6a–6c) and the TypeScript batch (7) also need a manual smoke: `vite build` and `vite preview`, signing in and opening one route per role.
- Batch 4 (auth): sign in with each of the four seeded roles, perform admin user actions (create, role change, ban), and confirm the server starts with schema validation enabled. Extend the existing e2e auth setup rather than adding a new harness.
- Batch 5 (charts): visual review of the admin reports page in a browser, confirming bars, lines, axes, legend, and tooltip values render. The existing report integration test continues to cover the data.
- Batch 6c: add e2e coverage, in the existing smoke/flow specs, for an unauthenticated server-function call returning a generic error and for role-guard redirects from a guarded route.
- Batch 2: the Playwright 1.65 `inert` wait and 1.64 device-emulation changes are covered by running the existing suite; investigate only on failure.
- Prior art: the e2e smoke and flow specs with their auth fixtures, the API integration suite with its runner, and the per-file unit tests with the jsdom test helper.

## Out of Scope

- Supabase, `pg`, `@types/pg`, Supabase Realtime, and the Nitro Vercel preset beyond their current ranges.
- Drizzle v1 and relational queries v2, Turso drivers, `@cloudflare/vite-plugin`, removing Nitro, removing dotenv from the server bundle, Workers environment access for t3-env, and Better Auth's SQLite provider: all belong to the Cloudflare + Turso migration.
- Adopting the `cn` npm package used by new shadcn registry components, and any design-system change: belongs to the design-system spec.
- Automated dependency updates (Renovate or Dependabot): a separate follow-up once the platform migration settles.
- The admin self-role guard defect: Better Auth's global `before` hook appears to read the session before it is loaded, so an admin may be able to change their own role. Pre-existing, not caused by this refresh; fix it in its own pull request with a test.

## Further Notes

- The research note records two pre-existing defects that this refresh surfaces: the report charts may be blank on recharts 2 (seen in jsdom, not confirmed in a browser), and the report tooltip formatters never match their series names. Batch 5 fixes both.
- Unverified until the batches run: the Vite 8 (Rolldown) build against Nitro's Vercel preset and CommonJS dependencies, Better Auth hash and session compatibility across 1.6/1.7, and whether `@tanstack/router-plugin` can be removed. Each is handled inside its batch as described above.
