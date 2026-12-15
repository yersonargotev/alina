import { env } from "@alina/env/server";
import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import { createDpopReplayStore } from "better-auth/oauth2";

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
