import { inspectPlugin, type InspectionRequest, type InspectionResult } from './inspect.mts';

interface ToolField {
  readonly type: 'string' | 'boolean';
  readonly description: string;
}

interface ToolSchema {
  readonly type: 'object';
  readonly additionalProperties: false;
  readonly properties: Readonly<{ repo_dir: ToolField }>;
}

interface Command<TRequest, TResult> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ToolSchema;
  readonly execute: (request: TRequest) => TResult;
}

export interface InvalidRequest {
  readonly ok: false;
  readonly error: string;
}

export type CommandResult = InspectionResult | InvalidRequest;

const repoField: ToolField = { type: 'string', description: 'Plugin directory. Defaults to the working directory.' };
const repoSchema: ToolSchema = { type: 'object', additionalProperties: false, properties: { repo_dir: repoField } };

const commands: readonly Command<InspectionRequest, InspectionResult>[] = [
  {
    name: 'forge_inspect',
    description: 'Inspect local plugin capabilities, file ownership and findings without modifying the repository.',
    inputSchema: repoSchema,
    execute: inspectPlugin,
  },
];

export const lifecycleTools = commands.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));

export function runLifecycleCommand(name: string, args: unknown): CommandResult {
  const command = commands.find(item => item.name === name);
  if (!command) return { ok: false, error: 'Unknown lifecycle command' };
  if (!args || typeof args !== 'object' || Array.isArray(args) ||
      Object.keys(args).some(key => !Object.hasOwn(command.inputSchema.properties, key))) {
    return { ok: false, error: 'Expected repository options only' };
  }
  const repoDir = 'repo_dir' in args ? args.repo_dir : process.cwd();
  if (typeof repoDir !== 'string' || !repoDir.trim()) return { ok: false, error: 'Expected a repository directory' };
  try {
    return command.execute({ repoDir });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Lifecycle command failed' };
  }
}
