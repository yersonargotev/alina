import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  clientPrefix: "VITE_",
  client: {
    VITE_SITE_URL: z.url(),
    VITE_SUPABASE_URL: z.url(),
    VITE_SUPABASE_ANON_KEY: z.string().min(1),
  },
  // Vite injects import.meta.env; this package does not load Vite's client types
  runtimeEnv: (
    import.meta as unknown as {
      env: Record<string, string | boolean | undefined>;
    }
  ).env,
  emptyStringAsUndefined: true,
});
