import { invalidTokenResponse, protectMcpRequest } from "@alina/auth/mcp";
import { db } from "@alina/db";
import { user } from "@alina/db/schema";
import type { RealtimePublisher } from "@alina/realtime/events";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { eq } from "drizzle-orm";

import { isAppConnected } from "../lib/connected-apps";
import { appRouter } from "../routers";
import { createAgentServer } from "./server";
import type { ToolCallOutcome } from "./server";
import { agentTools } from "./tools";
import type { AgentTool } from "./tools";

/** The structured line logged for every tool call */
export interface ToolCallLog extends ToolCallOutcome {
  event: "mcp_tool_call";
  userId: string;
  clientId: string;
}

export interface McpEndpointOptions {
  /** Announces each write to live screens; omitted, nothing is published */
  publisher?: RealtimePublisher;
  /** The tool catalog; tests may add tools of their own */
  tools?: readonly AgentTool[];
  log?: (entry: ToolCallLog) => void;
}

type UserRow = typeof user.$inferSelect;

const isBanned = (row: UserRow) =>
  row.banned === true &&
  (row.banExpires === null || row.banExpires.getTime() > Date.now());

const rejected = (message: string) =>
  Response.json(
    { jsonrpc: "2.0", error: { code: -32_001, message }, id: null },
    { status: 403 }
  );

/**
 * The `/mcp` endpoint: stateless Streamable HTTP, with the 2025-era
 * stateless fallback. Every request verifies its access token, then loads
 * the person from the database, so a ban or a role change applies on the
 * next call; role claims in the token are never trusted. A token whose app
 * the person revoked is answered 401, although it has not expired.
 */
export const createMcpEndpoint = ({
  publisher,
  tools = agentTools,
  log = (entry) => console.info(JSON.stringify(entry)),
}: McpEndpointOptions = {}) =>
  protectMcpRequest(async (request, claims) => {
    const userId = String(claims.sub);
    const clientId = String(claims.azp);
    if (!(await isAppConnected(userId, clientId))) {
      return invalidTokenResponse(request, "The app's access was revoked");
    }
    const person = await db.query.user.findFirst({
      where: eq(user.id, userId),
    });
    if (!person || isBanned(person)) {
      return rejected("Tu usuario está bloqueado");
    }
    const now = new Date();
    const caller = appRouter.createCaller({
      publisher,
      session: {
        user: person,
        session: {
          id: typeof claims.sid === "string" ? claims.sid : `mcp:${clientId}`,
          userId,
          token: "",
          expiresAt: new Date((claims.exp ?? 0) * 1000),
          createdAt: now,
          updatedAt: now,
        },
      },
    });
    const handler = createMcpHandler(
      () =>
        createAgentServer({
          caller,
          tools,
          onToolCall: (outcome) =>
            log({ event: "mcp_tool_call", userId, clientId, ...outcome }),
        }),
      { legacy: "stateless" }
    );
    return await handler.fetch(request);
  });
