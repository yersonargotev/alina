// The part of workerd's `cloudflare:workers` module this package reads. The
// Worker app type-checks against the full module from `wrangler types`.
declare module "cloudflare:workers" {
  export const env: Record<string, string | undefined>;
}
