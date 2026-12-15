import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";

import { CliError, createSession } from "./session";
import type { Fetch, Keychain, Session } from "./session";
import { toolArguments, toolHelp } from "./tool-arguments";

/** Production; `--server` or ALINA_URL point the CLI elsewhere */
export const DEFAULT_SERVER = "https://alina.yersonargotev.workers.dev";

/** Everything the CLI touches outside itself */
export interface CliIo {
  env: Record<string, string | undefined>;
  fetch: Fetch;
  keychain: Keychain;
  readStdin: () => Promise<string>;
  write: (text: string) => void;
  writeError: (text: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

const USAGE = `Uso: alina <comando> [opciones]

Comandos:
  login               Inicia sesión con un código que apruebas en el navegador
  logout              Cierra la sesión y revoca sus tokens
  whoami              Muestra tu usuario y tu rol
  tools               Lista las herramientas disponibles
  <herramienta>       Ejecuta una herramienta: alina <herramienta> --help

Opciones:
  --server <url>      Servidor de Alina (o ALINA_URL; por defecto ${DEFAULT_SERVER})
  --input <json|->    Argumentos de la herramienta como JSON, o - para leerlos de stdin
  --json              Imprime el contenido estructurado como JSON
`;

/** argv split into the command, its --options and anything else */
const parseArgv = (argv: string[]) => {
  const positionals: string[] = [];
  const options = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? "";
    if (token === "-h") {
      options.set("help", true);
    } else if (token.startsWith("--")) {
      const equals = token.indexOf("=");
      const name = equals === -1 ? token.slice(2) : token.slice(2, equals);
      const inline = equals === -1 ? undefined : token.slice(equals + 1);
      const next = argv[index + 1];
      if (inline !== undefined) {
        options.set(name, inline);
      } else if (next !== undefined && !next.startsWith("--")) {
        options.set(name, next);
        index += 1;
      } else {
        options.set(name, true);
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, options };
};

const takeOption = (options: Map<string, string | true>, name: string) => {
  const value = options.get(name);
  options.delete(name);
  return value;
};

const serverOf = (option: string | true | undefined, io: CliIo) => {
  const value =
    (typeof option === "string" ? option : undefined) ??
    io.env.ALINA_URL ??
    DEFAULT_SERVER;
  try {
    return new URL(value).origin;
  } catch {
    throw new CliError(`Servidor inválido: ${value}`);
  }
};

const connect = async (server: string, session: Session, io: CliIo) => {
  const client = new Client({ name: "alina-cli", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", server), {
      fetch: io.fetch,
      authProvider: {
        token: async () => await session.accessToken(),
        onUnauthorized: async () => {
          await session.refresh();
        },
      },
    })
  );
  return client;
};

const textOf = (content: unknown) =>
  Array.isArray(content)
    ? content
        .map((block: { type?: string; text?: string }) =>
          block.type === "text" ? (block.text ?? "") : ""
        )
        .filter(Boolean)
        .join("\n")
    : "";

/**
 * Runs one `alina` invocation and returns its exit code. Tool commands are
 * whatever the server's `tools/list` returns, so the CLI never needs a change
 * when a tool is added.
 */
export const runCli = async (argv: string[], io: CliIo): Promise<number> => {
  const { positionals, options } = parseArgv(argv);
  try {
    const server = serverOf(takeOption(options, "server"), io);
    const session = createSession(server, io);
    const [command] = positionals;
    const help = takeOption(options, "help") === true;
    if (command === undefined || (help && command === "help")) {
      io.write(USAGE);
      return command === undefined && !help ? 1 : 0;
    }
    switch (command) {
      case "help": {
        io.write(USAGE);
        return 0;
      }
      case "login": {
        await session.login(io.write);
        const person = await session.userInfo();
        io.write(
          `Sesión iniciada como ${person.name ?? person.sub} (${person.role ?? "sin rol"}).\n`
        );
        return 0;
      }
      case "logout": {
        io.write(
          (await session.logout())
            ? "Sesión cerrada.\n"
            : `No había una sesión abierta en ${server}.\n`
        );
        return 0;
      }
      case "whoami": {
        const person = await session.userInfo();
        io.write(
          `${[
            `${person.name ?? person.sub} <${person.email ?? "sin email"}>`,
            `Rol: ${person.role ?? "sin rol"}`,
            `Servidor: ${server}`,
          ].join("\n")}\n`
        );
        return 0;
      }
      default: {
        return await runTool(command, { server, session, options, help, io });
      }
    }
  } catch (error) {
    // Expected failures are CliErrors; anything else (an unreachable server,
    // a protocol error) is reported the same way rather than as a stack.
    io.writeError(
      `${error instanceof Error ? error.message : String(error)}\n`
    );
    return 1;
  }
};

const runTool = async (
  command: string,
  {
    server,
    session,
    options,
    help,
    io,
  }: {
    server: string;
    session: Session;
    options: Map<string, string | true>;
    help: boolean;
    io: CliIo;
  }
) => {
  const json = takeOption(options, "json") === true;
  const client = await connect(server, session, io);
  try {
    const { tools } = await client.listTools();
    if (command === "tools") {
      const width = Math.max(...tools.map((tool) => tool.name.length));
      io.write(
        `${tools
          .map(
            (tool) => `${tool.name.padEnd(width)}  ${tool.description ?? ""}`
          )
          .join("\n")}\n`
      );
      return 0;
    }
    const tool = tools.find((candidate) => candidate.name === command);
    if (!tool) {
      throw new CliError(
        `Comando desconocido: ${command}. Ejecuta alina tools para ver las herramientas.`
      );
    }
    if (help) {
      io.write(toolHelp(tool));
      return 0;
    }
    const { args, generatedOperationId } = await toolArguments(
      tool,
      options,
      io
    );
    if (generatedOperationId) {
      io.writeError(`operation_id: ${generatedOperationId}\n`);
    }
    const result = await client.callTool({ name: tool.name, arguments: args });
    if (result.isError) {
      throw new CliError(textOf(result.content));
    }
    io.write(
      json
        ? `${JSON.stringify(result.structuredContent ?? null, null, 2)}\n`
        : `${textOf(result.content)}\n`
    );
    return 0;
  } finally {
    await client.close();
  }
};
