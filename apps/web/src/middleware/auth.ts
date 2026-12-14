import { createMiddleware } from "@tanstack/react-start";

import { authClient } from "@/lib/auth-client";

const getSessionOrNull = async (headers: Headers) => {
  try {
    return await authClient.getSession({
      fetchOptions: { headers, throw: true },
    });
  } catch {
    return null;
  }
};

/**
 * Start sends middleware errors to the client with their message, so a missing
 * or unverifiable session always fails with this generic error, never with the
 * session lookup's own.
 */
export const authMiddleware = createMiddleware().server(
  async ({ next, request }) => {
    const session = await getSessionOrNull(request.headers);
    if (!session) {
      throw new Error("Unauthorized");
    }
    return next({
      context: { session },
    });
  }
);
