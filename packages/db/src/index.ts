import { env } from "@alina/env/server";
import { drizzle } from "drizzle-orm/libsql";

import * as schema from "./schema";

export const db = drizzle({ connection: { url: env.DATABASE_URL }, schema });
