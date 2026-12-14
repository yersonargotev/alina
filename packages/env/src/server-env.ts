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
      DATABASE_URL: z.string().min(1),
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
