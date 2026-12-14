import { env } from "@alina/env/server";
import { isDeployed } from "@alina/env/server-env";
import type { RealtimeTopic } from "@alina/realtime/events";
import { initTRPC, TRPCError } from "@trpc/server";

import type { Context } from "./context";
import { createEventRecorder } from "./lib/realtime-events";

interface Meta {
  /** Topics the mutation always changes; announced when it succeeds */
  changes?: RealtimeTopic[];
}

// Error responses carry stack traces only outside a deployment.
export const t = initTRPC
  .context<Context>()
  .meta<Meta>()
  .create({ isDev: !isDeployed(env) });

export const { router } = t;

/**
 * Gives each procedure an event recorder and publishes what it recorded only
 * after the procedure (and so its transaction) succeeded. A failed publish is
 * logged and never fails the mutation: clients refetch on reconnect.
 */
const publishEventsAfterSuccess = t.middleware(
  async ({ ctx, meta, next: runProcedure }) => {
    const events = createEventRecorder();
    events.changed(...(meta?.changes ?? []));
    const result = await runProcedure({ ctx: { events } });
    const recorded = events.recorded();
    if (result.ok && ctx.publisher && recorded.length > 0) {
      try {
        await ctx.publisher.publish(recorded);
      } catch (error) {
        console.error("Realtime publish failed", error);
      }
    }
    return result;
  }
);

export const publicProcedure = t.procedure.use(publishEventsAfterSuccess);

export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.session) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Authentication required",
      cause: "No session",
    });
  }
  return next({
    ctx: {
      ...ctx,
      session: ctx.session,
    },
  });
});
