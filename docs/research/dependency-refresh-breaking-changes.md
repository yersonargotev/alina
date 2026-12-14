# Dependency refresh: breaking changes

Research date: 2026-12-13. This note inventories breaking and behavior changes between the versions resolved in `bun.lock` and the latest npm releases, for the dependency-refresh spec. It is research, not a decision record: targets below are recommendations for the spec to confirm. Facts come from official changelogs, GitHub releases, migration guides, docs, package source, and `npm view` on the research date. Repo usage was checked with `rg`. Some findings were confirmed by isolated experiments in a scratch directory (type checks against new versions, a jsdom render of the report charts); no project file other than this note was changed, and no install, build, or app run was performed in the repo.

Scope context: the project will later move to Cloudflare Workers + Turso (libSQL) and leave Supabase, Vercel, and Postgres (direction decided 2026-12-13; not yet recorded in the repo). Supabase, `pg`, and Vercel-specific upgrades were not researched; each section notes Workers/libSQL relevance instead.

## Summary

Risk: **High** = blocks other upgrades or changes runtime behavior in auth/build/routing; **Med** = code or config edits required; **Low** = version bump only, or the package should be removed.

| Package | From (lock) | Latest | Risk | Affects us | Recommended target | Cloudflare / Turso note |
| --- | --- | --- | --- | --- | --- | --- |
| `@tanstack/react-start` | 1.166.11 | 1.170.1 | High | yes | 1.170.1 (forces Vite 8) | Official Workers path is `@cloudflare/vite-plugin`, no Nitro |
| `@tanstack/react-router` | 1.167.0 | 1.171.0 | Med | yes (behavior) | 1.171.0 | — |
| `@tanstack/router-plugin` | 1.166.9 | 1.170.1 | Low | no (declared, never imported) | 1.170.1, or remove if unneeded | — |
| `@tanstack/react-router-devtools` | 1.166.7 | 1.167.5 | Low | no | 1.167.5 | — |
| `@tanstack/react-router-with-query` | 1.130.17 | 1.130.17 (discontinued) | Low | no (unused) | remove | — |
| `nitro` | 3.0.260311-beta | 3.0.261211-rc | Med | yes (`vite.config.ts`) | keep current pin; bump only if Vite 8 build fails | Drop in the Cloudflare migration |
| `@tanstack/react-query` (+ devtools) | 5.90.21 / 5.91.3 | 5.108.7 | Low | yes (2 deprecations) | 5.108.7 | — |
| `@tanstack/react-form` | 1.28.5 | 1.33.6 | Low | no | 1.33.6 | — |
| `@trpc/server`, `client`, `tanstack-react-query` | 11.12.1 | 11.36.15 | Low | yes (peer, deprecations) | 11.36.15 with React Query ≥5.106 | Fetch adapter supports Workers |
| `vite` | 7.3.1 | 8.4.2 | High | yes | 8.4.2 | `@cloudflare/vite-plugin` supports Vite 8 |
| `@vitejs/plugin-react` | 5.2.0 | 6.3.1 | Low | no (no options) | 6.3.1 | — |
| `vite-tsconfig-paths` | 5.1.4 | 6.1.1 | Low | yes | remove; use `resolve.tsconfigPaths` | Matches TanStack's Cloudflare example |
| `tailwindcss`, `@tailwindcss/vite` | 4.2.1 | 4.3.5 | Med | yes (Vite 8 peer) | 4.3.5 | — |
| `tailwind-merge` | 3.5.0 | 3.7.3 | Low | marginal | 3.7.3 | — |
| `typescript` | 5.9.3 | 7.0.2 | Med | yes (2 tsconfigs, 1 package) | 7.0.2 | No runtime impact |
| `shadcn` (CLI) | 3.8.5 | 4.24.1 | Low | yes (CSS import) | 4.24.1 as devDependency | Build-time only |
| `lucide-react` | 0.546.0 | 1.91.0 | Low | no (all 63 icons exist) | 1.91.0 | — |
| `@base-ui/react` | 1.3.0 | 1.9.0 | Low | yes (Sheet warning) | 1.9.0 | — |
| `recharts` | 2.15.4 | 3.11.3 | Med | yes | 3.11.3 + `react-is` | Client-only rendering |
| `jsdom` | 26.1.0 | 31.3.0 | Med | yes | **31.0.1 exact** (31.1+ breaks under Bun) | Dev-only |
| `web-vitals` | 5.1.0 | 6.2.3 | Low | no (never imported) | remove | — |
| `dotenv` | 17.3.1 | 18.0.10 | Low | no code change | 18.0.10 | Must leave the server bundle before Workers |
| `react-grab` / `@react-grab/mcp` | 0.1.28 / 0.1.28 | 0.2.0 / 0.1.37 (final) | Low | yes (`__root.tsx`) | react-grab 0.2.0; remove mcp | Dev-only |
| `better-auth` | 1.5.2 | 1.7.30 | High | yes | **1.7.30 exact** | Workers fixes exist only on 1.7.x |
| `drizzle-orm` | 0.45.1 | 0.45.4 (v1 at 1.0.0-rc.6) | Low | yes (CVE, peer) | 0.45.4; defer v1 | v1 adds `@tursodatabase/*` drivers |
| `drizzle-kit` | 0.31.9 | 0.31.11 | Low | maybe (`db:push` prompts) | 0.31.11 | `dialect: "turso"` in both lines |
| `zod` | 4.3.6 | 4.6.7 | Low | no behavioral hit found | 4.6.7 (catalog ≥4.6.6) | Avoid `z.compile()` in Workers |
| `@playwright/test` | 1.59.1 | 1.66.0 | Low | maybe (emulation) | 1.66.0 | Dev-only |
| `turbo` | 2.8.17 | 2.11.14 | Low | no | 2.11.14 | — |
| `react`, `react-dom` | 19.2.4 | 19.3.1 | Low | behavior only | 19.3.1 (+ `@types/react` 19.3.3, `@types/react-dom` 19.3.0) | `react-dom/server` has a `workerd` export |
| `@t3-oss/env-core` | 0.13.10 | 0.13.11 | Low | no | 0.13.11 | `process.env` needs `nodejs_compat` |
| `oxfmt` | 0.80.0 | 0.82.0 | Low | formatting diff | 0.82.0 | — |
| `@types/bun` | 1.3.10 | 1.4.5 | Low | no | 1.4.5 | — |

Coupling that decides the order:

- Start ≥1.169.0 peers `vite >=8.0.0`; 1.168.61 is the last release with `vite >=7.0.0` (`npm view @tanstack/react-start@<v> peerDependencies`).
- `@tailwindcss/vite` 4.2.1 peers only `^5.2 || ^6 || ^7`, so it blocks Vite 8; 4.2.2+ adds `^8`.
- tRPC ≥11.28.0 peers `@tanstack/react-query ^5.106.0`.
- better-auth 1.7.30 peers `drizzle-orm ^0.45.2 || >=1.0.0-rc.1 <2.0.0` and depends on `zod ^4.6.6`.

## TanStack Start, Router, router-plugin, devtools

Sources: [Router/Start releases](https://github.com/TanStack/router/releases), [react-start CHANGELOG](https://github.com/TanStack/router/blob/main/packages/react-start/CHANGELOG.md), [migrate from release candidate](https://github.com/TanStack/router/blob/main/docs/start/framework/react/migrate-from-release-candidate.md).

Breaking or behavior changes between the installed and latest versions:

- **Start 1.169.0 requires Vite 8** (peer `vite >=8.0.0`). Affects us: [apps/web/package.json](../../apps/web/package.json#L61) (`vite ^7.0.2`). [CHANGELOG](https://github.com/TanStack/router/blob/main/packages/react-start/CHANGELOG.md)
- Start 1.168.0 installs CSRF protection on server functions automatically when there is no `startInstance` (`Sec-Fetch-Site`/`Origin`/`Referer` checks); new `createCsrfMiddleware()`. Affects us: [get-user.ts](../../apps/web/src/functions/get-user.ts#L5) is now CSRF-checked. Calls are same-origin, so they should pass. [PR #7373](https://github.com/TanStack/router/pull/7373)
- Start 1.169.0 removes built-in `useSession` and `transferResponseBodyOwnership`; response helpers override returned responses; `createStartHandler` rethrows; uncaught errors become generic JSON with 400–599 status; request-middleware errors in server-function calls now reach the client with their message. Likely affects us: [middleware/auth.ts](../../apps/web/src/middleware/auth.ts#L10) calls `getSession` with `throw: true`, so a failure message would now reach the client. Start's `useSession` is not used (the one in the sign-in form is Better Auth's). [PR #7588](https://github.com/TanStack/router/pull/7588)
- Start 1.168.25 deprecates and 1.169.0 removes `.inputValidator()` in favor of `.validator()`. Not used. [PR #7566](https://github.com/TanStack/router/pull/7566), [PR #8694](https://github.com/TanStack/router/pull/8694)
- Start 1.169.0 removes `@tanstack/nitro-v2-vite-plugin`. Not used (we import `nitro/vite`). [PR #8537](https://github.com/TanStack/router/pull/8537)
- Router: navigation rollback removed; errors in `beforeLoad`, loaders, and context now render at the failing route's error boundary instead of the root. Behavioral for us: role guards and `getUser` run in `beforeLoad`; cover error paths in e2e. [PR #8092](https://github.com/TanStack/router/pull/8092)
- Router 1.168.0 / Start 1.167.0: signal-based reactivity; `pendingMatches` and `cachedMatches` removed from router state. Not used. [PR #6704](https://github.com/TanStack/router/pull/6704)
- Global `createFileRoute`/`createLazyFileRoute` on `globalThis` removed. Not used (every route imports explicitly). [PR #7026](https://github.com/TanStack/router/pull/7026)
- Server route handlers receive params after `params.parse`. Not used (the `trpc/$` and `api/auth/$` splat routes have no parse). [PR #8434](https://github.com/TanStack/router/pull/8434)
- Other removals not used here: `skipRouteOnParseError` ([PR #7263](https://github.com/TanStack/router/pull/7263)), Link `isTransitioning` ([PR #8043](https://github.com/TanStack/router/pull/8043)), `preloadIntentProximity` ([PR #9031](https://github.com/TanStack/router/pull/9031)), router-plugin `enableRouteGeneration` ([PR #8737](https://github.com/TanStack/router/pull/8737)) and `plugin.hmr`/`HmrOptions`/`compilerPlugins` ([PR #8851](https://github.com/TanStack/router/pull/8851), [PR #8855](https://github.com/TanStack/router/pull/8855)); invalid custom server-function ids now fail the build ([PR #8858](https://github.com/TanStack/router/pull/8858)).
- Router 1.171.0: `useRouteContext` gains `structuralSharing`; tighter `select` typing under `defaultStructuralSharing`. Not used. [PR #9081](https://github.com/TanStack/router/pull/9081)
- No changes were found to `tanstackStart()` options, `createServerFn({ method })`, `createMiddleware().server`, `server.handlers`, `getRouter`/`Register`, or React `HeadContent`/`Scripts`. Start 1.170.1 depends on `@tanstack/react-start-rsc`; RSC is opt-in (`npm view @tanstack/react-start@1.170.1 dependencies`).
- Engines: `@tanstack/react-start` 1.170.1 requires Node ≥22.12.0; router-plugin 1.170.1 requires `^20.19 || >=22.12` (`npm view`).

Required changes: move to Vite 8 together with `@tailwindcss/vite` ≥4.2.2 and `@vitejs/plugin-react` (see below). Devtools 1.167.5 peers `@tanstack/router-core ^1.172.0`, which `@tanstack/react-router@1.171.0` provides.

`@tanstack/router-plugin` is declared in [apps/web/package.json](../../apps/web/package.json#L27) but never imported; Start brings in its own. Whether it can be removed was not verified.

**React Query integration.** `@tanstack/react-router-with-query` was deleted from the router repo in the query-integration restructure ([PR #4643](https://github.com/TanStack/router/pull/4643)); 1.130.17 is its last version, without an npm deprecation flag. The replacement is `@tanstack/react-router-ssr-query` with `setupRouterSsrQueryIntegration` ([integration docs](https://github.com/TanStack/router/blob/main/docs/router/integrations/query.md)). Not imported anywhere here: remove [apps/web/package.json](../../apps/web/package.json#L25). The [Start Query guide](https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/tanstack-query.md) creates the `QueryClient` inside `getRouter` to avoid sharing cache between SSR requests; ours is module-scoped at [router.tsx](../../apps/web/src/router.tsx#L18). Risk is low while queries run client-side, but it is a latent cross-request leak once loaders prefetch on the server. If `ssr-query` is adopted, pass `wrapQueryClient: false` to keep the existing `Wrap` with `TRPCProvider`.

**Cloudflare.** The official [Start hosting guide](https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/hosting.md) deploys to Workers with `@cloudflare/vite-plugin` (`cloudflare({ viteEnvironment: { name: "ssr" } })`) plus Wrangler and `main: "@tanstack/react-start/server-entry"`, with no Nitro. Nitro remains the generic path for Vercel/Node/Railway. `@cloudflare/vite-plugin` 2.0.0 (2026-12-08) reads only `cloudflare.config.ts` instead of Wrangler config files (`npx cf migrate`), drops Vite 6, defaults the entry Worker to the `ssr` environment, and replaces `CLOUDFLARE_ENV` with Vite `--mode` ([release](https://github.com/cloudflare/workers-sdk/releases/tag/%40cloudflare%2Fvite-plugin%402.0.0), [CHANGELOG](https://github.com/cloudflare/workers-sdk/blob/main/packages/vite-plugin-cloudflare/CHANGELOG.md)). TanStack's [Cloudflare example](https://github.com/TanStack/router/blob/main/examples/react/start-basic-cloudflare/package.json) still pins `^1.29.0`; the 1.x line is maintained (dist-tag `latest-1` = 1.72.2).

## Nitro

Sources: [v3.0.260415-beta](https://github.com/nitrojs/nitro/releases/tag/v3.0.260415-beta), [v3.0.260903-beta](https://github.com/nitrojs/nitro/releases/tag/v3.0.260903-beta), [v3.0.261029-rc](https://github.com/nitrojs/nitro/releases/tag/v3.0.261029-rc) and its [upgrade notes](https://github.com/nitrojs/nitro/blob/main/docs/9.blog/2.v3-rc.md), [v3.0.261211-rc](https://github.com/nitrojs/nitro/releases/tag/v3.0.261211-rc).

- 260415-beta: custom `moduleSideEffects` and `experimental.tsconfigPaths` removed.
- 260903-beta: new route-rule engine (`basicAuth` rule becomes middleware); ocache 0.3 defaults; no peer dependencies (supported builders `vite ^7 || ^8`); Cloudflare dev runs on Miniflare.
- 261029-rc: **Node ≥22.22.0**; the builder must be a devDependency; `experimental.vite.*` moves to `vite.*`; `rollup:*` hooks renamed `build:*`; `unenv` option split; `cloudflare_durable` merged into `cloudflare_module`; Vercel `future.nativeSWR` and `vercel.regions` removed; in-memory cache by default; srvx `FastResponse` becomes the global `Response` on Node presets.
- 261211-rc: H3 2.1 (`readBody()` rejects multipart with 415), build-time `HEAD` matching, WebSocket upgrades rejected on routes without hooks, ETag v2.

Affects us only through `nitro({ preset: "vercel" })` at [vite.config.ts](../../apps/web/vite.config.ts#L13); none of the removed options are used. The installed beta already peers `vite ^7 || ^8 || >=8.0.0-0`, so it does not block Vite 8 at install time. Following the platform direction, do not invest in the Vercel preset: keep the current pin during the refresh, bump to 261211-rc only if the Vite 8 build fails, and remove `nitro` ([package.json](../../apps/web/package.json#L36), [vite.config.ts](../../apps/web/vite.config.ts#L4)) in the Cloudflare migration.

## TanStack Query and Form

Sources: [query-core CHANGELOG](https://github.com/TanStack/query/blob/main/packages/query-core/CHANGELOG.md), [react-query CHANGELOG](https://github.com/TanStack/query/blob/main/packages/react-query/CHANGELOG.md), [devtools CHANGELOG](https://github.com/TanStack/query/blob/main/packages/react-query-devtools/CHANGELOG.md), [react-form CHANGELOG](https://github.com/TanStack/form/blob/main/packages/react-form/CHANGELOG.md), [form-core CHANGELOG](https://github.com/TanStack/form/blob/main/packages/form-core/CHANGELOG.md).

- Query 5.102.0 adds `queryClient.query`/`infiniteQuery` and **deprecates `fetchQuery`, `prefetchQuery`, `ensureQueryData`** (still functional) ([PR #10658](https://github.com/TanStack/query/pull/10658)). Affects us: [correction-form.tsx](../../apps/web/src/components/inventory/correction-form.tsx#L124), [encargo-revise-form.tsx](../../apps/web/src/components/encargos/encargo-revise-form.tsx#L152).
- 5.102.0 also removes experimental render-time prefetch, the `.promise` result property, and `experimental_beforeQuery`/`afterQuery`. Not used.
- 5.105.x: `fetchStatus`/`status` no longer accepted as `isFetching`/`isMutating` filters (types). Not used. 5.100.13 relies on built-in `NoInfer` (TS ≥5.4).
- Devtools 5.108.2 replaces goober with adopted stylesheets and deprecates `styleNonce`; browsers older than Safari 16.4 / Firefox 101 show unstyled devtools. Devtools 5.108.7 peers `@tanstack/react-query ^5.108.7` (`npm view`).
- Form: no breaking changes. 1.32.0 gives field-level defaults priority in `reset`/`isDefaultValue` and forbids Promise-returning sync validators; 1.33.1 deprecates `useStore` for `useSelector`. Our only form ([sign-in-form.tsx](../../apps/web/src/components/sign-in-form.tsx)) uses `useForm`, `form.Field`, `form.Subscribe`, and a zod `onSubmit` validator; not affected.

## tRPC

Sources: [tRPC releases](https://github.com/trpc/trpc/releases).

- 11.28.0 ("slightly breaking", [PR #8033](https://github.com/trpc/trpc/pull/8033)): new peer `@tanstack/react-query ^5.106.0`; async-generator queries stream through `streamedQuery`; links always receive an `AbortSignal`. Affects us through the peer (lock has 5.90.21). No streaming, subscriptions, or custom links are used.
- 11.35.0 deprecates the `createTRPCClient<AppRouter>()` and `createTRPCContext<AppRouter>()` generic forms in favor of `router: routerType<AppRouter>()` (added in 11.33); v12 removes them ([PR #8225](https://github.com/trpc/trpc/pull/8225), [PR #8221](https://github.com/trpc/trpc/pull/8221)). Affects us: [router.tsx](../../apps/web/src/router.tsx#L32), [utils/trpc.ts](../../apps/web/src/utils/trpc.ts#L5). Optional to migrate now.
- 11.15 adds opt-in server `maxBatchSize` ([PR #7191](https://github.com/trpc/trpc/pull/7191)); several server security fixes landed in the range.
- `fetchRequestHandler` ([trpc-route.ts](../../apps/web/src/server/trpc-route.ts#L6)), `httpBatchLink`, `initTRPC`, `createTRPCOptionsProxy` are unchanged. Peers `typescript >=5.7.2` (TS 7 satisfies it).
- Cloudflare: the [fetch adapter docs](https://trpc.io/docs/server/adapters/fetch) list Workers with an `export default { fetch }` example.

## Vite 8 and plugin-react 6

Sources: [Vite migration guide](https://vite.dev/guide/migration) ([markdown source](https://github.com/vitejs/vite/blob/main/docs/guide/migration.md)), [Vite CHANGELOG](https://github.com/vitejs/vite/blob/main/packages/vite/CHANGELOG.md), [plugin-react CHANGELOG](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/CHANGELOG.md).

Our [vite.config.ts](../../apps/web/vite.config.ts) sets only `plugins` and `server.port`, so most Vite 8 breaks do not touch config:

- Rolldown replaces Rollup and esbuild; Oxc does transforms and minification. Affects every build; no config to change.
- Default `build.target` rises to Chrome/Edge 111, Firefox 114, Safari 16.4. Affects us implicitly (no explicit target): the POS tablets and phones need those browser versions or an explicit `build.target`.
- Lightning CSS is the default CSS minifier (opt out with `build.cssMinify: "esbuild"`). Affects the Tailwind CSS output.
- CommonJS `default` import handling is now consistent (`legacy.inconsistentCjsInterop` restores the old behavior); format-sniffing of `browser` vs `module` fields removed; `require` of externalized modules is kept as `require`. Possibly affects CJS dependencies and SSR output; only a real build will tell.
- Deprecated/renamed, not used here: `esbuild` → `oxc`, `optimizeDeps.esbuildOptions` → `rolldownOptions`, `build.rollupOptions` → `rolldownOptions`, `build.commonjsOptions` no-op, object-form `manualChunks` removed, `transformWithEsbuild` deprecated (esbuild becomes an optional peer).
- Later minors: 8.1.0 renames `server.hmr` to `server.ws`; 8.2.0 removes the experimental tag from `resolve.tsconfigPaths` ([PR #23006](https://github.com/vitejs/vite/pull/23006)); 8.4.0 removes `optimizeDeps.rollupOptions`, replaces `css.devSourcemap` with `dev.sourcemap.css`, stops externalizing CSS in SSR, and adds `server.fs.strict: "extended"`; 8.4.1 treats `bun` as a runtime builtin. None configured here.
- Node `^20.19.0 || >=22.12.0`, unchanged from Vite 7.

**Native tsconfig paths.** Vite 8 has `resolve.tsconfigPaths: boolean` (default `false`), stable since 8.2.0; it does not apply inside `.less` files and only covers files in that tsconfig's `include` ([shared options](https://vite.dev/config/shared-options#resolve-tsconfigpaths)). Vite 8 warns when it detects `vite-tsconfig-paths`. TanStack's [Start + Cloudflare example config](https://github.com/TanStack/router/blob/main/examples/react/start-basic-cloudflare/vite.config.ts) uses it with no plugin. For us: remove `tsconfigPaths()` ([vite.config.ts](../../apps/web/vite.config.ts#L10)) and the dependency ([package.json](../../apps/web/package.json#L43)), add `resolve: { tsconfigPaths: true }`. `apps/web/tsconfig.json` includes all `@/` importers; `@alina/ui/*` also resolves through `packages/ui` package `exports`.

**vite-tsconfig-paths** if kept temporarily: 6.0.0 has "no intentional breaking changes" ([v6.0.0](https://github.com/aleclarson/vite-tsconfig-paths/releases/tag/v6.0.0)); 6.1.0 adds `importerFilter` ([v6.1.0](https://github.com/aleclarson/vite-tsconfig-paths/releases/tag/v6.1.0)); 7.0.0-rc moves to oxc-resolver and removes `parseNative` ([v7.0.0-rc.3](https://github.com/aleclarson/vite-tsconfig-paths/releases/tag/v7.0.0-rc.3)).

**@vitejs/plugin-react 6:** 6.0.0 removes Babel and the `babel` option (use `@rolldown/plugin-babel`; React Compiler moves to a Babel preset or the experimental `compiler: true` in 6.1.0), runs Fast Refresh through Oxc, and drops Vite ≤7. 6.3.1 registers `/@react-refresh` as safe; earlier 6.x breaks HMR under `server.fs.strict: "extended"`. Not affected: `viteReact()` has no options ([vite.config.ts](../../apps/web/vite.config.ts#L15)). Note 5.2.0 already peers `vite ^4 ... || ^8`, so Vite can move before the plugin.

**Cloudflare:** `@cloudflare/vite-plugin` added Vite 8 to its peer range in 1.29.0 and builds Workers at `es2026` on Vite 8 (1.63.1) ([CHANGELOG](https://github.com/cloudflare/workers-sdk/blob/main/packages/vite-plugin-cloudflare/CHANGELOG.md)).

## Tailwind CSS and tailwind-merge

Sources: [Tailwind CHANGELOG](https://github.com/tailwindlabs/tailwindcss/blob/main/CHANGELOG.md), tailwind-merge [v3.6.0](https://github.com/dcastil/tailwind-merge/releases/tag/v3.6.0), [3.7.0](https://github.com/dcastil/tailwind-merge/releases/tag/tailwind-merge@3.7.0), [3.7.1](https://github.com/dcastil/tailwind-merge/releases/tag/tailwind-merge@3.7.1), [3.7.2](https://github.com/dcastil/tailwind-merge/releases/tag/tailwind-merge@3.7.2), [3.7.3](https://github.com/dcastil/tailwind-merge/releases/tag/tailwind-merge@3.7.3).

- No Removed/Deprecated sections between Tailwind 4.2.2 and 4.3.5.
- 4.2.2 adds Vite 8 support to `@tailwindcss/vite` (#19790) and resolves tsconfig paths in `@import`. **Vite 8 requires ≥4.2.2.**
- 4.2.3 ignores `.env*` files during content scanning.
- 4.3.1 emits `0`/`var(--spacing)` instead of `calc(...)` for some margins (same rendering).
- 4.3.2: `@source` patterns no longer scan unrelated sibling files. Check affected: [globals.css](../../packages/ui/src/styles/globals.css#L4) uses `@source "../../../apps/**/*.{ts,tsx}"`; compare generated CSS for missing classes.
- 4.3.3 fixes hue shifts of achromatic colors in `oklch` mixes (our theme uses oklch); 4.3.4 stops generating utilities with ignored modifiers (none found).
- Version ranges: catalog [package.json](../../package.json#L20) and [apps/web/package.json](../../apps/web/package.json#L21) say `^4.1.18`; raise to `^4.3.5`.
- tailwind-merge: 3.6.0 supports Tailwind 4.3; 3.7.x refines conflicts (3.7.1's `leading-*` change is reverted in 3.7.2; 3.7.3 puts `truncate` in its own group). Used only via `twMerge(clsx(...))` in `packages/ui/src/lib/utils.ts` with no custom config; no conflicting combinations found. Range in [packages/ui/package.json](../../packages/ui/package.json#L29) is `^3.3.1`.

## TypeScript

Sources: [TS 6.0 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/), [TS 7.0 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/), [TS 7.1 beta](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-beta/), [typescript-go CHANGES.md](https://github.com/microsoft/typescript-go/blob/main/CHANGES.md). Registry: 6.0.2 (2026-03-23), 6.0.3, 7.0.2 (2026-07-08, `latest`), 7.1.0-beta, 7.1.1-rc.

**6.0 changes.** New defaults (`strict` true, `module` esnext, floating `target`, `noUncheckedSideEffectImports` true, `types` `[]`, `rootDir` = tsconfig dir, `dom` includes `dom.iterable`) do not change our results: every tsconfig sets `strict`, `module`, `target`, and `types` explicitly. Deprecations (silenced only with `ignoreDeprecations: "6.0"`):

- **`baseUrl` is deprecated.** Affects us: [apps/web/tsconfig.json](../../apps/web/tsconfig.json#L23) and [packages/ui/tsconfig.json](../../packages/ui/tsconfig.json#L4); 6.0.3 stops with TS5101.
- `esModuleInterop`/`allowSyntheticDefaultImports` can no longer be false; ours are true ([tsconfig.base.json](../../packages/config/tsconfig.base.json#L12)), so they become redundant.
- Not used: `target: es5`, `downlevelIteration`, `moduleResolution node/node10/classic`, `module amd/umd/system/none`, `outFile`, namespace-style `module Foo {}`, import `asserts`.
- A codemod exists: [ts5to6](https://github.com/andrewbranch/ts5to6).

**7.0** is the native Go port (about 10x faster, parallel checking). Code that compiles on 6.0 with `stableTypeOrdering` and without `ignoreDeprecations` should compile identically; every 6.0 deprecation becomes a hard error. 7.0 **ships no JavaScript compiler API**: the 7.0.2 package's main entry exposes only `version`/`versionMajorMinor`, and the only binary is `tsc` (no `tsserver`). 7.1 adds a new, different API under `typescript/sync`, `/async`, `/fs`, `/ast`. Side-by-side use is supported through `@typescript/typescript6` (bin `tsc6`, re-exports the 6.0 API), e.g. `"typescript": "npm:@typescript/typescript6@^6.0.2"` plus `"@typescript/native": "npm:typescript@^7.0.2"`; that package has no `lib/tsserver.js`.

**Tooling compatibility (checked against registry metadata and installed sources):**

- `@tanstack/router-generator`/`router-plugin`: no `typescript` dependency (Babel/recast). Not affected.
- `drizzle-kit` 0.31.x: depends on esbuild/tsx/brocli only. Not affected.
- `shadcn`: uses ts-morph, which bundles its own TypeScript (ts-morph 28 bundles 6.0.2 in shadcn 4.24.1). Not affected.
- `vite-tsconfig-paths` 5.x: uses the pure-JS tsconfck parser unless `parseNative` is set; we pass no options. Moot once replaced by `resolve.tsconfigPaths`.
- oxlint type-aware linting (`oxlint-tsgolint`) is built on typescript-go, targets TS 7, and does not support `baseUrl` ([oxc type-aware docs](https://oxc.rs/docs/guide/usage/linter/type-aware)). Not enabled here today.
- Ultracite 8.3.2 has no `typescript` dependency or peer. tRPC peers `>=5.7.2`, t3-env `>=5.0.0`: satisfied.
- Editors: VS Code needs the `TypeScriptTeam.native-preview` extension (built-in support was announced but not confirmed shipped; [VS Code blog](https://code.visualstudio.com/blogs/2026/06/26/iterating-faster-with-ts-7)). Zed's default vtsls/typescript-language-server do not support TS 7 and fall back to a bundled TS; TS 7 needs the `tsgo` extension ([zed#60761](https://github.com/zed-industries/zed/issues/60761)). Our `.zed/settings.json` configures only vtsls and typescript-language-server.

**Scratch experiment** (real `tsc -p <workspace> --noEmit` per workspace against 5.9.3, 6.0.3, 7.0.2, 7.1.1-rc):

| Workspace | 5.9.3 | 6.0.3 | 7.0.2 / 7.1.1-rc |
| --- | --- | --- | --- |
| `apps/web` | pass | TS5101 `baseUrl`; pass without it | TS5102 `baseUrl` removed; pass without it (about 1.3 s vs 7.3 s on 5.9) |
| `packages/ui` | pass | same as web | same as web |
| `packages/db` | pass | pass | **TS2883** at [src/index.ts](../../packages/db/src/index.ts#L6): inferred `db` type cannot be named without a reference to `Pool` in Bun's isolated `node_modules` layout ([typescript-go#3596](https://github.com/microsoft/typescript-go/issues/3596)) |
| api, auth, env, realtime | pass | pass | pass |

Bun 1.4.5 resolves `paths` without `baseUrl` for `bun run` and `bun test` (tested), and `@types/bun` 1.4.5 and `@types/react` 19.3.3 typecheck on 5.9, 6.0, 7.0, and 7.1-rc.

Required changes for 7.0 (all also valid on 5.9):

1. Delete `"baseUrl": "."` in both tsconfigs; the `paths` entries are already relative.
2. In [packages/db/tsconfig.json](../../packages/db/tsconfig.json#L4), remove the unused `declaration`/`declarationMap`/`composite`/`outDir`/`sourceMap` (exports point to `src/*.ts` and `check-types` is `--noEmit`; the same dead config exists in api, auth, realtime), or annotate `db` explicitly.
3. Set `typescript` to `^7.0.2` in every workspace (preferably through the catalog).
4. Optional: drop redundant `esModuleInterop`/`allowSyntheticDefaultImports` and `DOM.Iterable`.

Recommendation: **7.0.2**. 6.0.x needs the same `baseUrl` fix, avoids only the `packages/db` fix, and matters only for tools that load the old JS API; none here do. If such a tool appears, use the `@typescript/typescript6` alias. The main cost of 7.0 is editor setup, not the compiler. Workers builds use Vite, not `tsc`; with `types` defaulting to `[]`, Workers types will need an explicit `types` entry later.

## shadcn CLI, lucide-react, Base UI

**shadcn 3.8.5 → 4.24.1.** The only runtime use is `@import "shadcn/tailwind.css"` in [globals.css](../../packages/ui/src/styles/globals.css#L3); between these versions that file only gains utilities (`scroll-fade-*`, `shimmer*`), none used. CLI changes ([4.0.0 release](https://github.com/shadcn-ui/ui/releases/tag/shadcn%404.0.0), [CLI v4 changelog](https://ui.shadcn.com/docs/changelog/2026-03-cli-v4)):

- `--base-color`, `--src-dir`, `--no-base-style`, `--css-variables` deprecated; `create` aliases `init`; new `--preset`, `--monorepo`, `--dry-run`/`--diff`.
- `--radius` steps are multiplied rather than added. This only affects newly generated CSS.
- 4.22.0: `shadcn/schema` exports Zod 4 schemas ([release](https://github.com/shadcn-ui/ui/releases/tag/shadcn%404.22.0)).
- Registry components now import `cn` from the `cn` npm package ([changelog](https://ui.shadcn.com/docs/changelog/2026-09-cn)). Affects future `shadcn add` runs, which would bypass `@alina/ui/lib/utils` unless `npx shadcn migrate cn` is run or the import is fixed by hand.
- Base UI is now the default ([changelog](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default)).
- Both `components.json` files validate against the current [schema](https://ui.shadcn.com/schema.json); `base-lyra`, `menuColor`, `menuAccent`, `registries` remain valid.
- The registry's base-lyra [sheet](https://ui.shadcn.com/r/styles/base-lyra/sheet.json) is now built on `@base-ui/react/dialog`; ours uses `Drawer`, so `shadcn add sheet --diff` will show a large drift.
- `shadcn` is a heavy CLI (ts-morph, Babel, undici, an MCP server) listed as a runtime dependency in [packages/ui/package.json](../../packages/ui/package.json#L27). Move it to `devDependencies`, or run `npx shadcn eject` to copy the CSS and drop the package ([eject changelog](https://ui.shadcn.com/docs/changelog/2026-05-shadcn-eject)). Requires Node ≥20.18.1.

**lucide-react 0.546.0 → 1.91.0.** 1.0 removes brand icons and the UMD build and sets `aria-hidden` by default ([1.0.1 notes](https://github.com/lucide-icons/lucide/releases/tag/1.0.1), [migration](https://lucide.dev/guide/react/migration), [version 1 guide](https://lucide.dev/guide/version-1)); 1.86.0 drops it only when an accessibility prop is set ([1.86.0](https://github.com/lucide-icons/lucide/releases/tag/1.86.0)). Renames since 0.546: `Fingerprint` → `FingerprintPattern` ([0.554.0](https://github.com/lucide-icons/lucide/releases/tag/0.554.0)), `*-alert`/`*-warning` → `*-exclamation-point` ([1.68.0](https://github.com/lucide-icons/lucide/releases/tag/1.68.0)), old `trash` removed and `trash-2` renamed `trash` ([1.41.0](https://github.com/lucide-icons/lucide/releases/tag/1.41.0)); `absoluteStrokeWidth` deprecated for `nonScalingStroke` ([1.53.0](https://github.com/lucide-icons/lucide/releases/tag/1.53.0)). All 63 icon names imported across 38 files exist in the 1.91.0 type declarations (checked against the tarball). Several are now non-deprecated aliases: `Trash2`, `History`, `AlertTriangle`/`TriangleAlertIcon`, `BarChart3`, `Loader2`/`Loader2Icon`, `MoreVertical`, `Grid3X3`. No brand icons, no `.lucide-*` class selectors; `packages/ui` components typecheck with 1.91.0. Only the catalog entry ([package.json](../../package.json#L15)) changes.

**@base-ui/react 1.3.0 → 1.9.0.** Sources: [v1.4.0](https://github.com/mui/base-ui/releases/tag/v1.4.0) through [v1.9.0](https://github.com/mui/base-ui/releases/tag/v1.9.0).

- The only marked breaking changes are in OTP Field (`sanitizeValue` → `normalizeValue` in 1.5; `OTPFieldPreview` → `OTPField` in 1.6). Not used.
- **Affects us:** since 1.4.0, a `Drawer.Popup` without `Drawer.Viewport` logs a dev `console.error`; without the viewport, swipe handling and touch scroll locking are off. Our Sheet ([sheet.tsx](../../packages/ui/src/components/sheet.tsx#L79)) has no viewport; wrapping the popup fixes both.
- Behavior fixes in components we use: Select `readOnly` can open the popup (1.8); Tabs `onValueChange` fires on automatic selection (1.5); Checkbox/Switch `aria-label` wins over an associated label (1.9; no instance has both); ScrollArea viewport loses its presentational role (1.9); per-element `render` callback typings (1.7; we pass elements).
- Optional peers `date-fns`/`@date-fns/tz` were added in 1.4.1. `unstable-use-media-query` ([use-media-query.ts](../../packages/ui/src/hooks/use-media-query.ts#L1)) still exists.
- Top-level `packages/ui` components pass `tsc --strict` against 1.9.0 (scratch check; `pos/` and `skeletons/` not checked). The range in [packages/ui/package.json](../../packages/ui/package.json#L20) is `^1.0.0`.

## recharts

Sources: [3.0 migration guide](https://github.com/recharts/recharts/wiki/3.0-migration-guide), [v3.0.0](https://github.com/recharts/recharts/releases/tag/v3.0.0), [v3.0.1](https://github.com/recharts/recharts/releases/tag/v3.0.1), [v3.3.0](https://github.com/recharts/recharts/releases/tag/v3.3.0), [v3.7.0](https://github.com/recharts/recharts/releases/tag/v3.7.0), [README](https://github.com/recharts/recharts/blob/main/README.md). recharts 2.15.4 is marked deprecated on npm ("1.x and 2.x branches are no longer active").

Used only in [reportes.tsx](../../apps/web/src/routes/admin/reportes.tsx), where every chart part is wrapped in `React.lazy(() => import("recharts").then(...))`:

- **State rewrite: chart children no longer need to be direct recharts elements.** In a scratch jsdom render, recharts 2.15.4 drew an empty SVG for these lazy-wrapped children (no bars, lines, axes, grid, or legend), while 3.11.3 rendered them, including inside `ResponsiveContainer`. This suggests the report charts may be empty today; not confirmed in a browser.
- `labelFormatter` now receives a `ReactNode` label: `(label: string) => ...` at [reportes.tsx](../../apps/web/src/routes/admin/reportes.tsx#L375) fails `tsc` against 3.11.3 (TS2322). Drop the `string` annotation.
- `Bar` is a proper component type: the `as unknown as React.ComponentType<BarProps>` cast at [reportes.tsx](../../apps/web/src/routes/admin/reportes.tsx#L50) is unnecessary; `BarProps` is still exported.
- `react-is` moved from dependency to required peer matching the React version. Add `react-is` to `apps/web`.
- `accessibilityLayer` defaults to on (each chart SVG becomes a tab stop); legend order may change (new `itemSorter`); z-order follows render order (z-index system from 3.4); `CartesianGrid` background draws below grid lines. Cosmetic/a11y changes affecting all three charts.
- `ResponsiveContainer` keeps working through 3.x; charts also accept a `responsive` prop (3.3.0). Uses at lines 232, 357, 569 work unchanged.
- Removed APIs not used here: `CategoricalChartState`, `Customized` props, `activeIndex`, `alwaysShow`, `isFront`; `TooltipProps` → `TooltipContentProps` for `content`; `Cell` deprecated (3.7.0).
- Pre-existing bug surfaced by the review (not caused by the upgrade): tooltip formatters at [L252](../../apps/web/src/routes/admin/reportes.tsx#L252) and [L584](../../apps/web/src/routes/admin/reportes.tsx#L584) compare `name` to `"quantity"`/`"revenue"`, but recharts passes the series `name` prop (`"Cantidad"`, `"Ingresos"`, `"Órdenes"`), so the branches never match.

Target 3.11.3 plus `react-is` `^19`. Cloudflare: client-only rendering.

## better-auth

Sources: [releases](https://github.com/better-auth/better-auth/releases), [1.6 blog](https://better-auth.com/blog/1-6), [1.7 blog](https://better-auth.com/blog/1-7), [1.7 upgrade guide](https://better-auth.com/docs/guides/1-7-upgrade-guide), [security release 2026-11-03](https://better-auth.com/blog/security-release-2026-11-03). Pinned exact at [package.json](../../package.json#L14).

**1.5.3–1.5.6** (patches): password-reset origin check (1.5.5; no reset flow here); client keeps stale session data on network errors (1.5.5) and `throw: true` fixed during refresh (1.5.6) — mild relevance to [middleware/auth.ts](../../apps/web/src/middleware/auth.ts#L10). ([v1.5.5](https://github.com/better-auth/better-auth/releases/tag/v1.5.5), [v1.5.6](https://github.com/better-auth/better-auth/releases/tag/v1.5.6))

**1.6.0** ([release](https://github.com/better-auth/better-auth/releases/tag/v1.6.0)):

- Breaking: `session.freshAge` measured from `createdAt` instead of `updatedAt`. Not used.
- Password hashing moves to non-blocking scrypt (#8685); the release notes do not say whether the hash format changed. Existing passwords must be verified after upgrading.
- Drizzle adapter `IS NULL` and date-transform fixes. Transparent.

**Notable 1.6.x patches:** 1.6.16 checks admin permissions on role/ban/email fields in `create-user`/`update-user` and prevents `data` from overriding protected fields; our calls in [usuarios.tsx](../../apps/web/src/routes/admin/usuarios.tsx#L147) remain valid, and header-less server calls in seed scripts still skip the check ([v1.6.16](https://github.com/better-auth/better-auth/releases/tag/v1.6.16)). 1.6.21 applies admin bans immediately even with cookie cache; 1.6.12 makes `getTrustedOrigins` respect dynamic `baseURL.protocol` and makes `better-call` a peer.

**1.7.0** ([release](https://github.com/better-auth/better-auth/releases/tag/v1.7.0), upgrade guide):

- **Dynamic `baseURL` ignores `x-forwarded-*` headers by default** (#9134); opt in with `advanced.trustedProxyHeaders`. Affects us: [auth index](../../packages/auth/src/index.ts#L33) uses `allowedHosts` + `protocol: "auto"` with a `fallback`, so it fails safe. Only a proxy that passes the public host solely via `x-forwarded-host` needs the opt-in.
- `account.issuer` was required in 1.7.0–1.7.2 and reverted in 1.7.3, which restored the 1.6 account schema ([v1.7.3](https://github.com/better-auth/better-auth/releases/tag/v1.7.3)). Do not install 1.7.0–1.7.2.
- `experimental.joins` → `advanced.database.joins`; secondary/rate-limit storage contracts changed; `getIp` → `getIP`. Not used. OAuth/OIDC/MCP/SCIM/2FA breaks do not apply.
- Drizzle adapter: new `relations-v2` entry; `schemaName` option; throws on invalid affected-row counts. The `auth` CLI needs Node 22.12+.

**Notable 1.7.x patches:**

- **1.7.3 enables schema validation at initialization by default, including production, and rejects auth requests on detected mismatches** ([v1.7.3](https://github.com/better-auth/better-auth/releases/tag/v1.7.3)); disable with `advanced.database.validateSchema: false`. Affects us: [schema/auth.ts](../../packages/db/src/schema/auth.ts) must match. The admin plugin fields at 1.7.30 are unchanged (`role`, `banned`, `banReason`, `banExpires`, `impersonatedBy`), so it is expected to pass. Not run.
- 1.7.15 keeps headers set by `hooks.before`; 1.7.16 requires `set-phone` permission for phone changes (`adminAc` includes it); 1.7.28/1.7.29 fix duplicate `@better-auth/core` copies.

**Security advisories** fixed only on 1.7.x (none exploitable with our features): GHSA-965c-763c-88jm (critical; magic-link/OAuth/OAuth-proxy), GHSA-r4xp-prcw-77qf, GHSA-fvxx (secondary storage/cookie cache; fixed 1.7.16), GHSA-hwq2, GHSA-9hm7 (email change, OAuth email). Their affected ranges include 1.6.35.

**Imports at 1.7.30:** `better-auth/adapters/drizzle` still works (re-exports `@better-auth/drizzle-adapter`, now a separate package pinned exactly by `better-auth`); `better-auth/api` still exports `APIError` and `createAuthMiddleware`; `better-auth/plugins/access`, `better-auth/plugins/admin/access`, `better-auth/client/plugins` unchanged.

**Pre-existing issue found during review (both versions, not runtime-verified):** the self-mutation guard at [auth index](../../packages/auth/src/index.ts#L68) reads `ctx.context.session` inside a global `hooks.before`, but at 1.7.30 that value is populated by `getSessionFromCtx`/`sessionMiddleware`, which run after the hook, so the guard probably never fires. The admin plugin itself blocks self-ban and self-removal (`YOU_CANNOT_BAN_YOURSELF`, `YOU_CANNOT_REMOVE_YOURSELF`), but nothing blocks `/admin/set-role` on oneself. Use `getSessionFromCtx(ctx)` and add a test.

**Required changes:** `drizzle-orm` ≥0.45.2 (peer); catalog `zod` ≥4.6.6 (dependency, to keep one copy); keep the exact pin and bump any directly installed `@better-auth/*` in lockstep; run `npx auth@latest generate` and expect no schema diff; regression-test sign-in, sign-out, sessions, and every admin action.

**Cloudflare / Turso:** the [Cloudflare guide](https://better-auth.com/docs/guides/cloudflare) requires `nodejs_compat` (default from compatibility date 2026-08-04), recommends `ipAddressHeaders: ["cf-connecting-ip"]`, `advanced.backgroundTasks.handler` with `waitUntil`, and HTTP drivers instead of pooled TCP clients. Drizzle with `provider: "sqlite"` is documented ([Drizzle adapter](https://better-auth.com/docs/adapters/drizzle)); libSQL is otherwise covered via the Kysely `LibsqlDialect`. Workers fixes exist only on 1.7.x: async-context loss (1.7.2), D1 schema validation (1.7.6), hanging requests (1.7.21), and a cold-start error with telemetry and no static `baseURL` (1.7.22), which matches our dynamic `baseURL`. Drizzle v1 requires the `relations-v2` adapter entry. **Target 1.7.30 exact**; 1.8.0 is beta.

## Drizzle ORM and drizzle-kit

Sources: [0.45.2](https://github.com/drizzle-team/drizzle-orm/releases/tag/0.45.2), [0.45.3](https://github.com/drizzle-team/drizzle-orm/releases/tag/0.45.3), [0.45.4](https://github.com/drizzle-team/drizzle-orm/releases/tag/0.45.4), [kit 0.31.10](https://github.com/drizzle-team/drizzle-orm/releases/tag/drizzle-kit%400.31.10), [kit 0.31.11](https://github.com/drizzle-team/drizzle-orm/releases/tag/drizzle-kit%400.31.11), [v0→v1 changes](https://orm.drizzle.team/docs/v0-v1-changes), [upgrade to v1](https://orm.drizzle.team/docs/upgrade-v1), [relations v1→v2](https://orm.drizzle.team/docs/relations-v1-v2), [v1.0.0-rc.5](https://github.com/drizzle-team/drizzle-orm/releases/tag/v1.0.0-rc.5), [v1.0.0-rc.6](https://github.com/drizzle-team/drizzle-orm/releases/tag/v1.0.0-rc.6).

**0.45.x / 0.31.x patches:**

- 0.45.2: **security fix CVE-2026-39356 (high)**: `sql.identifier()` and `sql.as()` did not escape values ([GHSA-gpj5-g38j-94v9](https://github.com/drizzle-team/drizzle-orm/security/advisories/GHSA-gpj5-g38j-94v9)). Our only `sql.identifier` is in an integration test with constant names, but the installed version is vulnerable. Also the floor for better-auth 1.7.
- 0.45.3 adds a Netlify DB driver; 0.45.4 uses prepared statements on explicit `.prepare(name)` for postgres-js. Not used.
- kit 0.31.10 switches the loader from esbuild-register to tsx, launches natively under Bun, and adds errors for non-TTY environments. Possibly affects `db:push` run through turbo's TUI: an interactive prompt may now error instead of hanging. Not verified.
- kit 0.31.11 warns when a migration is silently skipped. Our migrations are hand-written SQL with no journal.

**drizzle-orm v1 status:** npm `latest` is still 0.45.4; `rc` is 1.0.0-rc.6 (2026-11-20). No GA date is announced. The RCs keep breaking: rc.5 lists about 25 [BREAKING] items and rc.6 has its own breaking section (codec rework, cast codecs removed, query cache removed, ESM-only, Node `^20.19 || >=22.12`).

v0 → v1 breaking changes and their cost here:

- Relational Queries v1 removed from drivers (PG rc.1, MySQL rc.3, SQLite rc.4); `schema` option removed from `DrizzleConfig` (rc.5); `relations()` replaced by `defineRelations(schema, r => ...)` (`fields/references` → `from/to`, `relationName` → `alias`, `through` for many-to-many); `drizzle(url, { relations })`. Affects us: **22 `relations()` definitions in 6 schema files** (e.g. [encargos.ts](../../packages/db/src/schema/encargos.ts#L409), [pos.ts](../../packages/db/src/schema/pos.ts#L112), [orders.ts](../../packages/db/src/schema/orders.ts#L100), [auth.ts](../../packages/db/src/schema/auth.ts#L81)) and `drizzle(env.DATABASE_URL, { schema })` at [db index](../../packages/db/src/index.ts#L6).
- `where` becomes an object filter (`{ id: 1 }`, `AND`/`OR`/`NOT`/`RAW`); explicit `undefined` throws. Affects us: about 60 `db.query`/`tx.query` `findMany`/`findFirst` call sites across 13 files (largest: `orders/mutations.ts`, `products.ts`, `orders/queries.ts`, `cash-shifts.ts`), with roughly 66 `where:` clauses passing SQL expressions. Callback `orderBy` and most `with` blocks survive.
- Migrations folder v3 (folder per migration, no `_journal.json`, `drizzle-kit up` converter, `drop` removed). Not relevant: no journal, and migrations will be rewritten for SQLite.
- PG-only: `push`/`pull` manage all schemas; `.enableRLS()` deprecated (31 calls); index `.concurrently()` removed. Moot after leaving Postgres.
- Validators move into the ORM (`drizzle-orm/zod` etc.). Not used.
- rc.6 SQLite: integer `sql` fields without `.mapWith()` return `bigint` on several SQLite drivers. A future gotcha for the Turso schema.

**libSQL / Turso / Cloudflare:** both 0.45.4 and v1 ship `drizzle-orm/libsql` (`/web`, `/http`, `/ws`, `/node`, `/wasm`), `drizzle-orm/d1`, `drizzle-orm/durable-sqlite`; drizzle-kit has `dialect: "turso"` in both lines. Only v1 adds `@tursodatabase/*` drivers (`tursodatabase`, `tursodatabase-serverless` from rc.4, `tursodatabase-sync`) ([connect Turso Database](https://orm.drizzle.team/docs/connect-turso-database), [connect Turso/libSQL](https://orm.drizzle.team/docs/connect-turso)). For Workers, `drizzle-orm/libsql/web` with `@libsql/client/web` (latest 0.18.0) works on either line.

**Recommendation:** 0.45.4 and kit 0.31.11 now (CVE and better-auth peer; no code change). Do not move to v1 in this refresh: it is still an RC that breaks between RCs, and the RQB v2 rewrite would be done twice (once on pg-core, again on sqlite-core). Decide v1 vs 0.45 inside the Turso migration spec, when the schema, relations, and migrations are rewritten anyway.

## Test, dev, and tooling packages

**jsdom 26.1.0 → 31.0.1 (not 31.3.0).** Changes: 27.0 makes `click()` fire `PointerEvent`, adds `window.PointerEvent`, new selector engine ([v27.0.0](https://github.com/jsdom/jsdom/releases/tag/v27.0.0)); 28.0 reworks resource loading on undici ([v28.0.0](https://github.com/jsdom/jsdom/releases/tag/v28.0.0)); 29.0 rewrites CSSOM ([v29.0.0](https://github.com/jsdom/jsdom/releases/tag/v29.0.0)); 30.0 raises Node to `^22.22.2 || ^24.15.0 || >=26` ([v30.0.0](https://github.com/jsdom/jsdom/releases/tag/v30.0.0)); 31.0 moves canvas to `@napi-rs/canvas`, adds a new CSS engine, and can return a half-parsed document while a blocking script is pending ([v31.0.0](https://github.com/jsdom/jsdom/releases/tag/v31.0.0)); 31.1 adds `window.matchMedia` ([v31.1.0](https://github.com/jsdom/jsdom/releases/tag/v31.1.0)). **Under Bun, jsdom ≥31.1.0 throws on every `new JSDOM()`** because Bun's built-in undici shim lacks `interceptors.decompress` ([oven-sh/bun#50422](https://github.com/oven-sh/bun/issues/50422), open; filed 2026-12-11). jsdom ≥30.1 also needs Bun ≥1.4.4 ([oven-sh/bun#45102](https://github.com/oven-sh/bun/issues/45102)); we run 1.4.5. Our [test/jsdom.ts](../../apps/web/src/test/jsdom.ts#L22) uses only `new JSDOM(html)` without scripts or canvas; the `PointerEvent ?? MouseEvent` and `matchMedia` fallbacks keep working. Pin `31.0.1` exactly until the Bun fix ships. `@types/jsdom` 30.0.0 is the latest.

**web-vitals:** never imported (only [package.json](../../apps/web/package.json#L62)). Remove instead of upgrading (v6 changes: [upgrading to v6](https://github.com/GoogleChrome/web-vitals/blob/main/docs/upgrading-to-v6.md)).

**dotenv 17.3.1 → 18.0.10** ([CHANGELOG](https://github.com/motdotla/dotenv/blob/master/CHANGELOG.md)): 18.0.0 removes preloading (`node -r dotenv/config`, `dotenv_config_*` args) in favor of `dotenv run`, prints to stderr, drops `.env.vault`; 18.0.4 makes `import "dotenv/config"` quiet ([config.js](https://github.com/motdotla/dotenv/blob/v18.0.10/config.js)). No code change: [env/server.ts](../../packages/env/src/server.ts#L1) and the `dotenv.config({ path })` calls in `drizzle.config.ts` and seed scripts are unaffected. Cloudflare: `import "dotenv/config"` in `packages/env/src/server.ts` reaches the server bundle through `@alina/db` and `@alina/auth`; it must go before the Workers move. Workers read variables from `env` bindings, `cloudflare:workers`, or `process.env` with `nodejs_compat` ([environment variables](https://developers.cloudflare.com/workers/configuration/environment-variables/), [process](https://developers.cloudflare.com/workers/runtime-apis/nodejs/process/)). Bun already loads `.env` itself ([Bun docs](https://bun.com/docs/runtime/environment-variables)).

**react-grab 0.1.28 → 0.2.0; @react-grab/mcp → remove.** 0.2.0 removes the Style action/panel; importing still auto-starts and sets `window.__REACT_GRAB__` ([release](https://github.com/aidenybai/react-grab/releases/tag/react-grab%400.2.0)). `packages/mcp` was deleted and replaced by a skill ([PR #423](https://github.com/aidenybai/react-grab/pull/423)); `@react-grab/mcp` 0.1.37 is final and pins `react-grab 0.1.37` exactly, which would install a second copy. No react-grab MCP server is configured. Change [__root.tsx](../../apps/web/src/routes/__root.tsx#L61) to import only `react-grab` and remove [the dependency](../../apps/web/package.json#L49).

**@playwright/test 1.59.1 → 1.66.0.** 1.60 removes `ariaRef`, `exposeBinding` `handle`, `connect` `logger`, `videosPath`/`videoSize` ([v1.60.0](https://github.com/microsoft/playwright/releases/tag/v1.60.0)); 1.62/1.63 drop Debian 11 and Ubuntu 20.04 ([v1.62.0](https://github.com/microsoft/playwright/releases/tag/v1.62.0), [v1.63.0](https://github.com/microsoft/playwright/releases/tag/v1.63.0)); 1.64 makes `devices[...]` emulate `screen` and hidden-iframe elements count as hidden ([v1.64.0](https://github.com/microsoft/playwright/releases/tag/v1.64.0)); 1.65 waits for elements to stop being `inert`, applies RFC 6265 cookie matching, loads `.css` imports in tests as empty, and stops testing Node 20 ([v1.65.0](https://github.com/microsoft/playwright/releases/tag/v1.65.0)); 1.66 awaits async `waitForFunction` predicates and changes the cookie default path ([v1.66.0](https://github.com/microsoft/playwright/releases/tag/v1.66.0)). Possibly affects us: `devices["Desktop Chrome"]` at [playwright.config.ts](../../apps/web/playwright.config.ts#L29) and the `inert` wait with Base UI dialogs. CI runs ubuntu-24.04. No config change expected; run the suite.

**turbo 2.8.17 → 2.11.14.** 2.9 deprecates `--parallel`, `--no-cache`, `--remote-only`, daemon flags, `turbo-ignore`, `turbo scan`, and adds `futureFlags` ([2.9 post source](https://github.com/vercel/turborepo/blob/main/apps/docs/content/blog/2-9.mdx)); 2.10 adds graceful shutdown and object-form `inputs` ([2.10](https://github.com/vercel/turborepo/blob/main/apps/docs/content/blog/2-10.mdx)); 2.11 supports `devEngines.packageManager` and announces that a future major drops top-level `packageManager` ([2.11](https://github.com/vercel/turborepo/blob/main/apps/docs/content/blog/2-11.mdx)). Nothing deprecated is used in [turbo.json](../../turbo.json), scripts, or CI. Optional: update `$schema` (`turbo.build/schema.json` now redirects to `turborepo.dev/schema.json`).

**react / react-dom 19.2.4 → 19.3.1.** 19.3.0 has no breaking section; it adds `<ViewTransition>` and Fragment refs, renders transitions independently, batches `resize` updates per frame, and adds a dev warning for conditional `use()` ([CHANGELOG](https://github.com/facebook/react/blob/main/CHANGELOG.md)); 19.3.1 changes only the Server Components transport ([v19.3.1](https://github.com/facebook/react/releases/tag/v19.3.1)). Behavior reaches us through router transitions only. `react-dom@19.3.1` peers `react ^19.3.1`; bump `@types/react` 19.3.3 and `@types/react-dom` 19.3.0.

**zod 4.3.6 → 4.6.7.** 4.4: tuple defaults in output, `.merge()` throws on refined schemas, stricter `base64`/`httpUrl` ([v4.4.0](https://github.com/colinhacks/zod/releases/tag/v4.4.0)); 4.5: `z.iso.datetime()` requires seconds, string length counts code points, record/intersection key handling matches TS, `__proto__` stripped ([v4.5.0](https://github.com/colinhacks/zod/releases/tag/v4.5.0)); 4.6: lazy `safeParse` errors, numeric enum `.options` without reverse mappings, changed `email`/`emoji`/`base64` patterns ([v4.6.0](https://github.com/colinhacks/zod/releases/tag/v4.6.0)); 4.6.4: `z.url()` uses `URL.canParse` ([v4.6.4](https://github.com/colinhacks/zod/releases/tag/v4.6.4)). Checked: `z.iso.datetime()` at [validation.ts](../../packages/api/src/lib/inventory/validation.ts#L313) receives `toISOString()` values (with seconds); `z.url()` in [env](../../packages/env/src/server.ts) gets full URLs; no `.merge`, tuples, or numeric enums. Cloudflare: zod skips `new Function` when the user agent contains "Cloudflare" ([util.ts](https://github.com/colinhacks/zod/blob/v4.6.7/packages/zod/src/v4/core/util.ts)); avoid `z.compile()`.

**@t3-oss/env-core 0.13.11:** tree-shakeable zod imports only ([release](https://github.com/t3-oss/t3-env/releases/tag/%40t3-oss%2Fenv-core%400.13.11)). On Workers, `runtimeEnv: process.env` needs `nodejs_compat`; whether `process.env` is populated at module top level, where `createEnv` runs, was not confirmed.

**oxfmt 0.80 → 0.82:** 0.81 routes Angular files through the HTML formatter, rewrites TOML formatting, stops formatting extension-less `README` as Markdown, and changes some JS/CSS comment and condition output ([oxfmt 0.81.0](https://github.com/oxc-project/oxc/releases/tag/oxfmt_v0.81.0)); 0.82 is features and fixes ([0.82.0](https://github.com/oxc-project/oxc/releases/tag/oxfmt_v0.82.0)). Within Ultracite 8.3.2's `>=0.71 <1`. Expect a small diff from `bunx ultracite fix`.

**@types/bun 1.4.5:** matches the runtime already in use (`packageManager: bun@1.4.5`, CI `bun-version: 1.4.5`). Bun 1.4 changes `bun:ffi` `CString` typing ([oven-sh/bun#28792](https://github.com/oven-sh/bun/issues/28792)); not used.

## Peer-dependency compatibility matrix

From `npm view <pkg>@<version> peerDependencies engines --json` on 2026-12-13. "Lock" is the currently resolved version; "Target" is the recommended version.

| Package (version) | Peer / engine requirement | Lock set (Vite 7.3.1, Start 1.166.11, RQ 5.90.21, drizzle 0.45.1) | Target set (Vite 8.4.2, Start 1.170.1, RQ 5.108.7, drizzle 0.45.4) |
| --- | --- | --- | --- |
| `@tanstack/react-start` 1.166.11–1.168.61 | `vite >=7.0.0` | ok | ok |
| `@tanstack/react-start` ≥1.169.0 (1.170.1) | `vite >=8.0.0`; node `>=22.12.0` | **blocked** | ok |
| `@tanstack/router-plugin` 1.166.9 | `vite >=5 \|\| >=6 \|\| >=7`; `@tanstack/react-router ^1.167.0` | ok | — |
| `@tanstack/router-plugin` 1.170.1 | `vite >=6.0.0`; `@tanstack/react-router ^1.171.0` | blocked (router 1.167) | ok |
| `@tanstack/react-router-devtools` 1.167.5 | `@tanstack/react-router ^1.171.0`; `@tanstack/router-core ^1.172.0` | blocked | ok (router 1.171.0 depends on router-core 1.172.0) |
| `@tanstack/react-router-ssr-query` 1.167.3 (only if adopted) | `@tanstack/react-query >=5.102.0`; `@tanstack/react-router >=1.170.33` | blocked | ok |
| `@vitejs/plugin-react` 5.2.0 | `vite ^4.2 \|\| ^5 \|\| ^6 \|\| ^7 \|\| ^8` | ok | ok (allows Vite-first) |
| `@vitejs/plugin-react` 6.3.1 | `vite ^8.0.0` | blocked | ok |
| `@tailwindcss/vite` 4.2.1 | `vite ^5.2.0 \|\| ^6 \|\| ^7` | ok | **blocks Vite 8** |
| `@tailwindcss/vite` 4.3.5 | `vite ^5.2.0 \|\| ^6 \|\| ^7 \|\| ^8` | ok | ok |
| `vite-tsconfig-paths` 5.1.4 / 6.1.1 | `vite *` | ok | ok (but replaced by `resolve.tsconfigPaths`) |
| `vite-tsconfig-paths` 7.0.0-rc.3 | `vite >=5.0.0` | ok | ok |
| `nitro` 3.0.260311-beta | `vite ^7 \|\| ^8 \|\| >=8.0.0-0` | ok | ok |
| `nitro` 3.0.261211-rc | no peers (builder must be a devDependency); node `>=22.22.0` | ok | ok |
| `react-grab` 0.2.0 | `react >=17.0.0` | ok | ok |
| `@react-grab/mcp` 0.1.37 | depends on `react-grab 0.1.37` exactly | duplicate copy with 0.2.0 | remove |
| `@cloudflare/vite-plugin` 2.0.3 (future) | `vite ^7.0.0 \|\| ^8.0.0` | ok | ok |
| `vite` 8.4.2 | node `^20.19.0 \|\| >=22.12.0`; optional `esbuild ^0.27 \|\| ^0.28` | — | ok |
| `@trpc/tanstack-react-query` 11.12.1 | `@tanstack/react-query ^5.80.3`; `typescript >=5.7.2` | ok | — |
| `@trpc/tanstack-react-query` 11.36.15 | `@tanstack/react-query ^5.106.0`; `typescript >=5.7.2` | **blocked** (RQ 5.90) | ok |
| `@tanstack/react-query-devtools` 5.108.7 | `@tanstack/react-query ^5.108.7` | blocked | ok |
| `better-auth` 1.7.30 | `drizzle-orm ^0.45.2 \|\| >=1.0.0-rc.1 <2.0.0`; `drizzle-kit >=0.31.4`; `react ^18 \|\| ^19`; depends `zod ^4.6.6` | **blocked** (drizzle 0.45.1) | ok |
| `@better-auth/drizzle-adapter` 1.7.30 | `drizzle-orm ^0.45.2 \|\| >=1.0.0-rc.1 <2.0.0` | blocked | ok |
| `recharts` 3.11.3 | `react`, `react-dom`, `react-is` `^16.8 \|\| ... \|\| ^19` | — | ok once `react-is` is added |
| `react-dom` 19.3.1 | `react ^19.3.1` | — | ok |
| `@t3-oss/env-core` 0.13.11 | `zod ^3.24 \|\| ^4`; `typescript >=5.0.0` | ok | ok |
| `ultracite` 8.3.2 | `oxfmt >=0.71.0 <1`; `oxlint ^1.95.0`; node `^22.22.2 \|\| >=24.15.0` | ok | ok |
| `jsdom` 31.x | node `^22.22.2 \|\| ^24.15.0 \|\| >=26` (runs under Bun here) | — | ok at 31.0.1; ≥31.1 fails under Bun |
| `@playwright/test` 1.66.0 | node `>=20` | — | ok |

## Recommended upgrade order

Each batch is a separate PR that keeps `check`, `check-types`, unit tests, integration tests, and e2e green.

1. **Removals and dead config (no version risk).** Remove `@tanstack/react-router-with-query`, `web-vitals`, `@react-grab/mcp` (and its import); move `shadcn` to `devDependencies` (or eject); delete `baseUrl` from both tsconfigs and the unused declaration/composite options in `packages/db` (and api/auth/realtime). These are valid on TS 5.9 and shrink later diffs.
2. **Low-risk bumps on the current toolchain.** `drizzle-orm` 0.45.4 + `drizzle-kit` 0.31.11 (CVE, better-auth prerequisite), `zod` 4.6.7, `react`/`react-dom` 19.3.1 + types, `@types/bun` 1.4.5, `@t3-oss/env-core` 0.13.11, `turbo` 2.11.14, `oxfmt` 0.82 (+ `bunx ultracite fix`), `@playwright/test` 1.66.0, `dotenv` 18.0.10, `lucide-react` 1.91.0, `tailwind-merge` 3.7.3, `@base-ui/react` 1.9.0 (+ Sheet viewport), `@tanstack/react-form` 1.33.6, `react-grab` 0.2.0, `jsdom` 31.0.1 exact. None needs the others; all are independent of Vite.
3. **Data client.** `@tanstack/react-query` + devtools 5.108.7 together with tRPC 11.36.15 (peer-coupled). Optionally replace the two `fetchQuery` calls and the deprecated tRPC generics.
4. **Auth.** `better-auth` 1.7.30 exact, after batch 2 provides drizzle ≥0.45.2 and zod ≥4.6.6. Verify existing password hashes, session persistence across the upgrade, schema validation at startup, admin actions, and fix the `hooks.before` guard. Isolated because it touches login for every role.
5. **Charts.** `recharts` 3.11.3 + `react-is`; fix `labelFormatter` typing, drop the `Bar` cast, fix tooltip `name` checks, and check `/admin/reportes` visually. Independent; isolated for a visual review.
6. **Build toolchain, in three steps.** (a) `tailwindcss`/`@tailwindcss/vite` 4.3.5 on Vite 7; diff generated CSS. (b) Vite 8.4.2 + `@vitejs/plugin-react` 6.3.1, replace `vite-tsconfig-paths` with `resolve.tsconfigPaths`, keep Start 1.166.11 (its peer allows Vite 8) and current Nitro; confirm dev, build, and `vite preview`. (c) Start 1.170.1, Router 1.171.0, router-plugin 1.170.1 (or remove), devtools 1.167.5; e2e for CSRF, error boundaries, and the auth middleware error path. Splitting (b) and (c) separates Rolldown/Oxc failures from Start behavior changes.
7. **TypeScript 7.0.2 last**, after all typings have moved, so new errors are attributable to the compiler. Update editor setup (`.zed/settings.json`, VS Code extension) in the same PR.

Deferred to the Cloudflare + Turso spec: drizzle v1 / RQB v2, the `drizzle-orm/libsql/web` vs `@tursodatabase/serverless` choice, removing Nitro, adopting `@cloudflare/vite-plugin` (1.x with Wrangler vs 2.x with `cloudflare.config.ts`), removing `dotenv` from the server bundle, Workers env access for t3-env, and better-auth `provider: "sqlite"`.

## Open questions and unknowns

- **Vite 8 real build:** CommonJS interop and `require` changes were not exercised against our dependencies (`pg`, recharts 2, better-auth). Only a build will show breakage. Same for the Nitro 3.0.260311-beta Vercel preset on Rolldown.
- **Interim hosting:** is Vercel still the deploy target until the Cloudflare migration? If Nitro must be bumped to the RC, its Node ≥22.22.0 floor must match Vercel's runtime (not checked).
- **Start 1.169+ behavior:** whether `authMiddleware` is treated as request or function middleware for the new error-message exposure, and whether the root-to-route error boundary change alters role-guard redirects.
- **Router plugin:** whether `@tanstack/router-plugin` can be removed from `apps/web` without breaking route generation.
- **@cloudflare/vite-plugin 2.x with Start 1.170:** TanStack docs and examples cover only 1.x with `wrangler.jsonc`.
- **better-auth:** whether 1.6.0's non-blocking scrypt kept the hash format; whether the 1.6.0 cookie double-encoding fix (#8133) logs out existing sessions; whether the 1.7.3 startup schema validation passes on `schema/auth.ts`; whether `ctx.context.session` is really null in the global before hook. None were run.
- **recharts:** whether the current report charts are actually empty in a browser (observed only in jsdom with stubbed layout).
- **TypeScript 7 editors:** whether VS Code ships TS 7 built in yet; how `wrangler types` output behaves under TS 7; 7.1 GA date.
- **jsdom:** when Bun ships the undici-shim fix ([PR #50428](https://github.com/oven-sh/bun/pull/50428)), which would allow jsdom ≥31.1.
- **Playwright 1.65 inert wait:** whether Base UI marks outside content `inert` in a way that delays actions in the 11 e2e specs.
- **drizzle-kit 0.31.10 non-TTY prompts:** exact behavior of `db:push` under turbo's TUI.
- **drizzle v1:** GA date and minimum TypeScript version are not published; whether `@tursodatabase/serverless` runs on Workers.
- **Workers env:** whether `process.env` is populated at module top level, where `createEnv` runs.
- **Build target:** the oldest browsers on the bakery's POS devices, given Vite 8's Safari 16.4 / Chrome 111 default.
