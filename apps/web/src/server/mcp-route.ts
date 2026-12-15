import { createMcpEndpoint } from "@alina/api/mcp/endpoint";

import { hubPublisher } from "./realtime-route";

/** The MCP endpoint; agents' writes update open screens like any other */
export const handleMcpRequest = createMcpEndpoint({ publisher: hubPublisher });
