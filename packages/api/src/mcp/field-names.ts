// Agents read and write snake_case fields (like the tool names and
// operation_id); the API's procedures use camelCase. Tools are written
// against the API and translated at the catalog boundary.

type CamelCase<Name extends string> = Name extends `${infer Head}_${infer Tail}`
  ? `${Head}${Capitalize<CamelCase<Tail>>}`
  : Name;

/** `Value` with every object key, at any depth, in camelCase */
export type CamelCased<Value> = Value extends readonly (infer Item)[]
  ? CamelCased<Item>[]
  : Value extends Date
    ? Value
    : Value extends object
      ? {
          [
            Key in keyof Value as Key extends string ? CamelCase<Key> : Key
          ]: CamelCased<Value[Key]>;
        }
      : Value;

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const renameKeys = (
  value: unknown,
  rename: (key: string) => string
): unknown => {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => renameKeys(item, rename));
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        rename(key),
        renameKeys(item, rename),
      ])
    );
  }
  return value;
};

/** Tool input as the API names it: `{ option_ids }` -> `{ optionIds }` */
export const camelCaseKeys = <Value>(value: Value) =>
  renameKeys(value, (key) =>
    key.replaceAll(/_(?<letter>[a-z\d])/g, (_match, letter: string) =>
      letter.toUpperCase()
    )
  ) as CamelCased<Value>;

/** API values as agents name them: `{ lineTotal }` -> `{ line_total }` */
export const snakeCaseKeys = (value: unknown) =>
  renameKeys(value, (key) =>
    key.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
  );
