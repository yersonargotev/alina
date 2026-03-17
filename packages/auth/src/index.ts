import { db } from "@pan-de-yuca/db";
// biome-ignore lint/performance/noNamespaceImport: required by better-auth drizzle adapter
import * as schema from "@pan-de-yuca/db/schema/auth";
import { env } from "@pan-de-yuca/env/server";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

import {
  getBetterAuthAllowedHosts,
  getBetterAuthTrustedOrigins,
} from "./origins";

const allowedHosts = getBetterAuthAllowedHosts(env.BETTER_AUTH_ALLOWED_HOSTS);
const trustedOrigins = getBetterAuthTrustedOrigins(
  env.CORS_ORIGIN,
  env.BETTER_AUTH_TRUSTED_ORIGINS
);

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",

    schema,
  }),
  trustedOrigins,
  emailAndPassword: {
    enabled: true,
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
  plugins: [],
});
