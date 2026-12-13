// Harness SPI 0.2 adapter. Only the explicit apply operation can change repository files.
import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  PLUGIN_LIFECYCLE_ID as provider, PLUGIN_LIFECYCLE_V2_CONTRACT as contract,
  PLUGIN_LIFECYCLE_V2_FEATURES as operations, PLUGIN_LIFECYCLE_V2_VERSION as version, SPI_VERSION as spi,
} from '../spi-port.mjs';
import { diffPlugin, statusPlugin, type DriftReport } from './drift.mts';
import {
  applyChanges, planChanges, PlanError, type ApplyResult, type ChangePlan, type PlanErrorCode,
  type PlanIntent, type PlanRequest,
} from './plan.mts';
import { verifyRelease, type VerifyReport } from './verify-release.mts';
import { isValidSemver } from './version.mts';

type Operation = typeof operations[number];

interface Inspection {
  readonly name: string;
  readonly version: string;
  readonly adopted: boolean;
  readonly operations: readonly Operation[];
}

interface Ping {
  readonly pong: true;
}

type Preview = Pick<ChangePlan, 'intent' | 'planDigest' | 'changes' | 'conflicts' | 'findings'>;
type Result = Inspection | Ping | Preview | Pick<DriftReport, 'state' | 'findings'>
  | Pick<ApplyResult, 'planDigest' | 'changedFiles' | 'findings'> | Pick<VerifyReport, 'version' | 'revision' | 'results'>;

interface ResponseBase {
  readonly id: string;
  readonly provider: typeof provider;
  readonly spi: typeof spi;
}

interface Failure {
  readonly code: PlanErrorCode;
  readonly message: string;
  readonly retryable: false;
}

export type LifecycleResponse<TResult = Result> = ResponseBase & (
  | { readonly ok: true; readonly result: TResult }
  | { readonly ok: false; readonly error: Failure }
);

function text(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function strings(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(text);
}

function object(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function valid(condition: unknown, message: string): asserts condition {
  if (!condition) throw new PlanError('INVALID_PARAMS', message);
}

function closed(params: object, keys: readonly string[]): void {
  valid(Object.keys(params).every(key => keys.includes(key)), 'Unexpected lifecycle parameter.');
}

function intent(value: unknown): value is PlanIntent {
  return value === 'adopt' || value === 'upgrade' || value === 'repair' || value === 'prepare-release';
}

function planning(repoDir: string, op: 'plan' | 'apply' | 'adopt' | 'repair' | 'prepare-release', params: object): PlanRequest {
  const generic = op === 'plan' || op === 'apply';
  const action = generic ? ('intent' in params ? params.intent : undefined) : op;
  valid(intent(action), 'Expected a lifecycle intent.');
  const keys = ['repoRoot'];
  if (generic) keys.push('intent');
  if (op === 'apply') keys.push('planDigest', 'approval');
  if (action === 'prepare-release') keys.push('version');
  if (action === 'repair') keys.push('findingCodes');
  closed(params, keys);
  if (action === 'prepare-release') {
    valid('version' in params && text(params.version), 'Release preparation requires a version.');
    return { repoDir, intent: action, version: params.version };
  }
  if ('findingCodes' in params) {
    valid(strings(params.findingCodes), 'Expected an array of nonblank finding codes.');
    return { repoDir, intent: action, findingCodes: params.findingCodes };
  }
  return { repoDir, intent: action };
}

function preview(request: PlanRequest): Preview {
  const { intent, planDigest, changes, conflicts, findings } = planChanges(request);
  return { intent, planDigest, changes, conflicts, findings };
}

function dispatch(op: string, params: object): Result {
  if (op === 'spi.ping') return { pong: true };
  const operation = operations.find(name => name === op);
  if (!operation) throw new PlanError('UNSUPPORTED_OP', 'Unsupported plugin lifecycle operation.');
  valid('repoRoot' in params && text(params.repoRoot), 'Expected repoRoot.');
  const repoDir = params.repoRoot;
  valid(!repoDir.includes('\0') && lstatSync(resolve(repoDir), { throwIfNoEntry: false })?.isDirectory(),
    'Expected an accessible physical repository directory.');
  switch (operation) {
    case 'inspect': {
      closed(params, ['repoRoot']);
      const status = statusPlugin({ repoDir });
      if (!status.plugin || !status.version || status.adoption === 'invalid') {
        throw new PlanError('CONFLICT', 'Could not establish plugin identity, version or adoption state.');
      }
      return { name: status.plugin, version: status.version, adopted: status.adoption === 'adopted', operations };
    }
    case 'diff': {
      closed(params, ['repoRoot']);
      const { state, findings } = diffPlugin({ repoDir });
      return { state, findings };
    }
    case 'adopt':
    case 'repair':
    case 'prepare-release':
    case 'plan':
      return preview(planning(repoDir, operation, params));
    case 'apply': {
      const request = planning(repoDir, operation, params);
      valid('approval' in params && params.approval === 'apply' && 'planDigest' in params && text(params.planDigest),
        'Apply requires explicit approval and a reviewed plan digest.');
      const { planDigest, changedFiles, findings } = applyChanges({
        ...request, approval: params.approval, planDigest: params.planDigest,
      });
      return { planDigest, changedFiles, findings };
    }
    case 'verify-release': {
      closed(params, ['repoRoot', 'version', 'revision', 'targets']);
      valid('version' in params && text(params.version) && isValidSemver(params.version) && params.version === params.version.trim()
        && 'revision' in params && text(params.revision) && /^[a-f0-9]{40}$/.test(params.revision)
        && 'targets' in params && strings(params.targets) && params.targets.length
        && new Set(params.targets).size === params.targets.length,
      'Expected X.Y.Z, a full lowercase commit SHA and distinct nonempty publication targets.');
      const { version, revision, results } = verifyRelease({
        repoDir, version: params.version, revision: params.revision, targets: params.targets,
      });
      return { version, revision, results };
    }
  }
}

export function handleLifecycleRequest(input: unknown): LifecycleResponse {
  const id = object(input) && 'id' in input && text(input.id) ? input.id : 'unknown';
  const base = { spi, provider, id };
  try {
    valid(object(input) && 'spi' in input && input.spi === spi && 'contract' in input && input.contract === contract
      && (!('contractVersion' in input) || input.contractVersion === version)
      && 'id' in input && text(input.id) && 'op' in input && text(input.op)
      && 'params' in input && object(input.params)
      && (!('context' in input) || object(input.context)), 'Invalid plugin-lifecycle@0.2 request envelope.');
    return { ...base, ok: true, result: dispatch(input.op, input.params) };
  } catch (error) {
    const failure = error instanceof PlanError ? error : new PlanError('CONFLICT', 'Cannot complete the lifecycle request.');
    return { ...base, ok: false, error: { code: failure.code, message: failure.message, retryable: false } };
  }
}
