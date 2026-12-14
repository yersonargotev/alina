import { createMiddleware } from "@tanstack/react-start";

import { authClient } from "@/lib/auth-client";

/** The message every server function fails with when the caller has no session. */
export const UNAUTHORIZED_MESSAGE = "Unauthorized";

const SESSION_LOOKUP_FAILED_MESSAGE = "Session lookup failed";

const getSessionOrNull = async (headers: Headers) => {
  try {
    return await authClient.getSession({
      fetchOptions: { headers, throw: true },
    });
  } catch (error) {
    // Start sends only the message to the client; log the cause here.
    console.error(SESSION_LOOKUP_FAILED_MESSAGE, error);
    throw new Error(SESSION_LOOKUP_FAILED_MESSAGE, { cause: error });
  }
};

/**
 * Start sends middleware errors to the client with their message, so a missing
 * session fails with a generic "Unauthorized" error and a failed session lookup
 * (network, 5xx, rate limit) with a different generic error, never with the
 * lookup's own.
 */
export const authMiddleware = createMiddleware().server(
  async ({ next, request }) => {
    const session = await getSessionOrNull(request.headers);
    if (!session) {
      throw new Error(UNAUTHORIZED_MESSAGE);
    }
    return next({
      context: { session },
    });
  }
);
