import type { UserRole } from "@alina/db/schema/enums";

const SESSION_LIFETIME_MS = 3_600_000;

/**
 * A signed-in session for a procedure caller
 * (`appRouter.createCaller({ session })`); the name also keys its email,
 * session id and token.
 */
export const testSession = ({
  id,
  name,
  role,
}: {
  id: string;
  name: string;
  role: UserRole;
}) => {
  const now = new Date();
  const key = name.toLowerCase().replaceAll(" ", "-");
  return {
    user: {
      id,
      name,
      email: `${key}@example.test`,
      emailVerified: true,
      role,
      banned: false,
      createdAt: now,
      updatedAt: now,
    },
    session: {
      id: key,
      userId: id,
      token: key,
      expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
      createdAt: now,
      updatedAt: now,
    },
  };
};

/** Unwraps a fixture result that must exist */
export const required = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) {
    throw new Error("Fixture operation returned no result");
  }
  return value;
};
