import { validateToolArguments } from './arguments.mts';
import { inspectPlugin, type InspectionRequest, type InspectionResult } from './inspect.mts';
import { diffPlugin, statusPlugin, type DriftReport, type StatusReport } from './drift.mts';
import { applyChanges, planChanges, PlanError, type ApplyResult, type ChangePlan } from './plan.mts';

interface ToolField {
  readonly type: 'string' | 'boolean';
  readonly description: string;
}

interface ToolSchema {
  readonly type: 'object';
  readonly additionalProperties: false;
  readonly properties: Readonly<{ repo_dir: ToolField; apply?: ToolField; plan_digest?: ToolField; dry_run?: ToolField }>;
}

interface Command<TRequest, TResult> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ToolSchema;
  readonly execute: (request: TRequest) => TResult;
}

interface LifecycleRequest extends InspectionRequest {
  readonly apply: boolean;
  readonly dryRun: boolean;
  readonly digest?: string;
}

export interface InvalidRequest {
  readonly ok: false;
  readonly code: string;
  readonly error: string;
}

export type CommandResult = InspectionResult | DriftReport | StatusReport | ChangePlan | ApplyResult | InvalidRequest;

const repoField: ToolField = { type: 'string', description: 'Plugin directory. Defaults to the working directory.' };
const repoSchema: ToolSchema = { type: 'object', additionalProperties: false, properties: { repo_dir: repoField } };
const mutationSchema: ToolSchema = {
  ...repoSchema,
  properties: {
    repo_dir: repoField,
    apply: { type: 'boolean', description: 'Write only the reviewed plan. Requires plan_digest.' },
    plan_digest: { type: 'string', description: 'Exact SHA-256 digest returned by the preview.' },
    dry_run: { type: 'boolean', description: 'Preview without writing. This is the default.' },
  },
};

function adopt(request: LifecycleRequest): ChangePlan | ApplyResult {
  const input = { repoDir: request.repoDir, intent: 'adopt' } as const;
  if (!request.apply) {
    if (request.digest !== undefined) throw new Error('A digest is only accepted with apply.');
    return planChanges(input);
  }
  if (request.dryRun || !request.digest) throw new Error('Apply requires the preview digest and cannot use dry-run.');
  return applyChanges({ ...input, approval: 'apply', planDigest: request.digest });
}

const commands: readonly Command<LifecycleRequest, CommandResult>[] = [
  {
    name: 'forge_inspect',
    description: 'Inspect local plugin capabilities, file ownership and findings without modifying the repository.',
    inputSchema: repoSchema,
    execute: inspectPlugin,
  },
  {
    name: 'forge_status',
    description: 'Show adoption status, capabilities and a summary of local drift.',
    inputSchema: repoSchema,
    execute: statusPlugin,
  },
  {
    name: 'forge_diff',
    description: 'Compare selected local files to the adopted baseline without network access.',
    inputSchema: repoSchema,
    execute: diffPlugin,
  },
  {
    name: 'forge_adopt',
    description: 'Preview initial .forge metadata. Apply only with a reviewed digest.',
    inputSchema: mutationSchema,
    execute: adopt,
  },
];

export const lifecycleTools = commands.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));

export function runLifecycleCommand(name: string, args: unknown): CommandResult {
  const command = commands.find(item => item.name === name);
  if (!command) return { ok: false, code: 'UNSUPPORTED_OP', error: 'Unknown lifecycle command' };
  try {
    validateToolArguments(command.inputSchema, args);
    if (!args || typeof args !== 'object') throw new Error('Expected options');
    const repoDir = 'repo_dir' in args ? args.repo_dir : process.cwd();
    if (typeof repoDir !== 'string' || !repoDir.trim()) throw new Error('Expected a repository directory');
    return command.execute({
      repoDir,
      apply: 'apply' in args && args.apply === true,
      dryRun: 'dry_run' in args && args.dry_run === true,
      ...('plan_digest' in args && typeof args.plan_digest === 'string' ? { digest: args.plan_digest } : {}),
    });
  } catch (error) {
    return {
      ok: false, code: error instanceof PlanError ? error.code : 'INVALID_PARAMS',
      error: error instanceof Error ? error.message : 'Lifecycle command failed',
    };
  }
}
