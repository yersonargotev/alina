import { db } from "@alina/db";
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from "@alina/db/schema";
import { and, eq, gt, inArray, isNull, max, min, or } from "drizzle-orm";

/** An OAuth client a person has let act on their behalf */
export interface ConnectedApp {
  clientId: string;
  /** The name the client declared when it registered */
  name: string;
  connectedAt: Date;
  /**
   * When the client last obtained or renewed its tokens. Access tokens are
   * not stored, so this is the closest record of use (within their 1-hour
   * lifetime); null when the client holds no refresh token.
   */
  lastUsedAt: Date | null;
}

const UNNAMED_APP = "Aplicación sin nombre";

const liveRefreshTokens = (userId: string, now: Date) =>
  and(
    eq(oauthRefreshToken.userId, userId),
    isNull(oauthRefreshToken.revoked),
    or(
      isNull(oauthRefreshToken.expiresAt),
      gt(oauthRefreshToken.expiresAt, now)
    )
  );

/**
 * The apps connected to a person's account: the clients they consented to
 * through the authorization flow, plus clients holding a live refresh token
 * granted another way (the device flow stores no consent).
 */
export const listConnectedApps = async (
  userId: string
): Promise<ConnectedApp[]> => {
  const [consents, tokens] = await Promise.all([
    db
      .select({
        clientId: oauthConsent.clientId,
        connectedAt: min(oauthConsent.createdAt),
      })
      .from(oauthConsent)
      .where(eq(oauthConsent.userId, userId))
      .groupBy(oauthConsent.clientId),
    db
      .select({
        clientId: oauthRefreshToken.clientId,
        firstIssuedAt: min(oauthRefreshToken.createdAt),
        lastIssuedAt: max(oauthRefreshToken.createdAt),
      })
      .from(oauthRefreshToken)
      .where(liveRefreshTokens(userId, new Date()))
      .groupBy(oauthRefreshToken.clientId),
  ]);
  const clientIds = [
    ...new Set([...consents, ...tokens].map((row) => row.clientId)),
  ];
  if (clientIds.length === 0) {
    return [];
  }
  const clients = await db
    .select({ clientId: oauthClient.clientId, name: oauthClient.name })
    .from(oauthClient)
    .where(inArray(oauthClient.clientId, clientIds));
  const nameOf = new Map(
    clients.map((client) => [client.clientId, client.name])
  );
  const consentOf = new Map(consents.map((row) => [row.clientId, row]));
  const tokensOf = new Map(tokens.map((row) => [row.clientId, row]));

  return clientIds
    .map((clientId) => ({
      clientId,
      name: nameOf.get(clientId) ?? UNNAMED_APP,
      connectedAt:
        consentOf.get(clientId)?.connectedAt ??
        tokensOf.get(clientId)?.firstIssuedAt ??
        new Date(0),
      lastUsedAt: tokensOf.get(clientId)?.lastIssuedAt ?? null,
    }))
    .toSorted((a, b) => b.connectedAt.getTime() - a.connectedAt.getTime());
};

/**
 * Whether a person's grant to a client is still in force. Access tokens are
 * signed JWTs that cannot be revoked, so the MCP endpoint asks this on every
 * call: once the app is revoked, its unexpired tokens stop working too.
 */
export const isAppConnected = async (userId: string, clientId: string) => {
  const [consent] = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(
      and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId))
    )
    .limit(1);
  if (consent) {
    return true;
  }
  const [token] = await db
    .select({ id: oauthRefreshToken.id })
    .from(oauthRefreshToken)
    .where(
      and(
        liveRefreshTokens(userId, new Date()),
        eq(oauthRefreshToken.clientId, clientId)
      )
    )
    .limit(1);
  return token !== undefined;
};

/**
 * Cuts a client off from a person's account: removes the consent and every
 * token the client holds for them, so it must ask for consent again. Other
 * people's grants to the same client are untouched.
 */
export const revokeConnectedApp = async (userId: string, clientId: string) => {
  // A batch runs atomically: no token outlives its consent.
  await db.batch([
    db
      .delete(oauthConsent)
      .where(
        and(
          eq(oauthConsent.userId, userId),
          eq(oauthConsent.clientId, clientId)
        )
      ),
    db
      .delete(oauthAccessToken)
      .where(
        and(
          eq(oauthAccessToken.userId, userId),
          eq(oauthAccessToken.clientId, clientId)
        )
      ),
    db
      .delete(oauthRefreshToken)
      .where(
        and(
          eq(oauthRefreshToken.userId, userId),
          eq(oauthRefreshToken.clientId, clientId)
        )
      ),
  ]);
};
