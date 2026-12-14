import { auth } from "@alina/auth";
import type { RealtimePublisher } from "@alina/realtime/events";
import { noopPublisher } from "@alina/realtime/events";

export interface CreateContextOptions {
  headers: Headers;
  publisher?: RealtimePublisher;
}

type Session = Awaited<ReturnType<typeof auth.api.getSession>>;

export interface Context {
  /** Receives each mutation's events after it committed; absent publishes nothing */
  publisher?: RealtimePublisher;
  session: Session;
}

export async function createContext({
  headers,
  publisher = noopPublisher,
}: CreateContextOptions): Promise<Context> {
  const session = await auth.api.getSession({ headers });
  return { session, publisher };
}
