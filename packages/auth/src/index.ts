import { db } from "@alina/db";
import * as schema from "@alina/db/schema/auth";
import { env } from "@alina/env/server";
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

const allowedHosts = getBetterAuthAllowedHosts(env.BETTER_AUTH_ALLOWED_HOSTS);
const trustedOrigins = getBetterAuthTrustedOrigins(
  env.CORS_ORIGIN,
  env.BETTER_AUTH_TRUSTED_ORIGINS
);

export const authOptions = {
  database: drizzleAdapter(db, {
    provider: "sqlite",
    schema,
  }),
  rateLimit: {
    // Counters live in the database so the limit holds across instances.
    storage: "database",
  },
  trustedOrigins,
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
  },
  secret: env.BETTER_AUTH_SECRET,
  baseURL: {
    fallback: env.BETTER_AUTH_URL,
    allowedHosts,
    protocol: "auto",
  },
  advanced: {
    defaultCookieAttributes: {
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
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

export const auth = betterAuth(authOptions);
