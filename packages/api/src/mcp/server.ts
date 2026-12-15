import { McpServer } from "@modelcontextprotocol/server";
import { TRPCError } from "@trpc/server";

import type { AgentCaller, AgentTool } from "./tools";

/** What the server tells every agent before it picks a tool (glossary terms) */
export const AGENT_INSTRUCTIONS = `Alina runs a pastry business: coffee service, bakery, custom cakes and breakfast. You act on behalf of the signed-in staff member and can do exactly what their role allows.

- An encargo (advance order) is an order of products to be fulfilled on an agreed date, with the customer's contact and, for delivery, the delivery information. It is not a table order: orders taken at a table or the counter are outside these tools. Say "encargo", never "pedido".
- Tools that take an operation_id are safe to retry: generate a new UUID once per intended operation and send the same operation_id again when you retry it. A retry returns the original result instead of repeating the operation.
- Money amounts and quantities are exact decimal strings. Never round them.
- Errors come from Alina in Spanish. Relay them to the person as they are; FORBIDDEN means the person's role does not allow the operation.`;

/** What happened to one tool call, for the per-call log line */
export interface ToolCallOutcome {
  tool: string;
  /** "ok", or the API error code that ended the call */
  outcome: string;
  durationMs: number;
}

const toolError = (error: unknown) => {
  const known =
    error instanceof TRPCError && error.code !== "INTERNAL_SERVER_ERROR";
  if (!known) {
    console.error("MCP tool call failed", error);
  }
  const code = known ? error.code : "INTERNAL_SERVER_ERROR";
  // API messages are already in Spanish and pass through unchanged.
  const message = known ? error.message : "Error interno del servidor";
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
    structuredContent: { error: { code, message } },
  };
};

/**
 * An MCP server exposing `tools` to one person: every call runs through
 * `caller`, so the API's role checks, validation and realtime events apply.
 * Only tools are exposed: no resources, no prompts.
 */
export const createAgentServer = ({
  caller,
  tools,
  onToolCall,
}: {
  caller: AgentCaller;
  tools: readonly AgentTool[];
  onToolCall: (outcome: ToolCallOutcome) => void;
}) => {
  const server = new McpServer(
    { name: "alina", version: "1.0.0" },
    { instructions: AGENT_INSTRUCTIONS }
  );
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        outputSchema: tool.output,
        annotations: tool.annotations,
      },
      async (args) => {
        const startedAt = Date.now();
        const finish = (outcome: string) =>
          onToolCall({
            tool: tool.name,
            outcome,
            durationMs: Date.now() - startedAt,
          });
        try {
          const { structuredContent, text } = await tool.call(caller, args);
          finish("ok");
          return { content: [{ type: "text", text }], structuredContent };
        } catch (error) {
          const result = toolError(error);
          finish(result.structuredContent.error.code);
          return result;
        }
      }
    );
  }
  return server;
};
