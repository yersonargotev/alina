import { db } from "@alina/db";
import * as schema from "@alina/db/schema/auth";
import { env } from "@alina/env/server";
import type { ServerEnv } from "@alina/env/server-env";
import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins";

import {
  getBetterAuthAllowedHosts,
  getBetterAuthTrustedOrigins,
} from "./origins";
import { ac, roles } from "./permissions";

/**
 * Auth for the given env. A deployment serves the app over HTTPS (Workers,
 * Vercel); local development and tests use http://localhost. That, not
 * NODE_ENV (which a Worker does not see), turns on secure cookies and rate
 * limiting.
 */
export const createAuthOptions = (serverEnv: ServerEnv) => {
  const deployed = new URL(serverEnv.BETTER_AUTH_URL).protocol === "https:";
  return {
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
    }),
    rateLimit: {
      enabled: deployed,
      // Counters live in the database so the limit holds across instances.
      storage: "database",
    },
    trustedOrigins: getBetterAuthTrustedOrigins(
      serverEnv.CORS_ORIGIN,
      serverEnv.BETTER_AUTH_TRUSTED_ORIGINS
    ),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
    },
    secret: serverEnv.BETTER_AUTH_SECRET,
    baseURL: {
      fallback: serverEnv.BETTER_AUTH_URL,
      allowedHosts: getBetterAuthAllowedHosts(
        serverEnv.BETTER_AUTH_ALLOWED_HOSTS
      ),
      protocol: "auto",
    },
    advanced: {
      // Cloudflare sends the client address in cf-connecting-ip, not
      // x-forwarded-for; rate limits are counted per this address.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      useSecureCookies: deployed,
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: deployed,
        httpOnly: true,
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          defaultValue: "mesera",
          input: false,
        },
      },
    },
    hooks: {
      before: createAuthMiddleware((ctx) => {
        /**
         * Prevent admins from changing their own role or banning themselves.
         * Better Auth admin plugin does not enforce this server-side.
         */
        const selfMutationPaths = [
          "/admin/set-role",
          "/admin/ban-user",
          "/admin/remove-user",
        ];
        if (!selfMutationPaths.includes(ctx.path)) {
          return Promise.resolve();
        }
        const { session } = ctx.context;
        const targetUserId = ctx.body?.userId as string | undefined;
        if (session?.user?.id && targetUserId === session.user.id) {
          throw new APIError("BAD_REQUEST", {
            message: "No puedes realizar esta acción sobre tu propia cuenta",
          });
        }
        return Promise.resolve();
      }),
    },
    plugins: [
      admin({
        ac,
        roles,
        defaultRole: "mesera",
      }),
    ],
  } satisfies BetterAuthOptions;
};

export const auth = betterAuth(createAuthOptions(env));
