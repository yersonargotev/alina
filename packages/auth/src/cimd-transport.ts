/**
 * The transport the CIMD plugin fetches client metadata documents (and their
 * `jwks_uri`) with. A Worker cannot resolve a host name itself, so it cannot
 * pin the address it connects to or reject private addresses after DNS, as
 * the plugin's Node transport does. This one refuses what it can see before
 * connecting (plain http, IP literals, local-only names), never follows a
 * redirect, and bounds the wait and the size of what it reads (CIMD draft:
 * documents should stay under 5 KB). Cloudflare's own egress does not reach
 * this account's private network, which covers the rest.
 */

const TIMEOUT_MS = 5000;
const MAX_BYTES = 5 * 1024;
const JSON_CONTENT_TYPE = /^application\/(?:[-\w.]+\+)?json\s*(?:;|$)/i;
const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const LOCAL_ONLY_SUFFIXES = [".localhost", ".local", ".internal"];

const refuse = (reason: string) =>
  new TypeError(`Client metadata fetch refused: ${reason}`);

const assertPublicHttpsUrl = (url: URL) => {
  if (url.protocol !== "https:") {
    throw refuse("only https URLs are fetched");
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (IPV4_LITERAL.test(host) || host.startsWith("[")) {
    throw refuse("IP address hosts are not fetched");
  }
  if (
    host === "localhost" ||
    LOCAL_ONLY_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw refuse("local host names are not fetched");
  }
};

/** The body, refusing it as soon as it grows past `MAX_BYTES` */
const readCapped = async (response: Response) => {
  if (!response.body) {
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const read = await reader.read();
    if (read.done) {
      const body = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return body;
    }
    const chunk: unknown = read.value;
    if (!(chunk instanceof Uint8Array)) {
      throw refuse("the body is not bytes");
    }
    size += chunk.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw refuse("the document is larger than 5 KB");
    }
    chunks.push(chunk);
  }
};

/** Fetches a CIMD-owned resource; see the module comment for what it refuses */
export const fetchClientMetadataResource = async (
  input: string | URL | Request,
  init?: RequestInit
): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : input);
  assertPublicHttpsUrl(url);
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const response = await fetch(url, {
    ...init,
    method: "GET",
    redirect: "manual",
    signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
  if (
    response.type === "opaqueredirect" ||
    (response.status >= 300 && response.status < 400 && response.status !== 304)
  ) {
    await response.body?.cancel();
    throw refuse("redirects are not followed");
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    return new Response(null, {
      status: response.status,
      headers: response.headers,
    });
  }
  if (!JSON_CONTENT_TYPE.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel();
    throw refuse("the document is not JSON");
  }
  return new Response(await readCapped(response), {
    status: response.status,
    headers: response.headers,
  });
};
