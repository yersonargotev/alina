// The part of workerd's runtime the realtime hub uses. The Worker app
// type-checks the hub against the full types from `wrangler types`.
declare module "cloudflare:workers" {
  export abstract class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState;
    constructor(ctx: DurableObjectState, env: Env);
  }
}

interface DurableObjectState {
  acceptWebSocket: (socket: WebSocket, tags?: string[]) => void;
  getWebSockets: (tag?: string) => WebSocket[];
  setWebSocketAutoResponse: (pair?: AutoResponsePair) => void;
}

interface AutoResponsePair {
  readonly request: string;
  readonly response: string;
}

declare const WebSocketRequestResponsePair: new (
  request: string,
  response: string
) => AutoResponsePair;

declare const WebSocketPair: new () => { 0: WebSocket; 1: WebSocket };

interface ResponseInit {
  webSocket?: WebSocket | null;
}
