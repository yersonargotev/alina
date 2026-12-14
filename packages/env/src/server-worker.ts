// The Worker's env: vars and secrets from Wrangler, never process.env.
// Selected over ./server.ts by the `workerd` export condition.
import { env as workerEnv } from "cloudflare:workers";

import { createServerEnv } from "./server-env";

export const env = createServerEnv(workerEnv);
