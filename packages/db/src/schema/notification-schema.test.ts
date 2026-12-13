import { describe, expect, it } from "bun:test";

import { NOTIFICATION_CONFIG_DEFAULTS } from "../notification-config-defaults";
import { notificationEventEnum } from "./enums";
import { notificationConfig } from "./notification-config";
import { notification } from "./notifications";

const EXPECTED_ROLES = ["admin", "mesera", "cocina", "caja"] as const;
const EXPECTED_EVENTS = [
  "order_created",
  "items_added",
  "order_cancelled",
  "order_in_progress",
  "order_ready",
  "order_partially_delivered",
  "order_delivered",
  "order_paid",
] as const;

describe("S1: notification event enum values match business events", () => {
  it("has exactly 8 event values", () => {
    expect(notificationEventEnum.enumValues).toHaveLength(8);
  });

  it("contains all required event values", () => {
    for (const event of EXPECTED_EVENTS) {
      expect(notificationEventEnum.enumValues).toContain(event);
    }
  });

  it("contains no extra or unexpected values", () => {
    const actualValues = [...notificationEventEnum.enumValues].toSorted();
    const expectedValues = [...EXPECTED_EVENTS].toSorted();
    expect(actualValues).toEqual(expectedValues);
  });
});

describe("S2: notification_config table has correct schema", () => {
  it("exposes all required columns", () => {
    expect(notificationConfig.id).toBeDefined();
    expect(notificationConfig.role).toBeDefined();
    expect(notificationConfig.event).toBeDefined();
    expect(notificationConfig.ephemeral).toBeDefined();
    expect(notificationConfig.persisted).toBeDefined();
    expect(notificationConfig.sound).toBeDefined();
    expect(notificationConfig.createdAt).toBeDefined();
    expect(notificationConfig.updatedAt).toBeDefined();
  });

  it("enforces notNull on role and event (unique constraint columns)", () => {
    expect(notificationConfig.role.notNull).toBe(true);
    expect(notificationConfig.event.notNull).toBe(true);
  });
});

describe("S3: seed defaults cover exactly 4 roles × 8 events = 32 rows", () => {
  it("has exactly 32 entries", () => {
    expect(NOTIFICATION_CONFIG_DEFAULTS).toHaveLength(32);
  });

  it("covers every combination of role × event exactly once", () => {
    for (const role of EXPECTED_ROLES) {
      for (const event of EXPECTED_EVENTS) {
        const matches = NOTIFICATION_CONFIG_DEFAULTS.filter(
          (entry) => entry.role === role && entry.event === event
        );
        expect(matches).toHaveLength(1);
      }
    }
  });

  it("only contains the 4 expected roles", () => {
    const uniqueRoles = [
      ...new Set(NOTIFICATION_CONFIG_DEFAULTS.map((e) => e.role)),
    ].toSorted();
    const expectedRoles = [...EXPECTED_ROLES].toSorted();
    expect(uniqueRoles).toEqual(expectedRoles);
  });

  it("only contains the 8 expected events", () => {
    const uniqueEvents = [
      ...new Set(NOTIFICATION_CONFIG_DEFAULTS.map((e) => e.event)),
    ].toSorted();
    const expectedEvents = [...EXPECTED_EVENTS].toSorted();
    expect(uniqueEvents).toEqual(expectedEvents);
  });
});

describe("S4: notification table has correct schema", () => {
  it("has userId column that is notNull", () => {
    expect(notification.userId).toBeDefined();
    expect(notification.userId.notNull).toBe(true);
  });

  it("has role column that is notNull", () => {
    expect(notification.role).toBeDefined();
    expect(notification.role.notNull).toBe(true);
  });

  it("has event column that is notNull", () => {
    expect(notification.event).toBeDefined();
    expect(notification.event.notNull).toBe(true);
  });

  it("has title column that is notNull", () => {
    expect(notification.title).toBeDefined();
    expect(notification.title.notNull).toBe(true);
  });

  it("has message column that is notNull", () => {
    expect(notification.message).toBeDefined();
    expect(notification.message.notNull).toBe(true);
  });

  it("has isRead column with a default value", () => {
    expect(notification.isRead).toBeDefined();
    expect(notification.isRead.default).toBeDefined();
  });

  it("has optional readAt column", () => {
    expect(notification.readAt).toBeDefined();
  });

  it("has optional expiresAt column", () => {
    expect(notification.expiresAt).toBeDefined();
  });

  it("has optional orderId column", () => {
    expect(notification.orderId).toBeDefined();
  });
});
