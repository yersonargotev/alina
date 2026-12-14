import { redirect } from "@tanstack/react-router";

import { getUser } from "@/functions/get-user";
import { UNAUTHORIZED_MESSAGE } from "@/lib/unauthorized";

const isUnauthorized = (error: unknown) =>
  error instanceof Error && error.message === UNAUTHORIZED_MESSAGE;

/**
 * Returns the current session, or redirects to /login when the server rejects
 * the caller as unauthorized. Any other failure propagates as an error.
 */
export const requireSession = async () => {
  try {
    return await getUser();
  } catch (error) {
    if (isUnauthorized(error)) {
      throw redirect({ to: "/login" });
    }
    throw error;
  }
};
