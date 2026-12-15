# Agents act as delegated users through one MCP surface; the CLI is an MCP client

Alina opens to AI agents through a remote MCP server at `/mcp` in the same Worker. Better Auth acts as its OAuth 2.1 authorization server, through `@better-auth/mcp`, so no second auth server is needed. Every agent acts **on behalf of a signed-in person** and inherits that person's role, so the existing tRPC role checks remain the only authorization. There is no agent identity, service account or extra OAuth scope. Each tool calls the existing procedures through `appRouter.createCaller` with the delegating user's session. Business rules, transactions and realtime events therefore stay in the API, and the tools only orchestrate them. The tool set is curated by task rather than mirroring the roughly 90 procedures one to one.

The CLI is an **MCP client of that same endpoint**, not a tRPC client. It signs in with the OAuth device authorization grant and builds its commands from `tools/list`. Agent-facing operations are therefore defined once, on the server, and the two surfaces cannot drift apart.

## Considered Options

- **Agent identity with its own role.** Rejected: it duplicates RBAC and hides which person is responsible for an action.
- **CLI as a typed tRPC client with handwritten commands.** Rejected: it creates a second curated surface to keep in sync with the MCP tools.
- **Cloudflare `agents` with `@cloudflare/workers-oauth-provider`.** Rejected: it adds a second authorization server next to Better Auth.
- **Mirroring every procedure as a tool.** Rejected: with that many tools the model picks worse, and some procedures exist only for the UI.

## Consequences

- Actions are attributed to the human, as in the UI. Which channel performed an action (UI, MCP or CLI) is recorded only in the structured per-tool-call log, not in the schema.
- Banning a user must cut off their agents. The token check loads the user on every call and rejects banned users, instead of trusting role claims carried in the JWT.
- Some operations stay outside the agent surface on purpose: cutover and rollback, refunds, cancelling prepared encargos, and kitchen or handover steps.
