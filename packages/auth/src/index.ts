import { db } from "@alina/db";
import * as schema from "@alina/db/schema/auth";
import { env } from "@alina/env/server";
import { isDeployed } from "@alina/env/server-env";
import type { ServerEnv } from "@alina/env/server-env";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { oauthDeviceAuthorization } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin, jwt } from "better-auth/plugins";

import { fetchClientMetadataResource } from "./cimd-transport";
import {
  getBetterAuthAllowedHosts,
  getBetterAuthTrustedOrigins,
} from "./origins";
import { ac, roles } from "./permissions";

/** The MCP endpoint: the resource agent access tokens are bound to */
export const mcpResource = (serverEnv: Pick<ServerEnv, "BETTER_AUTH_URL">) =>
  new URL("/mcp", serverEnv.BETTER_AUTH_URL).href;

/** Issuer of the access tokens: Better Auth mounted at /api/auth */
export const authIssuer = (serverEnv: Pick<ServerEnv, "BETTER_AUTH_URL">) =>
  new URL("/api/auth", serverEnv.BETTER_AUTH_URL).href;

/**
 * Auth for the given env. A deployment (see isDeployed) gets secure cookies
 * and rate limiting.
 */
export const createAuthOptions = (serverEnv: ServerEnv) => {
  const deployed = isDeployed(serverEnv);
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
        const targetUserId = (ctx.body as { userId?: string } | undefined)
          ?.userId;
        if (session?.user?.id && targetUserId === session.user.id) {
          throw new APIError("BAD_REQUEST", {
            message: "No puedes realizar esta acción sobre tu propia cuenta",
          });
        }
        return Promise.resolve();
      }),
    },
    // The jwt plugin's session-to-JWT endpoint is not used: agents get
    // audience-bound access tokens through the OAuth flow instead.
    disabledPaths: ["/token"],
    plugins: [
      admin({
        ac,
        roles,
        defaultRole: "mesera",
      }),
      // Signs the MCP access tokens; the keys live in the jwks table.
      jwt({ disableSettingJwtHeader: true }),
      // OAuth 2.1 authorization server for MCP clients (ADR 0007). Clients
      // identify themselves with a Client ID Metadata Document (cimd below)
      // or register as public clients; PKCE is required. There are no custom
      // scopes, the user's role is the only limit.
      mcp({
        resource: mcpResource(serverEnv),
        loginPage: "/login",
        consentPage: "/consent",
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        accessTokenExpiresIn: 3600,
        refreshTokenExpiresIn: 30 * 24 * 3600,
        // Strict rotation: a used refresh token is never accepted again
        // (mcp() allows 30 s of reuse by default). Its replay revokes the
        // client's other refresh tokens for that person.
        refreshTokenReuseInterval: 0,
        // A Worker builds no long-lived process: seed the resource once per
        // isolate instead of reading the table on every request.
        resourceSeedScope: "process",
        // Read from the database on each userinfo request, so `alina whoami`
        // shows the current role; access tokens carry no role claim.
        customUserInfoClaims: ({ user }) => ({
          role: user.role,
        }),
      }),
      // The alina CLI signs in with a device code (RFC 8628) that the person
      // approves on /device in a signed-in browser, and gets the same
      // audience-bound tokens as other MCP clients.
      oauthDeviceAuthorization({ verificationUri: "/device" }),
      // Clients whose id is the https URL of their metadata document, as MCP
      // 2026-07-28 prefers over registration.
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    ],
  } satisfies BetterAuthOptions;
};

export const auth = betterAuth(createAuthOptions(env));
