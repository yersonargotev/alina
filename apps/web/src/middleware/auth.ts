import { auth } from "@alina/auth";
import { createMiddleware } from "@tanstack/react-start";

import { UNAUTHORIZED_MESSAGE } from "@/lib/unauthorized";

const SESSION_LOOKUP_FAILED_MESSAGE = "Session lookup failed";

const getSessionOrNull = async (headers: Headers) => {
  try {
    return await auth.api.getSession({ headers });
  } catch (error) {
    // Start sends only the message to the client; log the cause here.
    console.error(SESSION_LOOKUP_FAILED_MESSAGE, error);
    throw new Error(SESSION_LOOKUP_FAILED_MESSAGE, { cause: error });
  }
};

/**
 * Start sends middleware errors to the client with their message, so a missing
 * session fails with a generic "Unauthorized" error and a failed session lookup
 * (database or rate limit) with a different generic error, never with the
 * lookup's own.
 */
export const authMiddleware = createMiddleware().server(
  async ({ next, request }) => {
    const session = await getSessionOrNull(request.headers);
    if (!session) {
      throw new Error(UNAUTHORIZED_MESSAGE);
    }
    return await next({
      context: { session },
    });
  }
);
