-- stock_item.revision changes on every write that affects an item's stock,
-- including A-to-B-to-A edits (port of the Postgres revise_stock_item and
-- revise_related_stock_item triggers). The WHEN guard stops the trigger's own
-- update from re-firing it.
CREATE TRIGGER `stock_item_revise` AFTER UPDATE ON `stock_item` FOR EACH ROW WHEN NEW.`revision` IS OLD.`revision` BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_lot_revise_item_insert` AFTER INSERT ON `stock_lot` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` = NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_lot_revise_item_update` AFTER UPDATE ON `stock_lot` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `stock_lot_revise_item_delete` AFTER DELETE ON `stock_lot` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` = OLD.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_reservation_revise_item_insert` AFTER INSERT ON `stock_reservation` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` = NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_reservation_revise_item_update` AFTER UPDATE ON `stock_reservation` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `stock_reservation_revise_item_delete` AFTER DELETE ON `stock_reservation` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` = OLD.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_movement_revise_item_insert` AFTER INSERT ON `stock_movement` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` = NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_movement_revise_item_update` AFTER UPDATE ON `stock_movement` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `stock_movement_revise_item_delete` AFTER DELETE ON `stock_movement` FOR EACH ROW BEGIN
  UPDATE `stock_item` SET `revision` = lower(hex(randomblob(16))) WHERE `id` = OLD.`item_id`;
END;
--> statement-breakpoint
-- History tables number their rows in insertion order. Millisecond
-- timestamps can tie (Postgres used distinct clock_timestamp() values), so
-- history reads order by `sequence` after the timestamp. SQLite has a single
-- writer, so max + 1 cannot race.
CREATE TRIGGER `stock_receipt_sequence` AFTER INSERT ON `stock_receipt` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `stock_receipt` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `stock_receipt`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_removal_sequence` AFTER INSERT ON `stock_removal` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `stock_removal` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `stock_removal`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_correction_sequence` AFTER INSERT ON `stock_correction` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `stock_correction` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `stock_correction`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `stock_movement_sequence` AFTER INSERT ON `stock_movement` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `stock_movement` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `stock_movement`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `inventory_cutover_event_sequence` AFTER INSERT ON `inventory_cutover_event` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `inventory_cutover_event` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `inventory_cutover_event`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `encargo_refund_authorization_sequence` AFTER INSERT ON `encargo_refund_authorization` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `encargo_refund_authorization` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `encargo_refund_authorization`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `encargo_handover_event_sequence` AFTER INSERT ON `encargo_handover_event` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `encargo_handover_event` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `encargo_handover_event`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `encargo_disposition_sequence` AFTER INSERT ON `encargo_disposition` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `encargo_disposition` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `encargo_disposition`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `encargo_payment_sequence` AFTER INSERT ON `encargo_payment` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `encargo_payment` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `encargo_payment`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `price_history_sequence` AFTER INSERT ON `price_history` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `price_history` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `price_history`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `production_sequence` AFTER INSERT ON `production` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `production` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `production`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `recipe_revision_sequence` AFTER INSERT ON `recipe_revision` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `recipe_revision` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `recipe_revision`) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `portion_conversion_sequence` AFTER INSERT ON `portion_conversion` FOR EACH ROW WHEN NEW.`sequence` IS NULL BEGIN
  UPDATE `portion_conversion` SET `sequence` = (SELECT coalesce(max(`sequence`), 0) + 1 FROM `portion_conversion`) WHERE `id` = NEW.`id`;
END;
