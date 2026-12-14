/**
 * Fires overlapping sign-ins, tRPC queries, and order writes at a running Alina
 * server and reports every response that was not 200. It writes orders, so
 * point it only at a disposable database seeded with the browser fixtures
 * (`bun packages/api/integration/run.ts --serve`).
 *
 * Usage: bun packages/api/integration/overlapping-requests.ts <baseURL> [waves]
 */
import process from "node:process";

const [baseURL = "http://localhost:3104", wavesArg = "10"] =
  process.argv.slice(2);
const waves = Number(wavesArg);
const password = "Alina.312";
const roles = ["admin", "mesera", "cocina", "caja"] as const;
const roleQueries = [
  "tables.list",
  "products.list",
  "categories.list",
  "orders.getActive",
  "encargos.list",
  "notifications.getUnreadCount",
  "privateData",
] as const;
const ordersPerWave = 3;

type Role = (typeof roles)[number];
interface Outcome {
  label: string;
  status: number | "network-error";
  body: string;
}

const outcomes: Outcome[] = [];
const cookies = new Map<Role, string>();

const send = async (label: string, path: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  headers.set("origin", baseURL);
  try {
    const response = await fetch(`${baseURL}${path}`, { ...init, headers });
    const body = await response.text();
    outcomes.push({ label, status: response.status, body });
    return { response, body };
  } catch (error) {
    outcomes.push({ label, status: "network-error", body: String(error) });
    return null;
  }
};

const signIn = async (role: Role) => {
  const result = await send(`${role} sign-in`, "/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: `${role}@alina.com`, password }),
  });
  const cookie = result?.response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  if (result?.response.ok && cookie) {
    cookies.set(role, cookie);
  }
};

const query = (role: Role, path: string) =>
  send(`${role} ${path}`, `/trpc/${path}`, {
    headers: { cookie: cookies.get(role) ?? "" },
  });

const firstId = async (role: Role, path: string): Promise<string> => {
  const result = await query(role, path);
  const parsed = JSON.parse(result?.body ?? "{}") as {
    result?: { data?: { id: string }[] };
  };
  const id = parsed.result?.data?.[0]?.id;
  if (!id) {
    throw new Error(`${path} returned no rows: ${result?.body.slice(0, 200)}`);
  }
  return id;
};

const createOrder = (tableId: string, productId: string) =>
  send("mesera orders.create", "/trpc/orders.create", {
    method: "POST",
    headers: {
      cookie: cookies.get("mesera") ?? "",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      operationId: crypto.randomUUID(),
      tableId,
      items: [{ productId, quantity: 1, modifiers: [] }],
    }),
  });

const wave = async (index: number, tableId: string, productId: string) => {
  const requests: Promise<unknown>[] = [];
  for (const role of roles) {
    for (const path of roleQueries) {
      requests.push(query(role, path));
    }
    requests.push(
      send(`${role} get-session`, "/api/auth/get-session", {
        headers: { cookie: cookies.get(role) ?? "" },
      })
    );
  }
  for (let order = 0; order < ordersPerWave; order += 1) {
    requests.push(createOrder(tableId, productId));
  }
  requests.push(signIn(roles[index % roles.length] ?? "admin"));
  await Promise.all(requests);
};

await Promise.all(roles.map(signIn));
const tableId = await firstId("mesera", "tables.list");
const productId = await firstId("mesera", "products.list");
for (let index = 0; index < waves; index += 1) {
  await wave(index, tableId, productId);
}

const failures = outcomes.filter((outcome) => outcome.status !== 200);
process.stdout.write(
  `${JSON.stringify(
    {
      requests: outcomes.length,
      signIns: outcomes.filter((outcome) => outcome.label.endsWith("sign-in"))
        .length,
      ordersCreated: outcomes.filter(
        (outcome) =>
          outcome.label === "mesera orders.create" && outcome.status === 200
      ).length,
      failures: failures.length,
      firstFailures: failures
        .slice(0, 5)
        .map((failure) => ({ ...failure, body: failure.body.slice(0, 200) })),
    },
    null,
    2
  )}\n`
);
process.exitCode = failures.length === 0 ? 0 : 1;
