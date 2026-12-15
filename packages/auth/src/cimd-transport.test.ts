import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";

import { fetchClientMetadataResource } from "./cimd-transport";

const DOCUMENT_URL = "https://agent.example.com/oauth/client.json";
const document = {
  client_id: DOCUMENT_URL,
  client_name: "Agente",
  redirect_uris: ["http://127.0.0.1:33418/callback"],
};

const jsonResponse = (body: string, init: ResponseInit = {}) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });

const stubFetch = (
  respond: (request: Request) => Response | Promise<Response>
) =>
  spyOn(globalThis, "fetch").mockImplementation(
    mock(
      async (input: string | URL | Request, init?: RequestInit) =>
        await respond(
          new Request(
            input instanceof Request ? input.url : String(input),
            init
          )
        )
    ) as unknown as typeof fetch
  );

afterEach(() => {
  mock.restore();
});

describe("fetchClientMetadataResource", () => {
  test("returns a JSON document from a public https host without following redirects", async () => {
    const fetchSpy = stubFetch(() => jsonResponse(JSON.stringify(document)));
    const response = await fetchClientMetadataResource(DOCUMENT_URL, {
      headers: { accept: "application/json" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(document);
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    expect(init?.redirect).toBe("manual");
  });

  test.each([
    "http://agent.example.com/client.json",
    "https://127.0.0.1/client.json",
    "https://[::1]/client.json",
    "https://203.0.113.7/client.json",
    "https://localhost/client.json",
    "https://api.localhost/client.json",
    "https://printer.local/client.json",
    "https://metadata.google.internal/client.json",
  ])("refuses %s without fetching it", async (url) => {
    const fetchSpy = stubFetch(() => jsonResponse("{}"));
    await expect(fetchClientMetadataResource(url)).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("refuses a redirect", async () => {
    stubFetch(
      () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://10.0.0.1/client.json" },
        })
    );
    await expect(fetchClientMetadataResource(DOCUMENT_URL)).rejects.toThrow(
      /redirect/i
    );
  });

  test("refuses a document that is not JSON", async () => {
    stubFetch(() =>
      jsonResponse("<html></html>", {
        headers: { "content-type": "text/html" },
      })
    );
    await expect(fetchClientMetadataResource(DOCUMENT_URL)).rejects.toThrow(
      /JSON/
    );
  });

  test("refuses a document over 5 KB", async () => {
    stubFetch(() =>
      jsonResponse(JSON.stringify({ ...document, padding: "x".repeat(6000) }))
    );
    await expect(fetchClientMetadataResource(DOCUMENT_URL)).rejects.toThrow(
      /5 KB/
    );
  });

  test(
    "gives up on a host that does not answer within 5 seconds",
    async () => {
      stubFetch((request) => {
        const { promise, reject } = Promise.withResolvers<Response>();
        request.signal.addEventListener("abort", () =>
          reject(new Error("aborted"))
        );
        return promise;
      });
      const startedAt = Date.now();
      await expect(fetchClientMetadataResource(DOCUMENT_URL)).rejects.toThrow();
      expect(Date.now() - startedAt).toBeLessThan(7000);
    },
    { timeout: 10_000 }
  );
});
