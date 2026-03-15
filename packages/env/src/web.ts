import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  clientPrefix: "VITE_",
  client: {
    VITE_SERVER_URL: z.url(),
    VITE_SUPABASE_URL: z.url(),
    VITE_SUPABASE_ANON_KEY: z.string().min(1),
  },
  // biome-ignore lint/suspicious/noExplicitAny: Vite import.meta.env typing
  runtimeEnv: (import.meta as any).env,
  emptyStringAsUndefined: true,
});
