import { db } from "@alina/db";
import { notification, notificationConfig, user } from "@alina/db/schema";
import { and, eq, inArray } from "drizzle-orm";

type NotificationEvent =
  | "order_created"
  | "items_added"
  | "order_cancelled"
  | "order_in_progress"
  | "order_ready"
  | "order_partially_delivered"
  | "order_delivered"
  | "order_paid";

type Role = "admin" | "mesera" | "cocina" | "caja";

interface OrderContext {
  tableLabel: string;
  waitressId: string;
}

export interface EmitNotificationParams {
  actorUserId: string;
  event: NotificationEvent;
  orderContext: OrderContext;
  orderId: string;
}

/**
 * Recipient resolution matrix per event.
 * For mesera-targeted events, only the order's waitressId receives the notification.
 */
const RECIPIENT_MATRIX: Record<
  NotificationEvent,
  { role: Role; meseraTargeted?: boolean }[]
> = {
  order_created: [{ role: "cocina" }, { role: "admin" }],
  items_added: [{ role: "cocina" }, { role: "admin" }],
  order_cancelled: [{ role: "cocina" }, { role: "admin" }],
  order_in_progress: [
    { role: "mesera", meseraTargeted: true },
    { role: "admin" },
  ],
  order_ready: [
    { role: "mesera", meseraTargeted: true },
    { role: "caja" },
    { role: "admin" },
  ],
  order_partially_delivered: [{ role: "caja" }, { role: "admin" }],
  order_delivered: [{ role: "caja" }, { role: "admin" }],
  order_paid: [{ role: "mesera", meseraTargeted: true }, { role: "admin" }],
};

/** Human-readable event descriptions for notification messages */
const EVENT_TITLES: Record<NotificationEvent, string> = {
  order_created: "Nuevo pedido",
  items_added: "Ítems agregados",
  order_cancelled: "Pedido cancelado",
  order_in_progress: "Pedido en preparación",
  order_ready: "Pedido listo",
  order_partially_delivered: "Entrega parcial",
  order_delivered: "Pedido entregado",
  order_paid: "Pedido pagado",
};

const EVENT_MESSAGES: Record<NotificationEvent, (ctx: OrderContext) => string> =
  {
    order_created: (ctx) => `Nuevo pedido en ${ctx.tableLabel}`,
    items_added: (ctx) => `Se agregaron ítems al pedido de ${ctx.tableLabel}`,
    order_cancelled: (ctx) => `El pedido de ${ctx.tableLabel} fue cancelado`,
    order_in_progress: (ctx) =>
      `Tu pedido de ${ctx.tableLabel} está en preparación`,
    order_ready: (ctx) => `El pedido de ${ctx.tableLabel} está listo`,
    order_partially_delivered: (ctx) =>
      `El pedido de ${ctx.tableLabel} tiene ítems entregados`,
    order_delivered: (ctx) => `El pedido de ${ctx.tableLabel} fue entregado`,
    order_paid: (ctx) => `El pedido de ${ctx.tableLabel} fue pagado`,
  };

/**
 * Emits persisted notifications for a business event.
 *
 * Flow:
 * 1. Determine target roles from the recipient matrix
 * 2. Read notification_config for each target role × event
 * 3. If persisted=true for a role, find all users with that role
 * 4. Insert one notification row per target user (excluding the actor)
 * 5. Set expires_at = now + 72 hours
 */
export async function emitNotification(
  params: EmitNotificationParams
): Promise<void> {
  const { event, orderId, actorUserId, orderContext } = params;
  const targets = RECIPIENT_MATRIX[event];

  if (!targets || targets.length === 0) {
    return;
  }

  // Get all target roles
  const targetRoles = targets.map((t) => t.role);

  // Read config for all target roles × this event in one query
  const configs = await db
    .select()
    .from(notificationConfig)
    .where(
      and(
        inArray(notificationConfig.role, targetRoles),
        eq(notificationConfig.event, event)
      )
    );

  // Filter to only roles where persisted=true
  const persistedRoles = configs
    .filter((c) => c.persisted)
    .map((c) => c.role as Role);

  if (persistedRoles.length === 0) {
    return;
  }

  // Resolve target users per role
  const notificationRows: {
    userId: string;
    role: Role;
    event: NotificationEvent;
    orderId: string;
    title: string;
    message: string;
    isRead: boolean;
    expiresAt: Date;
  }[] = [];

  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  const title = EVENT_TITLES[event];
  const message = EVENT_MESSAGES[event](orderContext);

  for (const role of persistedRoles) {
    const targetConfig = targets.find((t) => t.role === role);
    if (!targetConfig) {
      continue;
    }

    // Only the specific waitress for this order, otherwise all users with this role
    const targetUsers: { id: string }[] =
      targetConfig.meseraTargeted && role === "mesera"
        ? [{ id: orderContext.waitressId }]
        : await db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.role, role));

    for (const targetUser of targetUsers) {
      // Exclude the actor who triggered the event
      if (targetUser.id === actorUserId) {
        continue;
      }

      notificationRows.push({
        userId: targetUser.id,
        role,
        event,
        orderId,
        title,
        message,
        isRead: false,
        expiresAt,
      });
    }
  }

  if (notificationRows.length > 0) {
    // A write transaction waits its turn for SQLite's single writer instead of
    // contending with concurrent procedures' transactions.
    await db.transaction(async (tx) => {
      await tx.insert(notification).values(notificationRows);
    });
  }
}
