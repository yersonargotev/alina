import { db } from "@pan-de-yuca/db";
// biome-ignore lint/performance/noNamespaceImport: required by better-auth drizzle adapter
import * as schema from "@pan-de-yuca/db/schema/auth";
import { env } from "@pan-de-yuca/env/server";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",

    schema,
  }),
  trustedOrigins: [env.CORS_ORIGIN],
  emailAndPassword: {
    enabled: true,
  },
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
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
