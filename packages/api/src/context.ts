import { auth } from "@alina/auth";
import type { RealtimePublisher } from "@alina/realtime/events";

export interface CreateContextOptions {
  headers: Headers;
  publisher: RealtimePublisher;
}

type Session = Awaited<ReturnType<typeof auth.api.getSession>>;

export interface Context {
  /**
   * Receives each mutation's events after it committed. Callers built
   * without one (tests, scripts) publish nothing.
   */
  publisher?: RealtimePublisher;
  session: Session;
}

export const createContext = async ({
  headers,
  publisher,
}: CreateContextOptions): Promise<Context> => {
  const session = await auth.api.getSession({ headers });
  return { session, publisher };
};
