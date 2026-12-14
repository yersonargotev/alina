import { relations, sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { cashShift } from "./cash-shift";
import { stockItem, stockLot, stockRemoval } from "./inventory";
import { order, orderItem } from "./orders";
import { priceHistory } from "./price-history";
import { production } from "./production";

const quantity = (name: string) => numeric(name, { precision: 20, scale: 6 });

export type EncargoFulfillmentChannel = "pickup" | "delivery";
export type EncargoConfirmationStatus = "confirmed";
export type EncargoPreparationStatus =
  | "pending"
  | "scheduled"
  | "in_progress"
  | "ready";
export type EncargoHandoverStatus = "pending" | "dispatched" | "completed";
export type EncargoHandoverKind = "dispatch" | "complete";
export type EncargoPaymentStatus = "unpaid" | "partial" | "paid";
export type EncargoPaymentKind = "payment" | "refund";
export type EncargoPaymentMethod = "efectivo" | "tarjeta" | "transferencia";
export type EncargoPaymentSource = "caja" | "admin";
export type EncargoCollectionChannel = "pickup" | "delivery";
export type EncargoRefundAuthorizationStatus =
  | "pending"
  | "executed"
  | "superseded";
export type EncargoRequirementState =
  | "demand"
  | "needed"
  | "consumed"
  | "settled";

export interface EncargoOptionSnapshot {
  modifierId: string | null;
  name: string;
  priceDelta: number;
}

export interface EncargoRevisionChange {
  kind:
    | "unchanged"
    | "added"
    | "increased"
    | "reduced"
    | "cancelled"
    | "replaced";
  orderItemId: string | null;
  productId: string;
  productName: string;
  quantityAfter: number | null;
  quantityBefore: number | null;
  unitPriceAfter: number | null;
  unitPriceBefore: number | null;
}

export type EncargoDispositionDestination =
  | "another_sale"
  | "waste"
  | "own_consumption"
  | "consumed_loss";

export interface EncargoPreparedLotEffect {
  eligible: boolean;
  expiryDate: string | null;
  lotId: string | null;
  lotLabel: string | null;
  quantity: string;
}

export interface EncargoPreparedEffect {
  actualOutputQuantity: string;
  affectedOutputQuantity: string;
  consumedLoss: boolean;
  lots: EncargoPreparedLotEffect[];
  orderItemId: string;
  productionStatus: "in_progress" | "completed" | "none";
  productName: string;
  remainingQuantity: number;
}

export interface EncargoRevisionSummary {
  baseRevisionId: string;
  changes: EncargoRevisionChange[];
  payment: {
    allocatedAmount: number;
    excessAmount: number;
    paidAmount: number;
    previousTotal: number;
    remainingDue: number;
    retainedAmount: number;
    nextTotal: number;
  };
  preparedEffects: EncargoPreparedEffect[];
  shortages: {
    itemId: string;
    itemName: string;
    requiredQuantity: string;
    shortageQuantity: string;
  }[];
}

export const encargo = pgTable(
  "encargo",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text("order_id")
      .notNull()
      .references(() => order.id),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone").notNull(),
    fulfillmentDate: date("fulfillment_date", { mode: "string" }).notNull(),
    fulfillmentChannel: text("fulfillment_channel")
      .$type<EncargoFulfillmentChannel>()
      .notNull(),
    deliveryAddress: text("delivery_address"),
    deliveryDetails: text("delivery_details"),
    notes: text("notes"),
    confirmationStatus: text("confirmation_status")
      .$type<EncargoConfirmationStatus>()
      .notNull()
      .default("confirmed"),
    preparationStatus: text("preparation_status")
      .$type<EncargoPreparationStatus>()
      .notNull()
      .default("pending"),
    handoverStatus: text("handover_status")
      .$type<EncargoHandoverStatus>()
      .notNull()
      .default("pending"),
    paymentStatus: text("payment_status")
      .$type<EncargoPaymentStatus>()
      .notNull()
      .default("unpaid"),
    totalAmount: integer("total_amount").notNull(),
    paidAmount: integer("paid_amount").notNull().default(0),
    currentRevisionId: text("current_revision_id").notNull(),
    confirmedBy: text("confirmed_by")
      .notNull()
      .references(() => user.id),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    scheduledBy: text("scheduled_by").references(() => user.id),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    plannedPreparationDate: date("planned_preparation_date", {
      mode: "string",
    }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: text("cancelled_by").references(() => user.id),
    cancellationReason: text("cancellation_reason"),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    dispatchedBy: text("dispatched_by").references(() => user.id),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: text("completed_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    uniqueIndex("encargo_order_idx").on(table.orderId),
    index("encargo_fulfillment_date_idx").on(table.fulfillmentDate),
    index("encargo_customer_idx").on(table.customerName),
    check(
      "encargo_fulfillment_channel_check",
      sql`${table.fulfillmentChannel} in ('pickup', 'delivery')`
    ),
    check(
      "encargo_confirmation_status_check",
      sql`${table.confirmationStatus} in ('confirmed')`
    ),
    check(
      "encargo_preparation_status_check",
      sql`${table.preparationStatus} in ('pending', 'scheduled', 'in_progress', 'ready')`
    ),
    check(
      "encargo_handover_status_check",
      sql`${table.handoverStatus} in ('pending', 'dispatched', 'completed')`
    ),
    check(
      "encargo_payment_status_check",
      sql`${table.paymentStatus} in ('unpaid', 'partial', 'paid')`
    ),
  ]
).enableRLS();

export const encargoAgreementRevision = pgTable(
  "encargo_agreement_revision",
  {
    id: text("id").primaryKey(),
    encargoId: text("encargo_id")
      .notNull()
      .references(() => encargo.id),
    revisionNumber: integer("revision_number").notNull(),
    baseRevisionId: text("base_revision_id"),
    payload: text("payload").notNull(),
    totalAmount: integer("total_amount").notNull(),
    summary: jsonb("summary").$type<EncargoRevisionSummary | null>(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    uniqueIndex("encargo_agreement_revision_number_idx").on(
      table.encargoId,
      table.revisionNumber
    ),
    index("encargo_agreement_revision_encargo_idx").on(table.encargoId),
  ]
).enableRLS();

export const encargoAgreementLine = pgTable(
  "encargo_agreement_line",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    revisionId: text("revision_id")
      .notNull()
      .references(() => encargoAgreementRevision.id),
    orderItemId: text("order_item_id")
      .notNull()
      .references(() => orderItem.id),
    productId: text("product_id").notNull(),
    productName: text("product_name").notNull(),
    productDescription: text("product_description"),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    currency: text("currency").notNull().default("USD"),
    catalogPriceHistoryId: text("catalog_price_history_id").references(
      () => priceHistory.id
    ),
    recipeRevisionId: text("recipe_revision_id"),
    compatibilityIdentity: text("compatibility_identity"),
    options: jsonb("options").$type<EncargoOptionSnapshot[]>().notNull(),
  },
  (table) => [
    index("encargo_agreement_line_revision_idx").on(table.revisionId),
    index("encargo_agreement_line_item_idx").on(table.orderItemId),
    check("encargo_agreement_line_quantity_check", sql`${table.quantity} > 0`),
  ]
).enableRLS();

export const encargoRequirement = pgTable(
  "encargo_requirement",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    revisionId: text("revision_id")
      .notNull()
      .references(() => encargoAgreementRevision.id),
    itemId: text("item_id").notNull(),
    requiredQuantity: quantity("required_quantity").notNull(),
    availableQuantity: quantity("available_quantity").notNull(),
    shortageQuantity: quantity("shortage_quantity").notNull(),
    allocatedQuantity: quantity("allocated_quantity").notNull(),
  },
  (table) => [
    index("encargo_requirement_revision_idx").on(table.revisionId),
    index("encargo_requirement_item_idx").on(table.itemId),
    check(
      "encargo_requirement_required_quantity_check",
      sql`${table.requiredQuantity} > 0`
    ),
    check(
      "encargo_requirement_shortage_quantity_check",
      sql`${table.shortageQuantity} >= 0`
    ),
    check(
      "encargo_requirement_allocated_quantity_check",
      sql`${table.allocatedQuantity} >= 0`
    ),
  ]
).enableRLS();

export const encargoRefundAuthorization = pgTable(
  "encargo_refund_authorization",
  {
    id: text("id").primaryKey(),
    encargoId: text("encargo_id")
      .notNull()
      .references(() => encargo.id),
    amount: integer("amount").notNull(),
    retainedAmount: integer("retained_amount").notNull(),
    reason: text("reason").notNull(),
    status: text("status")
      .$type<EncargoRefundAuthorizationStatus>()
      .notNull()
      .default("pending"),
    authorizedBy: text("authorized_by")
      .notNull()
      .references(() => user.id),
    authorizedAt: timestamp("authorized_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    executedBy: text("executed_by").references(() => user.id),
    executedAt: timestamp("executed_at", { withTimezone: true }),
    executionOperationId: text("execution_operation_id"),
  },
  (table) => [
    index("encargo_refund_authorization_encargo_idx").on(table.encargoId),
    uniqueIndex("encargo_refund_authorization_pending_idx")
      .on(table.encargoId)
      .where(sql`${table.status} = 'pending'`),
    uniqueIndex("encargo_refund_authorization_execution_idx")
      .on(table.executionOperationId)
      .where(sql`${table.executionOperationId} is not null`),
    check(
      "encargo_refund_authorization_amount_check",
      sql`${table.amount} >= 0`
    ),
    check(
      "encargo_refund_authorization_retained_amount_check",
      sql`${table.retainedAmount} >= 0`
    ),
    check(
      "encargo_refund_authorization_reason_check",
      sql`length(trim(${table.reason})) > 0`
    ),
    check(
      "encargo_refund_authorization_status_check",
      sql`${table.status} in ('pending', 'executed', 'superseded')`
    ),
    check(
      "encargo_refund_authorization_execution_check",
      sql`(${table.status} = 'pending' and ${table.executedBy} is null and ${table.executedAt} is null and ${table.executionOperationId} is null) or (${table.status} = 'executed' and ${table.executedBy} is not null and ${table.executedAt} is not null and (${table.amount} = 0 or ${table.executionOperationId} is not null)) or ${table.status} = 'superseded'`
    ),
  ]
).enableRLS();

export const encargoHandoverEvent = pgTable(
  "encargo_handover_event",
  {
    id: text("id").primaryKey(),
    encargoId: text("encargo_id")
      .notNull()
      .references(() => encargo.id),
    kind: text("kind").$type<EncargoHandoverKind>().notNull(),
    operationId: text("operation_id").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    notes: text("notes"),
  },
  (table) => [
    index("encargo_handover_event_encargo_idx").on(table.encargoId),
    uniqueIndex("encargo_handover_event_operation_idx").on(table.operationId),
    uniqueIndex("encargo_handover_event_complete_idx")
      .on(table.encargoId)
      .where(sql`${table.kind} = 'complete'`),
    uniqueIndex("encargo_handover_event_dispatch_idx")
      .on(table.encargoId)
      .where(sql`${table.kind} = 'dispatch'`),
    check(
      "encargo_handover_event_kind_check",
      sql`${table.kind} in ('dispatch', 'complete')`
    ),
  ]
).enableRLS();

export const encargoDisposition = pgTable(
  "encargo_disposition",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    encargoId: text("encargo_id")
      .notNull()
      .references(() => encargo.id),
    revisionId: text("revision_id").references(
      () => encargoAgreementRevision.id
    ),
    operationId: text("operation_id").notNull(),
    orderItemId: text("order_item_id")
      .notNull()
      .references(() => orderItem.id),
    productionId: text("production_id").references(() => production.id),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    lotId: text("lot_id").references(() => stockLot.id),
    destination: text("destination")
      .$type<EncargoDispositionDestination>()
      .notNull(),
    quantity: quantity("quantity").notNull(),
    removalId: text("removal_id").references(() => stockRemoval.id),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    index("encargo_disposition_encargo_idx").on(table.encargoId),
    index("encargo_disposition_operation_idx").on(table.operationId),
    index("encargo_disposition_revision_idx").on(table.revisionId),
    check(
      "encargo_disposition_destination_check",
      sql`${table.destination} in ('another_sale', 'waste', 'own_consumption', 'consumed_loss')`
    ),
    check("encargo_disposition_quantity_check", sql`${table.quantity} >= 0`),
  ]
).enableRLS();

export const encargoPayment = pgTable(
  "encargo_payment",
  {
    id: text("id").primaryKey(),
    encargoId: text("encargo_id")
      .notNull()
      .references(() => encargo.id),
    kind: text("kind").$type<EncargoPaymentKind>().notNull().default("payment"),
    amount: integer("amount").notNull(),
    paymentMethod: text("payment_method")
      .$type<EncargoPaymentMethod>()
      .notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id),
    source: text("source").$type<EncargoPaymentSource>().notNull(),
    cashShiftId: text("cash_shift_id")
      .notNull()
      .references(() => cashShift.id),
    collectionChannel: text("collection_channel")
      .$type<EncargoCollectionChannel>()
      .notNull(),
    collectorName: text("collector_name"),
    collectorUserId: text("collector_user_id").references(() => user.id),
    reference: text("reference"),
    authorizationId: text("authorization_id").references(
      () => encargoRefundAuthorization.id
    ),
  },
  (table) => [
    index("encargo_payment_encargo_idx").on(table.encargoId),
    index("encargo_payment_shift_idx").on(table.cashShiftId),
    index("encargo_payment_occurred_idx").on(table.occurredAt),
    uniqueIndex("encargo_payment_refund_authorization_idx")
      .on(table.authorizationId)
      .where(sql`${table.kind} = 'refund'`),
    check(
      "encargo_payment_kind_check",
      sql`${table.kind} in ('payment', 'refund')`
    ),
    check("encargo_payment_amount_check", sql`${table.amount} > 0`),
    check(
      "encargo_payment_payment_method_check",
      sql`${table.paymentMethod} in ('efectivo', 'tarjeta', 'transferencia')`
    ),
    check(
      "encargo_payment_source_check",
      sql`${table.source} in ('caja', 'admin')`
    ),
    check(
      "encargo_payment_collection_channel_check",
      sql`${table.collectionChannel} in ('pickup', 'delivery')`
    ),
    check(
      "encargo_payment_delivery_collector_check",
      sql`${table.collectionChannel} <> 'delivery' or (${table.collectorName} is not null and length(trim(${table.collectorName})) > 0)`
    ),
    check(
      "encargo_payment_refund_auth_check",
      sql`(${table.kind} = 'payment' and ${table.authorizationId} is null) or (${table.kind} = 'refund' and ${table.authorizationId} is not null)`
    ),
  ]
).enableRLS();

export const encargoRelations = relations(encargo, ({ one, many }) => ({
  order: one(order, {
    fields: [encargo.orderId],
    references: [order.id],
  }),
  confirmedByUser: one(user, {
    fields: [encargo.confirmedBy],
    references: [user.id],
  }),
  revisions: many(encargoAgreementRevision),
  payments: many(encargoPayment),
  refundAuthorizations: many(encargoRefundAuthorization),
  dispositions: many(encargoDisposition),
  handoverEvents: many(encargoHandoverEvent),
}));

export const encargoHandoverEventRelations = relations(
  encargoHandoverEvent,
  ({ one }) => ({
    encargo: one(encargo, {
      fields: [encargoHandoverEvent.encargoId],
      references: [encargo.id],
    }),
    actor: one(user, {
      fields: [encargoHandoverEvent.actorId],
      references: [user.id],
    }),
  })
);

export const encargoAgreementRevisionRelations = relations(
  encargoAgreementRevision,
  ({ one, many }) => ({
    encargo: one(encargo, {
      fields: [encargoAgreementRevision.encargoId],
      references: [encargo.id],
    }),
    actor: one(user, {
      fields: [encargoAgreementRevision.actorId],
      references: [user.id],
    }),
    lines: many(encargoAgreementLine),
    requirements: many(encargoRequirement),
  })
);

export const encargoAgreementLineRelations = relations(
  encargoAgreementLine,
  ({ one }) => ({
    revision: one(encargoAgreementRevision, {
      fields: [encargoAgreementLine.revisionId],
      references: [encargoAgreementRevision.id],
    }),
    orderItem: one(orderItem, {
      fields: [encargoAgreementLine.orderItemId],
      references: [orderItem.id],
    }),
  })
);

export const encargoRequirementRelations = relations(
  encargoRequirement,
  ({ one }) => ({
    revision: one(encargoAgreementRevision, {
      fields: [encargoRequirement.revisionId],
      references: [encargoAgreementRevision.id],
    }),
    item: one(stockItem, {
      fields: [encargoRequirement.itemId],
      references: [stockItem.id],
    }),
  })
);

export const encargoRefundAuthorizationRelations = relations(
  encargoRefundAuthorization,
  ({ one, many }) => ({
    encargo: one(encargo, {
      fields: [encargoRefundAuthorization.encargoId],
      references: [encargo.id],
    }),
    authorizedByUser: one(user, {
      fields: [encargoRefundAuthorization.authorizedBy],
      references: [user.id],
      relationName: "encargoRefundAuthorizedBy",
    }),
    executedByUser: one(user, {
      fields: [encargoRefundAuthorization.executedBy],
      references: [user.id],
      relationName: "encargoRefundExecutedBy",
    }),
    refunds: many(encargoPayment),
  })
);

export const encargoDispositionRelations = relations(
  encargoDisposition,
  ({ one }) => ({
    encargo: one(encargo, {
      fields: [encargoDisposition.encargoId],
      references: [encargo.id],
    }),
    actor: one(user, {
      fields: [encargoDisposition.actorId],
      references: [user.id],
    }),
  })
);

export const encargoPaymentRelations = relations(encargoPayment, ({ one }) => ({
  encargo: one(encargo, {
    fields: [encargoPayment.encargoId],
    references: [encargo.id],
  }),
  actor: one(user, {
    fields: [encargoPayment.actorId],
    references: [user.id],
    relationName: "encargoPaymentActor",
  }),
  collector: one(user, {
    fields: [encargoPayment.collectorUserId],
    references: [user.id],
    relationName: "encargoPaymentCollector",
  }),
  cashShift: one(cashShift, {
    fields: [encargoPayment.cashShiftId],
    references: [cashShift.id],
  }),
  authorization: one(encargoRefundAuthorization, {
    fields: [encargoPayment.authorizationId],
    references: [encargoRefundAuthorization.id],
  }),
}));
