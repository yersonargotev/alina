CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `rate_limit` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`count` integer NOT NULL,
	`last_request` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rate_limit_key_unique` ON `rate_limit` (`key`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`impersonated_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`role` text DEFAULT 'mesera' NOT NULL,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE TABLE `cash_shift` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`opened_by_id` text NOT NULL,
	`closed_by_id` text,
	`opened_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`closed_at` integer,
	`opening_cash` integer DEFAULT 0 NOT NULL,
	`expected_cash` integer,
	`closing_cash` integer,
	`cash_sales` integer DEFAULT 0 NOT NULL,
	`card_sales` integer DEFAULT 0 NOT NULL,
	`transfer_sales` integer DEFAULT 0 NOT NULL,
	`other_sales` integer DEFAULT 0 NOT NULL,
	`order_count` integer DEFAULT 0 NOT NULL,
	`notes` text,
	FOREIGN KEY (`opened_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`closed_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cash_shift_status_check" CHECK("cash_shift"."status" in ('open', 'closed'))
);
--> statement-breakpoint
CREATE INDEX `cashShift_status_idx` ON `cash_shift` (`status`);--> statement-breakpoint
CREATE INDEX `cashShift_openedAt_idx` ON `cash_shift` (`opened_at`);--> statement-breakpoint
CREATE TABLE `inventory_cutover_event` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`result` text NOT NULL,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "inventory_cutover_event_kind_check" CHECK("inventory_cutover_event"."kind" in ('finalize', 'rollback'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_cutover_event_sequence_uidx` ON `inventory_cutover_event` (`sequence`);--> statement-breakpoint
CREATE TABLE `order_operation` (
	`id` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`result` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `product_stock_mapping` (
	`product_id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`quantity_per_unit` text NOT NULL,
	`activated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`operation_id` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "product_stock_mapping_quantity_per_unit_check" CHECK(cast("product_stock_mapping"."quantity_per_unit" as numeric) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_stock_mapping_operation_id_unique` ON `product_stock_mapping` (`operation_id`);--> statement-breakpoint
CREATE TABLE `encargo` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`customer_name` text NOT NULL,
	`customer_phone` text NOT NULL,
	`fulfillment_date` text NOT NULL,
	`fulfillment_channel` text NOT NULL,
	`delivery_address` text,
	`delivery_details` text,
	`notes` text,
	`confirmation_status` text DEFAULT 'confirmed' NOT NULL,
	`preparation_status` text DEFAULT 'pending' NOT NULL,
	`handover_status` text DEFAULT 'pending' NOT NULL,
	`payment_status` text DEFAULT 'unpaid' NOT NULL,
	`total_amount` integer NOT NULL,
	`paid_amount` integer DEFAULT 0 NOT NULL,
	`current_revision_id` text NOT NULL,
	`confirmed_by` text NOT NULL,
	`confirmed_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`scheduled_by` text,
	`scheduled_at` integer,
	`planned_preparation_date` text,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancellation_reason` text,
	`dispatched_at` integer,
	`dispatched_by` text,
	`completed_at` integer,
	`completed_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `order`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`confirmed_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`scheduled_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cancelled_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`dispatched_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`completed_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "encargo_fulfillment_channel_check" CHECK("encargo"."fulfillment_channel" in ('pickup', 'delivery')),
	CONSTRAINT "encargo_confirmation_status_check" CHECK("encargo"."confirmation_status" in ('confirmed')),
	CONSTRAINT "encargo_preparation_status_check" CHECK("encargo"."preparation_status" in ('pending', 'scheduled', 'in_progress', 'ready')),
	CONSTRAINT "encargo_handover_status_check" CHECK("encargo"."handover_status" in ('pending', 'dispatched', 'completed')),
	CONSTRAINT "encargo_payment_status_check" CHECK("encargo"."payment_status" in ('unpaid', 'partial', 'paid'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_order_idx` ON `encargo` (`order_id`);--> statement-breakpoint
CREATE INDEX `encargo_fulfillment_date_idx` ON `encargo` (`fulfillment_date`);--> statement-breakpoint
CREATE INDEX `encargo_customer_idx` ON `encargo` (`customer_name`);--> statement-breakpoint
CREATE TABLE `encargo_agreement_line` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`order_item_id` text NOT NULL,
	`product_id` text NOT NULL,
	`product_name` text NOT NULL,
	`product_description` text,
	`quantity` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`catalog_price_history_id` text,
	`recipe_revision_id` text,
	`compatibility_identity` text,
	`options` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `encargo_agreement_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_item_id`) REFERENCES `order_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`catalog_price_history_id`) REFERENCES `price_history`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "encargo_agreement_line_quantity_check" CHECK("encargo_agreement_line"."quantity" > 0)
);
--> statement-breakpoint
CREATE INDEX `encargo_agreement_line_revision_idx` ON `encargo_agreement_line` (`revision_id`);--> statement-breakpoint
CREATE INDEX `encargo_agreement_line_item_idx` ON `encargo_agreement_line` (`order_item_id`);--> statement-breakpoint
CREATE TABLE `encargo_agreement_revision` (
	`id` text PRIMARY KEY NOT NULL,
	`encargo_id` text NOT NULL,
	`revision_number` integer NOT NULL,
	`base_revision_id` text,
	`payload` text NOT NULL,
	`total_amount` integer NOT NULL,
	`summary` text,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`encargo_id`) REFERENCES `encargo`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_agreement_revision_number_idx` ON `encargo_agreement_revision` (`encargo_id`,`revision_number`);--> statement-breakpoint
CREATE INDEX `encargo_agreement_revision_encargo_idx` ON `encargo_agreement_revision` (`encargo_id`);--> statement-breakpoint
CREATE TABLE `encargo_disposition` (
	`id` text PRIMARY KEY NOT NULL,
	`encargo_id` text NOT NULL,
	`revision_id` text,
	`operation_id` text NOT NULL,
	`order_item_id` text NOT NULL,
	`production_id` text,
	`item_id` text NOT NULL,
	`lot_id` text,
	`destination` text NOT NULL,
	`quantity` text NOT NULL,
	`removal_id` text,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`encargo_id`) REFERENCES `encargo`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`revision_id`) REFERENCES `encargo_agreement_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_item_id`) REFERENCES `order_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`production_id`) REFERENCES `production`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`removal_id`) REFERENCES `stock_removal`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "encargo_disposition_destination_check" CHECK("encargo_disposition"."destination" in ('another_sale', 'waste', 'own_consumption', 'consumed_loss')),
	CONSTRAINT "encargo_disposition_quantity_check" CHECK(cast("encargo_disposition"."quantity" as numeric) >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_disposition_sequence_uidx` ON `encargo_disposition` (`sequence`);--> statement-breakpoint
CREATE INDEX `encargo_disposition_encargo_idx` ON `encargo_disposition` (`encargo_id`);--> statement-breakpoint
CREATE INDEX `encargo_disposition_operation_idx` ON `encargo_disposition` (`operation_id`);--> statement-breakpoint
CREATE INDEX `encargo_disposition_revision_idx` ON `encargo_disposition` (`revision_id`);--> statement-breakpoint
CREATE TABLE `encargo_handover_event` (
	`id` text PRIMARY KEY NOT NULL,
	`encargo_id` text NOT NULL,
	`kind` text NOT NULL,
	`operation_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`occurred_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`notes` text,
	`sequence` integer,
	FOREIGN KEY (`encargo_id`) REFERENCES `encargo`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "encargo_handover_event_kind_check" CHECK("encargo_handover_event"."kind" in ('dispatch', 'complete'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_handover_event_sequence_uidx` ON `encargo_handover_event` (`sequence`);--> statement-breakpoint
CREATE INDEX `encargo_handover_event_encargo_idx` ON `encargo_handover_event` (`encargo_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_handover_event_operation_idx` ON `encargo_handover_event` (`operation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_handover_event_complete_idx` ON `encargo_handover_event` (`encargo_id`) WHERE "encargo_handover_event"."kind" = 'complete';--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_handover_event_dispatch_idx` ON `encargo_handover_event` (`encargo_id`) WHERE "encargo_handover_event"."kind" = 'dispatch';--> statement-breakpoint
CREATE TABLE `encargo_payment` (
	`id` text PRIMARY KEY NOT NULL,
	`encargo_id` text NOT NULL,
	`kind` text DEFAULT 'payment' NOT NULL,
	`amount` integer NOT NULL,
	`payment_method` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`actor_id` text NOT NULL,
	`source` text NOT NULL,
	`cash_shift_id` text NOT NULL,
	`collection_channel` text NOT NULL,
	`collector_name` text,
	`collector_user_id` text,
	`reference` text,
	`authorization_id` text,
	`sequence` integer,
	FOREIGN KEY (`encargo_id`) REFERENCES `encargo`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cash_shift_id`) REFERENCES `cash_shift`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`collector_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`authorization_id`) REFERENCES `encargo_refund_authorization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "encargo_payment_kind_check" CHECK("encargo_payment"."kind" in ('payment', 'refund')),
	CONSTRAINT "encargo_payment_amount_check" CHECK("encargo_payment"."amount" > 0),
	CONSTRAINT "encargo_payment_payment_method_check" CHECK("encargo_payment"."payment_method" in ('efectivo', 'tarjeta', 'transferencia')),
	CONSTRAINT "encargo_payment_source_check" CHECK("encargo_payment"."source" in ('caja', 'admin')),
	CONSTRAINT "encargo_payment_collection_channel_check" CHECK("encargo_payment"."collection_channel" in ('pickup', 'delivery')),
	CONSTRAINT "encargo_payment_delivery_collector_check" CHECK("encargo_payment"."collection_channel" <> 'delivery' or ("encargo_payment"."collector_name" is not null and length(trim("encargo_payment"."collector_name")) > 0)),
	CONSTRAINT "encargo_payment_refund_auth_check" CHECK(("encargo_payment"."kind" = 'payment' and "encargo_payment"."authorization_id" is null) or ("encargo_payment"."kind" = 'refund' and "encargo_payment"."authorization_id" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_payment_sequence_uidx` ON `encargo_payment` (`sequence`);--> statement-breakpoint
CREATE INDEX `encargo_payment_encargo_idx` ON `encargo_payment` (`encargo_id`);--> statement-breakpoint
CREATE INDEX `encargo_payment_shift_idx` ON `encargo_payment` (`cash_shift_id`);--> statement-breakpoint
CREATE INDEX `encargo_payment_occurred_idx` ON `encargo_payment` (`occurred_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_payment_refund_authorization_idx` ON `encargo_payment` (`authorization_id`) WHERE "encargo_payment"."kind" = 'refund';--> statement-breakpoint
CREATE TABLE `encargo_refund_authorization` (
	`id` text PRIMARY KEY NOT NULL,
	`encargo_id` text NOT NULL,
	`amount` integer NOT NULL,
	`retained_amount` integer NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`authorized_by` text NOT NULL,
	`authorized_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`executed_by` text,
	`executed_at` integer,
	`execution_operation_id` text,
	`sequence` integer,
	FOREIGN KEY (`encargo_id`) REFERENCES `encargo`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`authorized_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`executed_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "encargo_refund_authorization_amount_check" CHECK("encargo_refund_authorization"."amount" >= 0),
	CONSTRAINT "encargo_refund_authorization_retained_amount_check" CHECK("encargo_refund_authorization"."retained_amount" >= 0),
	CONSTRAINT "encargo_refund_authorization_reason_check" CHECK(length(trim("encargo_refund_authorization"."reason")) > 0),
	CONSTRAINT "encargo_refund_authorization_status_check" CHECK("encargo_refund_authorization"."status" in ('pending', 'executed', 'superseded')),
	CONSTRAINT "encargo_refund_authorization_execution_check" CHECK(("encargo_refund_authorization"."status" = 'pending' and "encargo_refund_authorization"."executed_by" is null and "encargo_refund_authorization"."executed_at" is null and "encargo_refund_authorization"."execution_operation_id" is null) or ("encargo_refund_authorization"."status" = 'executed' and "encargo_refund_authorization"."executed_by" is not null and "encargo_refund_authorization"."executed_at" is not null and ("encargo_refund_authorization"."amount" = 0 or "encargo_refund_authorization"."execution_operation_id" is not null)) or "encargo_refund_authorization"."status" = 'superseded')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_refund_authorization_sequence_uidx` ON `encargo_refund_authorization` (`sequence`);--> statement-breakpoint
CREATE INDEX `encargo_refund_authorization_encargo_idx` ON `encargo_refund_authorization` (`encargo_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_refund_authorization_pending_idx` ON `encargo_refund_authorization` (`encargo_id`) WHERE "encargo_refund_authorization"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX `encargo_refund_authorization_execution_idx` ON `encargo_refund_authorization` (`execution_operation_id`) WHERE "encargo_refund_authorization"."execution_operation_id" is not null;--> statement-breakpoint
CREATE TABLE `encargo_requirement` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`item_id` text NOT NULL,
	`required_quantity` text NOT NULL,
	`available_quantity` text NOT NULL,
	`shortage_quantity` text NOT NULL,
	`allocated_quantity` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `encargo_agreement_revision`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "encargo_requirement_required_quantity_check" CHECK(cast("encargo_requirement"."required_quantity" as numeric) > 0),
	CONSTRAINT "encargo_requirement_shortage_quantity_check" CHECK(cast("encargo_requirement"."shortage_quantity" as numeric) >= 0),
	CONSTRAINT "encargo_requirement_allocated_quantity_check" CHECK(cast("encargo_requirement"."allocated_quantity" as numeric) >= 0)
);
--> statement-breakpoint
CREATE INDEX `encargo_requirement_revision_idx` ON `encargo_requirement` (`revision_id`);--> statement-breakpoint
CREATE INDEX `encargo_requirement_item_idx` ON `encargo_requirement` (`item_id`);--> statement-breakpoint
CREATE TABLE `stock_correction` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`lot_id` text,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`reason` text NOT NULL,
	`source` text NOT NULL,
	`before` text NOT NULL,
	`after` text NOT NULL,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stock_correction_kind_check" CHECK("stock_correction"."kind" in ('count', 'lot_dates', 'valuation')),
	CONSTRAINT "stock_correction_reason_check" CHECK(length(trim("stock_correction"."reason")) > 0),
	CONSTRAINT "stock_correction_source_check" CHECK(length(trim("stock_correction"."source")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_correction_sequence_uidx` ON `stock_correction` (`sequence`);--> statement-breakpoint
CREATE INDEX `stock_correction_item_idx` ON `stock_correction` (`item_id`);--> statement-breakpoint
CREATE TABLE `stock_item` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`canonical_unit` text NOT NULL,
	`increment` text NOT NULL,
	`low_stock_threshold` text NOT NULL,
	`lot_tracked` integer NOT NULL,
	`expiry_tracked` integer NOT NULL,
	`expiry_alert_days` integer NOT NULL,
	`purchase_units` text NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`physical_quantity` text DEFAULT '0' NOT NULL,
	`stock_value` text DEFAULT '0',
	`average_cost` text DEFAULT '0',
	`revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stock_lot` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`receipt_id` text,
	`production_id` text,
	`conversion_id` text,
	`label` text NOT NULL,
	`quantity` text NOT NULL,
	`remaining_quantity` text NOT NULL,
	`received_date` text NOT NULL,
	`expiry_date` text,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`receipt_id`) REFERENCES `stock_receipt`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stock_lot_origin_check" CHECK((("stock_lot"."receipt_id" is not null) + ("stock_lot"."production_id" is not null) + ("stock_lot"."conversion_id" is not null)) = 1)
);
--> statement-breakpoint
CREATE INDEX `stock_lot_item_expiry_idx` ON `stock_lot` (`item_id`,`expiry_date`);--> statement-breakpoint
CREATE INDEX `stock_lot_receipt_idx` ON `stock_lot` (`receipt_id`);--> statement-breakpoint
CREATE INDEX `stock_lot_production_idx` ON `stock_lot` (`production_id`);--> statement-breakpoint
CREATE INDEX `stock_lot_conversion_idx` ON `stock_lot` (`conversion_id`);--> statement-breakpoint
CREATE TABLE `stock_movement` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`receipt_id` text,
	`correction_id` text,
	`removal_id` text,
	`order_item_id` text,
	`reservation_id` text,
	`production_id` text,
	`conversion_id` text,
	`quantity` text NOT NULL,
	`value` text,
	`unit_cost` text,
	`currency` text DEFAULT 'USD' NOT NULL,
	`lot_id` text,
	`effective_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`reason` text DEFAULT 'receipt' NOT NULL,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`receipt_id`) REFERENCES `stock_receipt`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`correction_id`) REFERENCES `stock_correction`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`removal_id`) REFERENCES `stock_removal`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_item_id`) REFERENCES `order_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reservation_id`) REFERENCES `stock_reservation`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stock_movement_source_check" CHECK((("stock_movement"."receipt_id" is not null) + ("stock_movement"."removal_id" is not null) + ("stock_movement"."order_item_id" is not null) + ("stock_movement"."correction_id" is not null) + ("stock_movement"."production_id" is not null) + ("stock_movement"."conversion_id" is not null)) = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_movement_sequence_uidx` ON `stock_movement` (`sequence`);--> statement-breakpoint
CREATE UNIQUE INDEX `stock_movement_reservation_idx` ON `stock_movement` (`reservation_id`);--> statement-breakpoint
CREATE INDEX `stock_movement_correction_idx` ON `stock_movement` (`correction_id`);--> statement-breakpoint
CREATE INDEX `stock_movement_item_idx` ON `stock_movement` (`item_id`);--> statement-breakpoint
CREATE INDEX `stock_movement_receipt_idx` ON `stock_movement` (`receipt_id`);--> statement-breakpoint
CREATE INDEX `stock_movement_removal_idx` ON `stock_movement` (`removal_id`);--> statement-breakpoint
CREATE INDEX `stock_movement_lot_idx` ON `stock_movement` (`lot_id`);--> statement-breakpoint
CREATE INDEX `stock_movement_production_idx` ON `stock_movement` (`production_id`);--> statement-breakpoint
CREATE INDEX `stock_movement_conversion_idx` ON `stock_movement` (`conversion_id`);--> statement-breakpoint
CREATE TABLE `stock_receipt` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`payload` text NOT NULL,
	`entered_quantity` text NOT NULL,
	`purchase_unit` text NOT NULL,
	`factor` text NOT NULL,
	`canonical_quantity` text NOT NULL,
	`total_cost` text,
	`unit_cost` text,
	`currency` text DEFAULT 'USD' NOT NULL,
	`effective_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`source` text NOT NULL,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_receipt_sequence_uidx` ON `stock_receipt` (`sequence`);--> statement-breakpoint
CREATE INDEX `stock_receipt_item_idx` ON `stock_receipt` (`item_id`);--> statement-breakpoint
CREATE TABLE `stock_removal` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`lot_id` text,
	`payload` text NOT NULL,
	`quantity` text NOT NULL,
	`reason` text NOT NULL,
	`unit_cost` text,
	`value` text,
	`currency` text DEFAULT 'USD' NOT NULL,
	`effective_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`corrects_removal_id` text,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`corrects_removal_id`) REFERENCES `stock_removal`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_removal_sequence_uidx` ON `stock_removal` (`sequence`);--> statement-breakpoint
CREATE INDEX `stock_removal_item_idx` ON `stock_removal` (`item_id`);--> statement-breakpoint
CREATE INDEX `stock_removal_lot_idx` ON `stock_removal` (`lot_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `stock_removal_corrects_removal_uidx` ON `stock_removal` (`corrects_removal_id`);--> statement-breakpoint
CREATE TABLE `stock_reservation` (
	`id` text PRIMARY KEY NOT NULL,
	`order_item_id` text NOT NULL,
	`item_id` text NOT NULL,
	`lot_id` text,
	`quantity` text NOT NULL,
	`status` text NOT NULL,
	`actor_id` text NOT NULL,
	`resolved_at` integer,
	`resolved_by` text,
	`resolution_reason` text,
	`replaces_reservation_id` text,
	`planned_use_date` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`order_item_id`) REFERENCES `order_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`replaces_reservation_id`) REFERENCES `stock_reservation`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stock_reservation_quantity_check" CHECK(cast("stock_reservation"."quantity" as numeric) > 0),
	CONSTRAINT "stock_reservation_status_check" CHECK("stock_reservation"."status" in ('active', 'released', 'consumed', 'shortage'))
);
--> statement-breakpoint
CREATE INDEX `stock_reservation_item_idx` ON `stock_reservation` (`item_id`);--> statement-breakpoint
CREATE INDEX `stock_reservation_order_item_idx` ON `stock_reservation` (`order_item_id`);--> statement-breakpoint
CREATE TABLE `notification_config` (
	`id` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`event` text NOT NULL,
	`ephemeral` integer DEFAULT false NOT NULL,
	`persisted` integer DEFAULT false NOT NULL,
	`sound` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT "notification_config_role_check" CHECK("notification_config"."role" in ('admin', 'mesera', 'cocina', 'caja')),
	CONSTRAINT "notification_config_event_check" CHECK("notification_config"."event" in ('order_created', 'items_added', 'order_cancelled', 'order_in_progress', 'order_ready', 'order_partially_delivered', 'order_delivered', 'order_paid'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_config_role_event_key` ON `notification_config` (`role`,`event`);--> statement-breakpoint
CREATE TABLE `notification` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`event` text NOT NULL,
	`order_id` text,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`is_read` integer DEFAULT false NOT NULL,
	`read_at` integer,
	`expires_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `order`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notification_role_check" CHECK("notification"."role" in ('admin', 'mesera', 'cocina', 'caja')),
	CONSTRAINT "notification_event_check" CHECK("notification"."event" in ('order_created', 'items_added', 'order_cancelled', 'order_in_progress', 'order_ready', 'order_partially_delivered', 'order_delivered', 'order_paid'))
);
--> statement-breakpoint
CREATE INDEX `notification_userId_isRead_idx` ON `notification` (`user_id`,`is_read`);--> statement-breakpoint
CREATE INDEX `notification_userId_createdAt_idx` ON `notification` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notification_orderId_idx` ON `notification` (`order_id`);--> statement-breakpoint
CREATE TABLE `order` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text,
	`kind` text DEFAULT 'table' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`waitress_id` text NOT NULL,
	`cashier_id` text,
	`payment_method` text,
	`paid_at` integer,
	`notes` text,
	`total_amount` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `store_table`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`waitress_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cashier_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "order_kind_check" CHECK("order"."kind" in ('table', 'encargo')),
	CONSTRAINT "order_status_check" CHECK("order"."status" in ('pending', 'in_progress', 'partially_ready', 'ready', 'partially_delivered', 'delivered', 'paid', 'cancelled')),
	CONSTRAINT "order_kind_table_check" CHECK(("order"."kind" = 'table' and "order"."table_id" is not null) or ("order"."kind" = 'encargo' and "order"."table_id" is null))
);
--> statement-breakpoint
CREATE INDEX `order_tableId_idx` ON `order` (`table_id`);--> statement-breakpoint
CREATE INDEX `order_status_idx` ON `order` (`status`);--> statement-breakpoint
CREATE INDEX `order_kind_idx` ON `order` (`kind`);--> statement-breakpoint
CREATE INDEX `order_waitressId_idx` ON `order` (`waitress_id`);--> statement-breakpoint
CREATE INDEX `order_createdAt_idx` ON `order` (`created_at`);--> statement-breakpoint
CREATE TABLE `order_item` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`product_id` text NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`unit_price` integer NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`removed_at` integer,
	`product_name` text,
	`product_description` text,
	`fulfillment_mode` text DEFAULT 'kitchen_required' NOT NULL,
	`preparation_status` text DEFAULT 'pending' NOT NULL,
	`delivery_status` text DEFAULT 'pending' NOT NULL,
	`notes` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `order`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "order_item_fulfillment_mode_check" CHECK("order_item"."fulfillment_mode" in ('kitchen_required', 'ready_to_serve')),
	CONSTRAINT "order_item_preparation_status_check" CHECK("order_item"."preparation_status" in ('pending', 'preparing', 'ready')),
	CONSTRAINT "order_item_delivery_status_check" CHECK("order_item"."delivery_status" in ('pending', 'delivered'))
);
--> statement-breakpoint
CREATE INDEX `orderItem_orderId_idx` ON `order_item` (`order_id`);--> statement-breakpoint
CREATE INDEX `orderItem_preparationStatus_idx` ON `order_item` (`preparation_status`);--> statement-breakpoint
CREATE TABLE `order_item_modifier` (
	`id` text PRIMARY KEY NOT NULL,
	`order_item_id` text NOT NULL,
	`modifier_id` text,
	`name` text NOT NULL,
	`price_delta` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`order_item_id`) REFERENCES `order_item`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`modifier_id`) REFERENCES `modifier`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `orderItemModifier_orderItemId_idx` ON `order_item_modifier` (`order_item_id`);--> statement-breakpoint
CREATE TABLE `portion_conversion` (
	`id` text PRIMARY KEY NOT NULL,
	`source_item_id` text NOT NULL,
	`source_lot_id` text,
	`output_item_id` text NOT NULL,
	`source_product_id` text,
	`output_product_id` text,
	`compatibility_identity` text NOT NULL,
	`modifier_ids` text NOT NULL,
	`source_quantity` text NOT NULL,
	`configured_yield` text,
	`actual_yield` text NOT NULL,
	`loss_quantity` text NOT NULL,
	`payload` text NOT NULL,
	`consumed_value` text,
	`output_value` text,
	`loss_value` text,
	`valuation_status` text NOT NULL,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`source_item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`output_item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`output_product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "portion_conversion_source_quantity_check" CHECK(cast("portion_conversion"."source_quantity" as numeric) > 0),
	CONSTRAINT "portion_conversion_actual_yield_check" CHECK(cast("portion_conversion"."actual_yield" as numeric) >= 0),
	CONSTRAINT "portion_conversion_loss_quantity_check" CHECK(cast("portion_conversion"."loss_quantity" as numeric) >= 0),
	CONSTRAINT "portion_conversion_valuation_status_check" CHECK("portion_conversion"."valuation_status" in ('complete', 'incomplete'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `portion_conversion_sequence_uidx` ON `portion_conversion` (`sequence`);--> statement-breakpoint
CREATE INDEX `portion_conversion_source_idx` ON `portion_conversion` (`source_item_id`);--> statement-breakpoint
CREATE INDEX `portion_conversion_output_idx` ON `portion_conversion` (`output_item_id`);--> statement-breakpoint
CREATE TABLE `portion_conversion_output` (
	`id` text PRIMARY KEY NOT NULL,
	`conversion_id` text NOT NULL,
	`item_id` text NOT NULL,
	`lot_id` text,
	`quantity` text NOT NULL,
	`unit_cost` text,
	`value` text,
	`compatibility_identity` text NOT NULL,
	`source_lot_ids` text NOT NULL,
	FOREIGN KEY (`conversion_id`) REFERENCES `portion_conversion`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "portion_conversion_output_quantity_check" CHECK(cast("portion_conversion_output"."quantity" as numeric) > 0)
);
--> statement-breakpoint
CREATE INDEX `portion_conversion_output_conversion_idx` ON `portion_conversion_output` (`conversion_id`);--> statement-breakpoint
CREATE INDEX `portion_conversion_output_item_idx` ON `portion_conversion_output` (`item_id`);--> statement-breakpoint
CREATE TABLE `portion_conversion_policy` (
	`source_item_id` text PRIMARY KEY NOT NULL,
	`output_item_id` text NOT NULL,
	`configured_yield` text NOT NULL,
	`source_product_id` text,
	`output_product_id` text,
	`payload` text NOT NULL,
	`operation_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`source_item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`output_item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`output_product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "portion_conversion_policy_configured_yield_check" CHECK(cast("portion_conversion_policy"."configured_yield" as numeric) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `portion_conversion_policy_operation_uidx` ON `portion_conversion_policy` (`operation_id`);--> statement-breakpoint
CREATE INDEX `portion_conversion_policy_output_idx` ON `portion_conversion_policy` (`output_item_id`);--> statement-breakpoint
CREATE TABLE `category` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `modifier` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`name` text NOT NULL,
	`price_delta` integer DEFAULT 0 NOT NULL,
	`is_available` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `modifier_group`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `modifier_groupId_idx` ON `modifier` (`group_id`);--> statement-breakpoint
CREATE TABLE `modifier_group` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`name` text NOT NULL,
	`min_select` integer DEFAULT 0 NOT NULL,
	`max_select` integer DEFAULT 1 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `modifierGroup_productId_idx` ON `modifier_group` (`product_id`);--> statement-breakpoint
CREATE TABLE `product` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`price` integer NOT NULL,
	`category_id` text NOT NULL,
	`image` text,
	`is_available` integer DEFAULT true NOT NULL,
	`fulfillment_mode` text DEFAULT 'kitchen_required' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`stock_count` integer,
	`low_stock_threshold` integer,
	`inventory_policy` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `category`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "product_fulfillment_mode_check" CHECK("product"."fulfillment_mode" in ('kitchen_required', 'ready_to_serve')),
	CONSTRAINT "product_inventory_policy_check" CHECK("product"."inventory_policy" is null or "product"."inventory_policy" in ('untracked', 'direct_stock', 'recipe'))
);
--> statement-breakpoint
CREATE INDEX `product_categoryId_idx` ON `product` (`category_id`);--> statement-breakpoint
CREATE TABLE `store_table` (
	`id` text PRIMARY KEY NOT NULL,
	`number` integer NOT NULL,
	`label` text,
	`capacity` integer,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `store_table_number_unique` ON `store_table` (`number`);--> statement-breakpoint
CREATE TABLE `price_history` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`modifier_id` text,
	`subject_name` text NOT NULL,
	`previous_amount` integer,
	`new_amount` integer NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`actor_id` text,
	`reason` text,
	`effective_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_history_sequence_uidx` ON `price_history` (`sequence`);--> statement-breakpoint
CREATE INDEX `price_history_product_recorded_idx` ON `price_history` (`product_id`,`recorded_at`);--> statement-breakpoint
CREATE TABLE `order_item_recipe` (
	`order_item_id` text PRIMARY KEY NOT NULL,
	`recipe_revision_id` text NOT NULL,
	`compatibility_identity` text NOT NULL,
	FOREIGN KEY (`order_item_id`) REFERENCES `order_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`recipe_revision_id`) REFERENCES `recipe_revision`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `production` (
	`id` text PRIMARY KEY NOT NULL,
	`recipe_revision_id` text NOT NULL,
	`product_id` text NOT NULL,
	`output_item_id` text NOT NULL,
	`compatibility_identity` text NOT NULL,
	`modifier_ids` text NOT NULL,
	`quantity` text NOT NULL,
	`theoretical_output` text NOT NULL,
	`status` text NOT NULL,
	`start_payload` text NOT NULL,
	`complete_payload` text,
	`complete_operation_id` text,
	`consumed_value` text,
	`output_quantity` text,
	`output_value` text,
	`loss_value` text,
	`valuation_status` text NOT NULL,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`completed_at` integer,
	`completed_by` text,
	`assigned_order_item_id` text,
	`sequence` integer,
	FOREIGN KEY (`recipe_revision_id`) REFERENCES `recipe_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`output_item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assigned_order_item_id`) REFERENCES `order_item`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "production_quantity_check" CHECK(cast("production"."quantity" as numeric) > 0),
	CONSTRAINT "production_theoretical_output_check" CHECK(cast("production"."theoretical_output" as numeric) > 0),
	CONSTRAINT "production_status_check" CHECK("production"."status" in ('in_progress', 'completed')),
	CONSTRAINT "production_valuation_status_check" CHECK("production"."valuation_status" in ('complete', 'incomplete'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `production_sequence_uidx` ON `production` (`sequence`);--> statement-breakpoint
CREATE INDEX `production_product_idx` ON `production` (`product_id`);--> statement-breakpoint
CREATE INDEX `production_status_idx` ON `production` (`status`);--> statement-breakpoint
CREATE INDEX `production_assigned_order_item_idx` ON `production` (`assigned_order_item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `production_complete_operation_uidx` ON `production` (`complete_operation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `production_assigned_order_item_uidx` ON `production` (`assigned_order_item_id`) WHERE "production"."assigned_order_item_id" is not null;--> statement-breakpoint
CREATE TABLE `production_input` (
	`id` text PRIMARY KEY NOT NULL,
	`production_id` text NOT NULL,
	`item_id` text NOT NULL,
	`lot_id` text,
	`quantity` text NOT NULL,
	`role` text NOT NULL,
	`unit_cost` text,
	`value` text,
	`unit_factor` text,
	`reservation_id` text,
	FOREIGN KEY (`production_id`) REFERENCES `production`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reservation_id`) REFERENCES `stock_reservation`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "production_input_quantity_check" CHECK(cast("production_input"."quantity" as numeric) > 0)
);
--> statement-breakpoint
CREATE INDEX `production_input_production_idx` ON `production_input` (`production_id`);--> statement-breakpoint
CREATE INDEX `production_input_item_idx` ON `production_input` (`item_id`);--> statement-breakpoint
CREATE TABLE `production_output` (
	`id` text PRIMARY KEY NOT NULL,
	`production_id` text NOT NULL,
	`item_id` text NOT NULL,
	`lot_id` text,
	`quantity` text NOT NULL,
	`unit_cost` text,
	`value` text,
	`compatibility_identity` text NOT NULL,
	`source_lot_ids` text NOT NULL,
	FOREIGN KEY (`production_id`) REFERENCES `production`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lot_id`) REFERENCES `stock_lot`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "production_output_quantity_check" CHECK(cast("production_output"."quantity" as numeric) > 0)
);
--> statement-breakpoint
CREATE INDEX `production_output_production_idx` ON `production_output` (`production_id`);--> statement-breakpoint
CREATE INDEX `production_output_item_idx` ON `production_output` (`item_id`);--> statement-breakpoint
CREATE TABLE `recipe` (
	`product_id` text PRIMARY KEY NOT NULL,
	`current_revision_id` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`current_revision_id`) REFERENCES `recipe_revision`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `recipe_revision` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`payload` text NOT NULL,
	`yield_quantity` text NOT NULL,
	`output_item_id` text NOT NULL,
	`compatibility_identity` text NOT NULL,
	`unit_factors` text NOT NULL,
	`actor_id` text NOT NULL,
	`recorded_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`output_item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "recipe_revision_yield_quantity_check" CHECK(cast("recipe_revision"."yield_quantity" as numeric) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recipe_revision_sequence_uidx` ON `recipe_revision` (`sequence`);--> statement-breakpoint
CREATE INDEX `recipe_revision_product_idx` ON `recipe_revision` (`product_id`);--> statement-breakpoint
CREATE INDEX `recipe_revision_output_idx` ON `recipe_revision` (`output_item_id`);--> statement-breakpoint
CREATE TABLE `recipe_revision_component` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`item_id` text NOT NULL,
	`quantity` text NOT NULL,
	`role` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `recipe_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "recipe_revision_component_quantity_check" CHECK(cast("recipe_revision_component"."quantity" as numeric) > 0),
	CONSTRAINT "recipe_revision_component_role_check" CHECK("recipe_revision_component"."role" in ('ingredient', 'packaging', 'prepared_component'))
);
--> statement-breakpoint
CREATE INDEX `recipe_revision_component_revision_idx` ON `recipe_revision_component` (`revision_id`);--> statement-breakpoint
CREATE INDEX `recipe_revision_component_item_idx` ON `recipe_revision_component` (`item_id`);--> statement-breakpoint
CREATE TABLE `recipe_revision_option_effect` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`modifier_id` text NOT NULL,
	`modifier_name` text NOT NULL,
	`kind` text NOT NULL,
	`target_item_id` text,
	`item_id` text,
	`quantity` text,
	`role` text,
	FOREIGN KEY (`revision_id`) REFERENCES `recipe_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `stock_item`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "recipe_revision_option_effect_kind_check" CHECK("recipe_revision_option_effect"."kind" in ('extra', 'remove', 'substitute')),
	CONSTRAINT "recipe_revision_option_effect_quantity_check" CHECK("recipe_revision_option_effect"."quantity" is null or cast("recipe_revision_option_effect"."quantity" as numeric) > 0),
	CONSTRAINT "recipe_revision_option_effect_role_check" CHECK("recipe_revision_option_effect"."role" is null or "recipe_revision_option_effect"."role" in ('ingredient', 'packaging', 'prepared_component'))
);
--> statement-breakpoint
CREATE INDEX `recipe_revision_option_revision_idx` ON `recipe_revision_option_effect` (`revision_id`);--> statement-breakpoint
CREATE TABLE `store_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_by_id` text,
	FOREIGN KEY (`updated_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `store_settings_key_unique` ON `store_settings` (`key`);