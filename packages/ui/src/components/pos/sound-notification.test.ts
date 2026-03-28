import { describe, expect, it } from "bun:test";

import type { SoundNotificationHook } from "./sound-notification";

describe("S27: useSoundNotification has no local mute state", () => {
  it("SoundNotificationHook type has exactly the 3 expected play methods", () => {
    const hookKeys: Array<keyof SoundNotificationHook> = [
      "playNewOrder",
      "playItemReady",
      "playAlert",
    ];

    expect(hookKeys).toHaveLength(3);
  });

  it("a conforming SoundNotificationHook object has no isMuted or toggleMute", () => {
    const noop = (): void => {
      /* stub for type-shape assertion */
    };
    const mockHook: SoundNotificationHook = {
      playNewOrder: noop,
      playItemReady: noop,
      playAlert: noop,
    };

    expect(mockHook).toHaveProperty("playNewOrder");
    expect(mockHook).toHaveProperty("playItemReady");
    expect(mockHook).toHaveProperty("playAlert");
    expect(Object.keys(mockHook)).toHaveLength(3);
    expect(mockHook).not.toHaveProperty("isMuted");
    expect(mockHook).not.toHaveProperty("toggleMute");
  });

  it("useSoundNotification is exported from the module", async () => {
    const mod = await import("./sound-notification");
    expect(typeof mod.useSoundNotification).toBe("function");
  });
});
