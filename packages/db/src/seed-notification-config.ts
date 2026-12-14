import dotenv from "dotenv";
import { sql } from "drizzle-orm";

import { NOTIFICATION_CONFIG_DEFAULTS } from "./notification-config-defaults";

dotenv.config({
  path: new URL("../../../apps/web/.env", import.meta.url).pathname,
});

async function seed() {
  const { db } = await import("./index");
  const { notificationConfig } = await import("./schema/notification-config");

  const totalDefaultRows = NOTIFICATION_CONFIG_DEFAULTS.length;

  console.log(
    `Seeding notification_config with ${totalDefaultRows} default rows...`
  );

  await db
    .insert(notificationConfig)
    .values(NOTIFICATION_CONFIG_DEFAULTS)
    .onConflictDoNothing({
      target: [notificationConfig.role, notificationConfig.event],
    });

  const count = await db
    .select({ count: sql<number>`count(*)` })
    .from(notificationConfig);

  console.log(`Done. notification_config has ${count[0]?.count} rows.`);
  process.exit(0);
}

seed().catch((error: unknown) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
