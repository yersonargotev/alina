import { env } from "@alina/env/server";
import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import { createResourceServerChallenge } from "@better-auth/oauth-provider";
import { APIError } from "better-auth/api";
import { createDpopReplayStore } from "better-auth/oauth2";
import { z } from "zod";

import { auth, authIssuer, mcpResource } from "./index";

type McpRequestHandler = Parameters<typeof createMcpProtectedRequestHandler>[1];

// Signing keys are read in-process, cached per isolate: a Worker cannot
// reliably fetch its own /jwks over the network. The verifier forwards these
// two options although its public type does not declare them yet.
const inProcessJwks = {
  jwksFetch: async () => await auth.api.getJwks(),
  jwksCacheKey: auth,
};

/**
 * Passes a request to the MCP endpoint on to `handler` with its verified
 * access-token claims (`sub` is the user id, `azp` the OAuth client id).
 * A request without a valid token bound to the endpoint is answered 401 with
 * a `WWW-Authenticate` challenge pointing to the protected-resource metadata.
 *
 * `requireMcpAuth` cannot be used: the auth base URL is resolved per request.
 */
export const protectMcpRequest =
  (handler: McpRequestHandler) => async (request: Request) => {
    const context = await auth.$context;
    return await createMcpProtectedRequestHandler(
      {
        ...inProcessJwks,
        issuer: authIssuer(env),
        audience: mcpResource(env),
        jwtVerifyOptions: { requiredClaims: ["sub", "azp"] },
        dpop: { replayStore: createDpopReplayStore(context) },
      },
      handler
    )(request);
  };

// The challenge is a better-call APIError, whose type the linter cannot see.
const challengeSchema = z.object({ headers: z.record(z.string(), z.string()) });

/**
 * The 401 for a token that verified but must no longer be honored (its app
 * was revoked): the same `invalid_token` challenge as an expired token, so
 * the client goes back through authorization and consent.
 */
export const invalidTokenResponse = (request: Request, description: string) => {
  const challenge: unknown = createResourceServerChallenge(
    new APIError("UNAUTHORIZED", {
      error: "invalid_token",
      error_description: description,
    }),
    mcpResource(env),
    { request }
  );
  return Response.json(
    {
      jsonrpc: "2.0",
      error: { code: -32_000, message: description },
      id: null,
    },
    {
      status: 401,
      headers: challengeSchema.parse(challenge).headers,
    }
  );
};
