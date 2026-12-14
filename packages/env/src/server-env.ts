import { createEnv } from "@t3-oss/env-core";
import type { StandardSchemaV1 } from "@t3-oss/env-core";
import { z } from "zod";

type EnvSource = Record<string, string | undefined>;

const issuePath = (issue: StandardSchemaV1.Issue): string =>
  (issue.path ?? [])
    .map((segment) =>
      typeof segment === "object" ? String(segment.key) : String(segment)
    )
    .join(".");

const throwInvalidEnv = (issues: readonly StandardSchemaV1.Issue[]): never => {
  const details = issues
    .map((issue) => `${issuePath(issue)} (${issue.message})`)
    .join(", ");
  throw new Error(`Invalid environment variables: ${details}`);
};

/**
 * Validates server env from any source: `process.env` for Bun and Node
 * processes, or the env object a Cloudflare Worker receives.
 */
export const createServerEnv = (source: EnvSource) =>
  createEnv({
    server: {
      // libsql://… on Turso Cloud; file:… or http://127.0.0.1:… locally.
      TURSO_DATABASE_URL: z.string().min(1),
      // Required by Turso Cloud; a local database takes none.
      TURSO_AUTH_TOKEN: z.string().min(1).optional(),
      BETTER_AUTH_SECRET: z.string().min(32),
      BETTER_AUTH_URL: z.url(),
      BETTER_AUTH_ALLOWED_HOSTS: z.string().optional(),
      BETTER_AUTH_TRUSTED_ORIGINS: z.string().optional(),
      CORS_ORIGIN: z.url(),
      NODE_ENV: z
        .enum(["development", "production", "test"])
        .default("development"),
    },
    runtimeEnv: source,
    emptyStringAsUndefined: true,
    onValidationError: throwInvalidEnv,
  });

export type ServerEnv = ReturnType<typeof createServerEnv>;

/**
 * A deployment serves the app over HTTPS (Workers); local development and
 * tests use http://localhost. Use this, not NODE_ENV (which a Worker does not
 * see), for production-only behaviour.
 */
export const isDeployed = (serverEnv: Pick<ServerEnv, "BETTER_AUTH_URL">) =>
  new URL(serverEnv.BETTER_AUTH_URL).protocol === "https:";
