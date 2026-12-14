import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

const migrationsFolder = new URL("migrations", import.meta.url).pathname;

/** Applies the generated migrations to the libSQL database at `url`. */
export const migrateDatabase = async (
  url: string,
  authToken?: string
): Promise<void> => {
  const client = createClient({ url, authToken });
  try {
    await migrate(drizzle({ client }), { migrationsFolder });
  } finally {
    client.close();
  }
};
