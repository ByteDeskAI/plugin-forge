// Validate the JSON Schema subset used by Forge's MCP tools before dispatch.
// Neither input nor defaults are rewritten here.
interface Fields {
  readonly [key: string]: unknown;
}

function isObject(value: unknown): value is Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function invalidSchema(path: string): never {
  throw new TypeError(`Invalid tool schema for ${path}`);
}

function validateObject(schema: Fields, input: unknown, path: string): void {
  if (!isObject(input)) throw new TypeError(`${path} must be an object`);
  const { properties, required = [], additionalProperties = true } = schema;
  if (!isObject(properties) || !isArray(required) || typeof additionalProperties !== 'boolean') invalidSchema(path);
  for (const name of required) {
    if (typeof name !== 'string' || !Object.hasOwn(properties, name)) invalidSchema(path);
    if (!Object.hasOwn(input, name)) throw new TypeError(`${path}.${name} is required`);
  }
  for (const [name, value] of Object.entries(input)) {
    const field = `${path}.${name}`;
    if (!Object.hasOwn(properties, name)) {
      if (!additionalProperties) throw new TypeError(`${field} is not an allowed argument`);
      continue;
    }
    // Empty paths can silently redirect a write to the caller's working directory.
    const nonBlank = required.includes(name) || name === 'repo_dir' || name === 'docs_root';
    validateValue(properties[name], value, field, nonBlank);
  }
}

function validateValue(schema: unknown, input: unknown, path: string, nonBlank: boolean): void {
  if (!isObject(schema)) invalidSchema(path);
  const { type, items, enum: choices } = schema;
  switch (type) {
    case 'object':
      validateObject(schema, input, path);
      break;
    case 'array':
      if (!isObject(items)) invalidSchema(path);
      if (!isArray(input)) throw new TypeError(`${path} must be an array`);
      for (const [index, item] of input.entries()) validateValue(items, item, `${path}[${index}]`, true);
      break;
    case 'string':
      if (typeof input !== 'string') throw new TypeError(`${path} must be a string`);
      if (nonBlank && !input.trim()) throw new TypeError(`${path} must be a non-empty string`);
      break;
    case 'boolean':
      if (typeof input !== 'boolean') throw new TypeError(`${path} must be a boolean`);
      break;
    default:
      invalidSchema(path);
  }
  if (choices !== undefined) {
    if (!isArray(choices) || !choices.length) invalidSchema(path);
    if (!choices.includes(input)) throw new TypeError(`${path} must be one of ${choices.join(', ')}`);
  }
}

/** Accept untrusted JSON from the MCP boundary and report the first invalid field. */
export function validateToolArguments(schema: unknown, args: unknown): void {
  if (!isObject(schema) || schema['type'] !== 'object') invalidSchema('arguments');
  validateObject(schema, args, 'arguments');
}
