// Only the digest and change descriptions cross the review boundary.
import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { planAdoption, readAdoptionFiles } from './adoption.mts';
import { inspectPlugin } from './inspect.mts';
import { prepareRelease } from './prepare-release.mts';
import { planMigration } from './upgrade.mts';
import { applyRecoverable } from './recovery.mts';
import { fileTransaction, type FileChange } from './transaction.mts';

const intents = ['adopt', 'upgrade', 'repair', 'prepare-release'] as const;
export type PlanIntent = (typeof intents)[number];
export interface PlanRequest {
  readonly repoDir: string;
  readonly intent: PlanIntent;
  readonly version?: string;
  readonly note?: string;
  readonly findingCodes?: readonly string[];
}

export interface ApplyRequest extends PlanRequest {
  readonly planDigest: string;
  readonly approval: 'apply';
}

export interface PlanFinding {
  readonly code: string;
  readonly severity: 'info' | 'warn' | 'error';
  readonly message: string;
  readonly file?: string;
  readonly remediation?: string;
}

export interface ChangeDescription {
  readonly path: string;
  readonly action: 'create' | 'update' | 'delete';
  readonly description: string;
}

export interface ChangePlan {
  readonly ok: boolean;
  readonly intent: PlanIntent;
  readonly planDigest: string;
  readonly changes: readonly ChangeDescription[];
  readonly conflicts: readonly string[];
  readonly findings: readonly PlanFinding[];
}

export interface ApplyResult {
  readonly ok: true;
  readonly planDigest: string;
  readonly changedFiles: readonly string[];
  readonly findings: readonly PlanFinding[];
}

export type PlanErrorCode = 'INVALID_PARAMS' | 'UNSUPPORTED_OP' | 'STALE_PLAN' | 'CONFLICT';

export class PlanError extends Error {
  readonly code: PlanErrorCode;

  constructor(code: PlanErrorCode, message: string) {
    super(message);
    this.name = 'PlanError';
    this.code = code;
  }
}

interface PreparedPlan {
  readonly repoDir: string;
  readonly preview: ChangePlan;
  readonly edits: readonly FileChange[];
}

export interface Proposal {
  readonly edits: readonly FileChange[];
  readonly conflicts?: readonly string[];
  readonly findings?: readonly PlanFinding[];
}

type PlannerRegistry<TRequest extends PlanRequest> = Readonly<Partial<Record<PlanIntent, (input: TRequest) => Proposal>>>;

const planners: PlannerRegistry<PlanRequest> = {
  'prepare-release': prepareRelease,
  upgrade: planMigration,
  repair: planMigration,
  adopt: ({ repoDir }) => ({ edits: planAdoption(repoDir) }),
};

function invalid(message: string): never {
  throw new PlanError('INVALID_PARAMS', message);
}

function nonBlank(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function normalize(input: PlanRequest, applying: boolean): PlanRequest {
  if (!input || typeof input !== 'object' || !nonBlank(input.repoDir) || !intents.includes(input.intent)) {
    invalid('Expected a repository directory and a lifecycle intent.');
  }
  const fields = ['repoDir', 'intent', 'version', 'note', 'findingCodes'];
  if (applying) fields.push('planDigest', 'approval');
  if (Object.keys(input).some(key => !fields.includes(key))) invalid('Unexpected lifecycle plan field.');
  const { intent, version, note, findingCodes } = input;
  if (note !== undefined && (intent !== 'prepare-release' || !nonBlank(note) || /[\r\n]/.test(note))) {
    invalid('Only release preparation accepts a single-line release note.');
  }
  if (intent === 'prepare-release' ? !nonBlank(version) : version !== undefined) {
    invalid('Only prepare-release accepts and requires a version.');
  }
  if (findingCodes !== undefined && (intent !== 'repair' || !Array.isArray(findingCodes) || !findingCodes.every(nonBlank))) {
    invalid('Only repair accepts a list of finding codes.');
  }
  const directory = resolve(input.repoDir);
  let repoDir: string;
  try {
    if (!lstatSync(directory).isDirectory()) invalid('Expected a physical repository directory.');
    repoDir = realpathSync(directory);
  } catch {
    invalid('Expected an accessible physical repository directory.');
  }
  return {
    repoDir,
    intent,
    ...(note === undefined ? {} : { note: note.trim() }),
    ...(version === undefined ? {} : { version: version.trim() }),
    ...(findingCodes === undefined ? {} : { findingCodes: [...new Set(findingCodes.map(code => code.trim()))].sort() }),
  };
}

function describe(edit: FileChange): ChangeDescription {
  const action = edit.before === null ? 'create' : edit.after === null ? 'delete' : 'update';
  const verb = { create: 'Create', update: 'Update', delete: 'Delete' }[action];
  return { path: edit.file, action, description: `${verb} ${edit.file}` };
}

function prepare(input: PlanRequest, applying: boolean): PreparedPlan {
  const request = normalize(input, applying);
  const { intent, repoDir } = request;
  const planner = planners[intent];
  if (!planner) throw new PlanError('UNSUPPORTED_OP', `No planner is available for ${intent}.`);
  const inspection = inspectPlugin({ repoDir });
  const findings: PlanFinding[] = inspection.findings.map(({ id, severity, message, path, remediation }) => ({
    code: id, severity: severity === 'warning' ? 'warn' : severity, message, file: path, remediation,
  }));
  let metadata: readonly FileChange[] = [];
  let proposal: Proposal;
  try {
    metadata = readAdoptionFiles(repoDir);
    proposal = planner(request);
  } catch (error) {
    if (error instanceof PlanError) throw error;
    proposal = { edits: [], conflicts: ['Review plugin identity, inspection findings and .forge metadata before applying changes.'] };
  }
  findings.push(...(proposal.findings ?? []));
  const conflicts = [...(proposal.conflicts ?? [])];
  const edits = proposal.edits.filter(edit => edit.before !== edit.after);
  // A repair can proceed only when it covers every reported version mismatch.
  if (intent === 'upgrade' || intent === 'repair') {
    for (const [index, finding] of findings.entries()) {
      if (finding.code === 'version.mismatch' && findings.some(entry => entry.code === '008-version-parity') && edits.some(edit => edit.file === finding.file)) {
        findings[index] = { ...finding, severity: 'info', message: 'Version parity repair included in this plan.' };
      }
    }
  }
  const changes = edits.map(describe);
  // The normalized request deliberately excludes approval and the client-supplied digest.
  const planDigest = createHash('sha256').update(JSON.stringify({
    schema: 1, request, files: inspection.files, metadata, edits, changes, conflicts, findings,
  })).digest('hex');
  const ok = conflicts.length === 0 && !findings.some(finding => finding.severity === 'error');
  return { repoDir, edits, preview: { ok, intent, planDigest, changes, conflicts, findings } };
}

export function planChanges(input: PlanRequest): ChangePlan {
  return prepare(input, false).preview;
}

export function applyChanges(input: ApplyRequest): ApplyResult {
  if (input?.approval !== 'apply' || typeof input.planDigest !== 'string' || !/^[a-f0-9]{64}$/.test(input.planDigest)) {
    invalid('Expected approval "apply" and a lowercase SHA-256 plan digest.');
  }
  const { repoDir, edits, preview } = prepare(input, true);
  if (input.planDigest !== preview.planDigest) throw new PlanError('STALE_PLAN', 'The plan changed. Preview the current changes again.');
  if (!preview.ok) throw new PlanError('CONFLICT', 'Resolve conflicts and inspection errors before applying this plan.');
  try {
    if (edits.length && (input.intent === 'upgrade' || input.intent === 'repair')) {
      applyRecoverable(repoDir, edits, preview.planDigest);
    } else {
      fileTransaction.apply(repoDir, edits);
    }
  } catch (error) {
    if (error instanceof AggregateError) throw new PlanError('CONFLICT', 'Rollback was incomplete. Inspect the working tree before retrying.');
    if (error instanceof Error && error.message.startsWith('Stale file')) {
      throw new PlanError('STALE_PLAN', 'Files changed during application. Preview the current changes again.');
    }
    throw new PlanError('CONFLICT', 'The file transaction failed. Check paths and permissions. Git migrations require committed metadata and clean target files.');
  }
  return { ok: true, planDigest: preview.planDigest, changedFiles: edits.map(edit => edit.file), findings: preview.findings };
}
