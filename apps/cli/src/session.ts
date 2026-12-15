import { z } from "zod";

/** Where the CLI keeps secrets: the OS keychain, one entry per server */
export interface Keychain {
  get: (name: string) => Promise<string | null>;
  set: (name: string, value: string) => Promise<void>;
  delete: (name: string) => Promise<boolean>;
}

export type Fetch = (
  url: string | URL,
  init?: RequestInit
) => Promise<Response>;

/** A failure the CLI reports as a message and a non-zero exit */
export class CliError extends Error {
  override name = "CliError";
}

const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
// openid for whoami (userinfo), offline_access for a refresh token.
const SCOPES = "openid profile email offline_access";
// Refresh a little before the server would reject the token.
const EXPIRY_MARGIN_MS = 30_000;

const tokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresAt: z.number(),
});
const credentialsSchema = z.object({
  clientId: z.string(),
  tokens: tokensSchema.optional(),
});
type Credentials = z.infer<typeof credentialsSchema>;

const oauthErrorSchema = z.object({
  error: z.string(),
  error_description: z.string().optional(),
});
const oauthError = (json: unknown) => oauthErrorSchema.safeParse(json).data;

const tokenResponseSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
});
const deviceCodeSchema = z.object({
  device_code: z.string(),
  user_code: z.string(),
  verification_uri: z.string(),
  verification_uri_complete: z.string(),
  expires_in: z.number(),
  interval: z.number(),
});
const userInfoSchema = z.object({
  sub: z.string(),
  name: z.string().optional(),
  email: z.string().optional(),
  role: z.string().optional(),
});
export type UserInfo = z.infer<typeof userInfoSchema>;

interface SessionIo {
  fetch: Fetch;
  keychain: Keychain;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

/**
 * The signed-in person on one Alina server: OAuth tokens obtained with the
 * device authorization grant, kept in the keychain and refreshed on demand.
 */
export const createSession = (server: string, io: SessionIo) => {
  const endpoint = (path: string) => new URL(path, server).href;
  const resource = endpoint("/mcp");

  const post = async (path: string, body: Record<string, string>) => {
    const response = await io.fetch(endpoint(path), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
    });
    const json: unknown = await response.json().catch(() => null);
    return { ok: response.ok, json };
  };

  const load = async (): Promise<Credentials | null> => {
    const stored = await io.keychain.get(server);
    return stored ? credentialsSchema.parse(JSON.parse(stored)) : null;
  };
  const save = async (credentials: Credentials) =>
    await io.keychain.set(server, JSON.stringify(credentials));

  const tokensOf = (json: unknown) => {
    const tokens = tokenResponseSchema.parse(json);
    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: io.now() + tokens.expires_in * 1000,
    };
  };

  /** This CLI as an OAuth client of the server, registered once */
  const clientId = async () => {
    const stored = await load();
    if (stored) {
      return stored.clientId;
    }
    const response = await io.fetch(endpoint("/api/auth/oauth2/register"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Alina CLI",
        token_endpoint_auth_method: "none",
        grant_types: [DEVICE_CODE_GRANT, "refresh_token"],
        response_types: [],
      }),
    });
    const json: unknown = await response.json().catch(() => null);
    const registered = z.object({ client_id: z.string() }).safeParse(json);
    if (!registered.success) {
      throw new CliError(
        `No se pudo registrar el CLI en ${server}: ${oauthError(json)?.error_description ?? response.status}`
      );
    }
    await save({ clientId: registered.data.client_id });
    return registered.data.client_id;
  };

  const signedOut = () =>
    new CliError(`No has iniciado sesión en ${server}. Ejecuta: alina login`);

  const refresh = async () => {
    const stored = await load();
    if (!stored?.tokens) {
      throw signedOut();
    }
    const { ok, json } = await post("/api/auth/oauth2/token", {
      grant_type: "refresh_token",
      refresh_token: stored.tokens.refreshToken,
      client_id: stored.clientId,
      resource,
    });
    if (!ok) {
      await save({ clientId: stored.clientId });
      throw new CliError("Tu sesión expiró. Ejecuta: alina login");
    }
    const tokens = tokensOf(json);
    await save({ clientId: stored.clientId, tokens });
    return tokens.accessToken;
  };

  /** A valid access token, refreshed when it has expired */
  const accessToken = async () => {
    const stored = await load();
    if (!stored?.tokens) {
      throw signedOut();
    }
    if (stored.tokens.expiresAt - EXPIRY_MARGIN_MS <= io.now()) {
      return await refresh();
    }
    return stored.tokens.accessToken;
  };

  /**
   * Signs in with the device authorization grant: the person approves the
   * printed code in a browser where they are signed in to Alina.
   */
  const login = async (print: (text: string) => void) => {
    const id = await clientId();
    const requested = await post("/api/auth/device/code", {
      client_id: id,
      scope: SCOPES,
      resource,
    });
    if (!requested.ok) {
      throw new CliError(
        `No se pudo iniciar sesión: ${oauthError(requested.json)?.error_description ?? "respuesta inesperada del servidor"}`
      );
    }
    const device = deviceCodeSchema.parse(requested.json);
    print(
      `Abre ${device.verification_uri_complete} en un navegador con tu sesión de Alina y confirma el código ${device.user_code}.\n`
    );
    const deadline = io.now() + device.expires_in * 1000;
    let intervalMs = device.interval * 1000;
    while (io.now() < deadline) {
      await io.sleep(intervalMs);
      const polled = await post("/api/auth/oauth2/token", {
        grant_type: DEVICE_CODE_GRANT,
        device_code: device.device_code,
        client_id: id,
      });
      if (polled.ok) {
        await save({ clientId: id, tokens: tokensOf(polled.json) });
        return;
      }
      const error = oauthError(polled.json)?.error;
      if (error === "slow_down") {
        intervalMs += 5000;
      } else if (error === "access_denied") {
        throw new CliError("Se rechazó el acceso.");
      } else if (error !== "authorization_pending") {
        break;
      }
    }
    throw new CliError("El código expiró. Vuelve a ejecutar: alina login");
  };

  /** Ends the session: revokes the refresh token and forgets the tokens */
  const logout = async () => {
    const stored = await load();
    if (!stored?.tokens) {
      return false;
    }
    await post("/api/auth/oauth2/revoke", {
      token: stored.tokens.refreshToken,
      token_type_hint: "refresh_token",
      client_id: stored.clientId,
    });
    await save({ clientId: stored.clientId });
    return true;
  };

  const getUserInfo = async (token: string) =>
    await io.fetch(endpoint("/api/auth/oauth2/userinfo"), {
      headers: { authorization: `Bearer ${token}` },
    });

  /** Who the server says the signed-in person is, with their current role */
  const userInfo = async (): Promise<UserInfo> => {
    let response = await getUserInfo(await accessToken());
    if (response.status === 401) {
      response = await getUserInfo(await refresh());
    }
    if (!response.ok) {
      throw new CliError(
        `No se pudo consultar tu usuario (${response.status}).`
      );
    }
    return userInfoSchema.parse(await response.json());
  };

  return { accessToken, refresh, login, logout, userInfo };
};

export type Session = ReturnType<typeof createSession>;
