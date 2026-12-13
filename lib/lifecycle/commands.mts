import { execFileSync } from 'node:child_process';
import { releasePlan, type ReleasePlanReport } from './release-plan.mts';
import { verifyRelease, type VerifyReport } from './verify-release.mts';
import { checkPluginSite, type SiteReport } from './site.mts';
import { checkPlugin, type CheckReport, type FailOn } from './check.mts';
import { validateToolArguments } from './arguments.mts';
import { inspectPlugin, type InspectionRequest, type InspectionResult } from './inspect.mts';
import { diffPlugin, statusPlugin, type DriftReport, type StatusReport } from './drift.mts';
import { rollbackPlugin, type RollbackReport } from './recovery.mts';
import { applyChanges, planChanges, PlanError, type ApplyResult, type ChangePlan } from './plan.mts';

interface ToolField {
  readonly type: 'string' | 'boolean';
  readonly description: string;
  readonly enum?: readonly string[];
}

interface ToolSchema {
  readonly type: 'object';
  readonly additionalProperties: false;
  readonly required?: readonly string[];
  readonly properties: Readonly<{ repo_dir: ToolField } & Partial<Record<
    'apply' | 'plan_digest' | 'dry_run' | 'finding' | 'fail_on' | 'base' | 'revision' | 'version' | 'note' | 'targets', ToolField
  >>>;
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
  readonly finding?: string;
  readonly failOn?: FailOn;
  readonly version?: string;
  readonly note?: string;
  readonly base?: string;
  readonly revision?: string;
  readonly targets?: readonly string[];
}

export interface InvalidRequest {
  readonly ok: false;
  readonly code: string;
  readonly error: string;
}

export type CommandResult = InspectionResult | DriftReport | StatusReport | ChangePlan | ApplyResult | RollbackReport | CheckReport | SiteReport | ReleasePlanReport | VerifyReport | InvalidRequest;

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

function guarded(request: LifecycleRequest, intent: 'adopt' | 'upgrade' | 'repair' | 'prepare-release'): ChangePlan | ApplyResult {
  const input = { repoDir: request.repoDir, intent,
    ...(request.version === undefined ? {} : { version: request.version }),
    ...(request.note === undefined ? {} : { note: request.note }),
    ...(request.finding !== undefined ? { findingCodes: [request.finding] } : {}) };
  if (!request.apply) {
    if (request.digest !== undefined) throw new Error('A digest is only accepted with apply.');
    return planChanges(input);
  }
  if (request.dryRun || !request.digest) throw new Error('Apply requires the preview digest and cannot use dry-run.');
  return applyChanges({ ...input, approval: 'apply', planDigest: request.digest });
}

const releaseFields = {
  version: { type: 'string', description: 'Expected release version (X.Y.Z).' },
  revision: { type: 'string', description: 'Full expected source commit SHA.' },
  targets: { type: 'string', description: 'Comma-separated site, docs, marketplace, workflows. Omit for applicable targets.' },
} as const;

function publication(request: LifecycleRequest): VerifyReport {
  const { repoDir, targets } = request;
  const version = request.version ?? inspectPlugin({ repoDir }).version;
  if (!version) throw new Error('Cannot determine local version.');
  const revision = request.revision ?? execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  return verifyRelease({ repoDir, revision, version, ...(targets === undefined ? {} : { targets }) });
}

const commands: readonly Command<LifecycleRequest, CommandResult>[] = [
  {
    name: 'forge_inspect',
    description: 'Inspect local plugin capabilities, file ownership and findings without modifying the repository.',
    inputSchema: repoSchema,
    execute: inspectPlugin,
  },
  {
    name: 'forge_check',
    description: 'Check the local lifecycle policy and return findings plus a Markdown summary without executing plugin code.',
    inputSchema: { ...repoSchema, properties: { ...repoSchema.properties,
      fail_on: { type: 'string', enum: ['error', 'warn', 'never'], description: 'Default error. Use warn for a stricter gate or never for advisory checks.' } } },
    execute: checkPlugin,
  },
  {
    name: 'forge_site_check',
    description: 'Compare the shared design and package locks to the reviewed website template offline.',
    inputSchema: repoSchema,
    execute: checkPluginSite,
  },
  {
    name: 'forge_release_plan',
    description: 'Recommend a release from local commits, capability changes and readiness checks.',
    inputSchema: { ...repoSchema, properties: { ...repoSchema.properties,
      base: { type: 'string', description: 'Optional ancestor to start the comparison.' } } },
    execute: releasePlan,
  },
  {
    name: 'forge_prepare_release',
    description: 'Preview coordinated local release files or apply an approved proposal. Does not publish.',
    inputSchema: { ...mutationSchema, required: ['version'], properties: { ...mutationSchema.properties,
      version: { type: 'string', description: 'patch, minor, major or an explicit newer version.' },
      note: { type: 'string', description: 'Single-line release summary.' } } },
    execute: request => guarded(request, 'prepare-release'),
  },
  {
    name: 'forge_verify_release',
    description: 'Verify public publication evidence for the exact expected release and source revision.',
    inputSchema: { ...repoSchema, required: ['version', 'revision'], properties: { ...repoSchema.properties, ...releaseFields } },
    execute: publication,
  },
  {
    name: 'forge_release_status',
    description: 'Recheck publication for the current local version and HEAD or an explicit release.',
    inputSchema: { ...repoSchema, properties: { ...repoSchema.properties, ...releaseFields } },
    execute: publication,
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
    execute: request => guarded(request, 'adopt'),
  },
  {
    name: 'forge_plan',
    description: 'Review the upgrade proposal for an adopted repository without writing files.',
    inputSchema: repoSchema,
    execute: request => guarded(request, 'upgrade'),
  },
  {
    name: 'forge_upgrade',
    description: 'Preview all supported migrations or apply the exact reviewed upgrade.',
    inputSchema: mutationSchema,
    execute: request => guarded(request, 'upgrade'),
  },
  {
    name: 'forge_repair',
    description: 'Preview or apply supported repairs, optionally limited to one finding code.',
    inputSchema: { ...mutationSchema, properties: { ...mutationSchema.properties,
      finding: { type: 'string', description: 'Limit repairs to this migration or finding code.' } } },
    execute: request => guarded(request, 'repair'),
  },
  {
    name: 'forge_rollback',
    description: 'Preview or restore the most recent uncommitted migration in this Git worktree.',
    inputSchema: mutationSchema,
    execute: request => {
      if (request.apply && (request.dryRun || !request.digest)) throw new Error('Apply requires the rollback preview digest without dry-run.');
      if (!request.apply && request.digest !== undefined) throw new Error('A digest is only accepted with apply.');
      return rollbackPlugin(request);
    },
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
      ...('fail_on' in args && (args.fail_on === 'error' || args.fail_on === 'warn' || args.fail_on === 'never') ? { failOn: args.fail_on } : {}),
      ...('version' in args && typeof args.version === 'string' ? { version: args.version } : {}),
      ...('revision' in args && typeof args.revision === 'string' ? { revision: args.revision } : {}),
      ...('note' in args && typeof args.note === 'string' ? { note: args.note } : {}),
      ...('base' in args && typeof args.base === 'string' ? { base: args.base } : {}),
      ...('targets' in args && typeof args.targets === 'string' ? { targets: args.targets.split(',').map(item => item.trim()) } : {}),
      ...('finding' in args && typeof args.finding === 'string' ? { finding: args.finding } : {}),
      ...('plan_digest' in args && typeof args.plan_digest === 'string' ? { digest: args.plan_digest } : {}),
    });
  } catch (error) {
    return {
      ok: false, code: error instanceof PlanError ? error.code : 'INVALID_PARAMS',
      error: error instanceof Error ? error.message : 'Lifecycle command failed',
    };
  }
}
