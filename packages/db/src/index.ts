import { env } from "@pan-de-yuca/env/server";
import { drizzle } from "drizzle-orm/node-postgres";

// biome-ignore lint/performance/noNamespaceImport: drizzle expects a schema namespace object
import * as schema from "./schema";

export const db = drizzle(env.DATABASE_URL, { schema });
