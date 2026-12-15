import { ac, roles } from "@alina/auth/permissions";
import {
  oauthDeviceAuthorizationClient,
  oauthProviderClient,
} from "@better-auth/oauth-provider/client";
import { adminClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  plugins: [
    adminClient({
      ac,
      roles,
    }),
    // On the login and consent pages of an OAuth flow, sends the signed
    // authorization request along so signing in continues that flow.
    oauthProviderClient(),
    // The /device page approves the code the alina CLI shows.
    oauthDeviceAuthorizationClient(),
  ],
});
