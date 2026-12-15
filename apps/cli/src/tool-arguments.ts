import { CliError } from "./session";

/** A property of a tool's input JSON Schema, as far as flags need it */
interface PropertySchema {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
}

/** A tool from `tools/list`, as far as the CLI needs it */
export interface ListedTool {
  name: string;
  description?: string;
  inputSchema: {
    properties?: Record<string, unknown>;
    required?: string[];
  };
}

const OPERATION_ID = "operation_id";

const propertySchema = (value: unknown): PropertySchema =>
  typeof value === "object" && value !== null ? value : {};

const typeOf = (schema: PropertySchema) => {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  return types.find((type) => type !== "null") ?? "json";
};

/** --sort-order, --sort_order and --sortOrder all name sort_order */
const normalized = (name: string) => name.replaceAll(/[-_]/g, "").toLowerCase();

const coerce = (
  flag: string,
  raw: string | true,
  schema: PropertySchema
): unknown => {
  const type = typeOf(schema);
  if (type === "boolean") {
    if (raw === true || raw === "true") {
      return true;
    }
    if (raw === "false") {
      return false;
    }
    throw new CliError(`--${flag} espera true o false.`);
  }
  if (raw === true) {
    throw new CliError(`Falta el valor de --${flag}.`);
  }
  if (type === "string") {
    return raw;
  }
  if (type === "number" || type === "integer") {
    const value = Number(raw);
    if (raw.trim() === "" || Number.isNaN(value)) {
      throw new CliError(`--${flag} espera un número.`);
    }
    return value;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new CliError(`--${flag} espera JSON.`);
  }
};

const parseInput = async (
  raw: string | true,
  readStdin: () => Promise<string>
) => {
  if (raw === true) {
    throw new CliError("Falta el valor de --input: JSON, o - para leer stdin.");
  }
  const text = raw === "-" ? await readStdin() : raw;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CliError("--input no es JSON válido.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new CliError("--input debe ser un objeto JSON.");
  }
  return parsed as Record<string, unknown>;
};

/**
 * The arguments of a tool call: `--input` JSON (or stdin) as the base, with
 * one flag per input property on top (`--category-id` or `--category_id`).
 * A required operation_id that was not given is generated.
 */
export const toolArguments = async (
  tool: ListedTool,
  options: Map<string, string | true>,
  { readStdin }: { readStdin: () => Promise<string> }
) => {
  const properties = tool.inputSchema.properties ?? {};
  const byFlag = new Map(
    Object.keys(properties).map((property) => [normalized(property), property])
  );
  const input = options.get("input");
  const args = input === undefined ? {} : await parseInput(input, readStdin);
  for (const [flag, raw] of options) {
    if (flag === "input") {
      continue;
    }
    const property = byFlag.get(normalized(flag));
    if (property === undefined) {
      throw new CliError(
        `${tool.name} no tiene la opción --${flag}. Ejecuta: alina ${tool.name} --help`
      );
    }
    args[property] = coerce(flag, raw, propertySchema(properties[property]));
  }
  const needsOperationId =
    tool.inputSchema.required?.includes(OPERATION_ID) === true &&
    args[OPERATION_ID] === undefined;
  const generatedOperationId = needsOperationId
    ? crypto.randomUUID()
    : undefined;
  if (generatedOperationId) {
    args[OPERATION_ID] = generatedOperationId;
  }
  return { args, generatedOperationId };
};

/** `alina <tool> --help`: the description and one line per flag */
export const toolHelp = (tool: ListedTool) => {
  const required = new Set(tool.inputSchema.required);
  const flags = Object.entries(tool.inputSchema.properties ?? {}).map(
    ([property, value]) => {
      const schema = propertySchema(value);
      const choices = schema.enum ? ` (${schema.enum.join(" | ")})` : "";
      const mark = required.has(property) ? " [obligatoria]" : "";
      const about = schema.description ? `\n      ${schema.description}` : "";
      return `  --${property} <${typeOf(schema)}>${choices}${mark}${about}`;
    }
  );
  return [
    `Uso: alina ${tool.name} [--opción valor ...] [--input <json|->] [--json]`,
    "",
    tool.description ?? "",
    ...(flags.length > 0 ? ["", "Opciones:", ...flags] : []),
    "",
  ].join("\n");
};
