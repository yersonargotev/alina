import { describe, expect, it, mock } from "bun:test";

import type { RealtimeEvent } from "@alina/realtime/events";

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

const { protectedProcedure, t } = await import("./index");

const session = {
  user: { id: "user-1", role: "admin" },
  session: { id: "session-1" },
} as never;

const recordingPublisher = () => {
  const published: RealtimeEvent[][] = [];
  return {
    published,
    publisher: {
      publish: (events: RealtimeEvent[]) => {
        published.push(events);
        return Promise.resolve();
      },
    },
  };
};

const testRouter = t.router({
  succeed: protectedProcedure.mutation(({ ctx }) => {
    ctx.events.changed("order", "order_item");
    ctx.events.changed("order");
    ctx.events.order({
      type: "order.status_changed",
      orderId: "order-1",
      from: "pending",
      to: "in_progress",
      waitressId: "waitress-1",
    });
    return "done";
  }),
  fail: protectedProcedure.mutation(({ ctx }) => {
    ctx.events.changed("order");
    throw new Error("Transaction rolled back");
  }),
  unchangedStatus: protectedProcedure.mutation(({ ctx }) => {
    ctx.events.order({
      type: "order.status_changed",
      orderId: "order-1",
      from: "ready",
      to: "ready",
      waitressId: "waitress-1",
    });
    return "done";
  }),
  read: protectedProcedure.query(() => "data"),
  declared: protectedProcedure
    .meta({ changes: ["product", "store_settings"] })
    .mutation(() => "done"),
  declaredButFailed: protectedProcedure
    .meta({ changes: ["product"] })
    .mutation(() => {
      throw new Error("Write refused");
    }),
});

const callerWith = (publisher: {
  publish: (events: RealtimeEvent[]) => Promise<void>;
}) => t.createCallerFactory(testRouter)({ session, publisher });

describe("publishing recorded events", () => {
  it("publishes the recorded events once the mutation has succeeded", async () => {
    const { published, publisher } = recordingPublisher();

    expect(await callerWith(publisher).succeed()).toBe("done");

    expect(published).toEqual([
      [
        { type: "topic.changed", topic: "order" },
        { type: "topic.changed", topic: "order_item" },
        {
          type: "order.status_changed",
          orderId: "order-1",
          from: "pending",
          to: "in_progress",
          waitressId: "waitress-1",
        },
      ],
    ]);
  });

  it("publishes nothing when the mutation fails", async () => {
    const { published, publisher } = recordingPublisher();

    await expect(callerWith(publisher).fail()).rejects.toThrow(
      "Transaction rolled back"
    );

    expect(published).toEqual([]);
  });

  it("does not fail the mutation when the publisher fails", async () => {
    const errorLog = mock(() => {});
    const originalError = console.error;
    console.error = errorLog;
    try {
      const failing = {
        publish: () => Promise.reject(new Error("Hub unreachable")),
      };

      expect(await callerWith(failing).succeed()).toBe("done");
      expect(errorLog).toHaveBeenCalledTimes(1);
    } finally {
      console.error = originalError;
    }
  });

  it("drops a status change that leaves the status as it was", async () => {
    const { published, publisher } = recordingPublisher();

    await callerWith(publisher).unchangedStatus();

    expect(published).toEqual([]);
  });

  it("announces the topics a mutation declares once it succeeded", async () => {
    const { published, publisher } = recordingPublisher();
    const caller = callerWith(publisher);

    await caller.declared();
    await expect(caller.declaredButFailed()).rejects.toThrow("Write refused");

    expect(published).toEqual([
      [
        { type: "topic.changed", topic: "product" },
        { type: "topic.changed", topic: "store_settings" },
      ],
    ]);
  });

  it("does not publish for procedures that record nothing", async () => {
    const { published, publisher } = recordingPublisher();

    expect(await callerWith(publisher).read()).toBe("data");

    expect(published).toEqual([]);
  });
});
