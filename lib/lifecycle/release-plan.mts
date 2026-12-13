import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkPlugin, type CheckReport } from './check.mts';
import { readSelected } from './inspect.mts';
import type { PlanFinding } from './plan.mts';
import { computeNextVersion, isValidSemver, readVersionState } from './version.mts';

export interface ReleasePlanRequest {
  readonly repoDir: string;
  readonly base?: string;
}

type Bump = 'major' | 'minor' | 'patch';

export interface ReleasePlanReport {
  readonly ok: boolean;
  readonly version: string | null;
  readonly recommendedVersion: string | null;
  readonly bump: Bump | null;
  readonly base: string | null;
  readonly revision: string | null;
  readonly commitCount: number;
  readonly breakingChanges: readonly string[];
  readonly blockers: readonly string[];
  readonly warnings: readonly string[];
  readonly findings: readonly PlanFinding[];
  readonly steps: readonly string[];
}

type GitRead = (...args: string[]) => string;

class Unavailable extends Error {}

// Read commit objects only. No checkout, worktree filters, hooks, lazy fetch or signature helpers.
function history(repoDir: string): GitRead {
  return (...args) => execFileSync('git', [
    '--no-pager', '--no-optional-locks', '--no-replace-objects', '-c', 'core.fsmonitor=false',
    '-c', 'core.hooksPath=/dev/null', '-c', 'log.showSignature=false', ...args,
  ], {
    cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, maxBuffer: 16 * 1024 * 1024,
    env: { PATH: process.env['PATH'], GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: '' },
  });
}

function json(text: string): object {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Unavailable('Invalid JSON manifest in release inputs.');
  return value;
}

function manifestVersion(git: GitRead, revision: string, file: string): string | null {
  if (!git('ls-tree', '--name-only', revision, '--', file).trim()) return null;
  const doc = json(git('cat-file', 'blob', revision + ':' + file));
  return 'version' in doc && typeof doc.version === 'string' ? doc.version : null;
}

function releaseBoundary(git: GitRead, revision: string, file: string, version: string, base?: string): string {
  if (base !== undefined) {
    if (typeof base !== 'string' || !base.trim() || base.startsWith('-')) throw new Unavailable('Expected a Git base revision.');
    let commit: string;
    try {
      commit = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}').trim();
      git('merge-base', '--is-ancestor', commit, revision);
    } catch {
      throw new Unavailable('The release base must resolve to an ancestor of HEAD.');
    }
    if (manifestVersion(git, commit, file) !== version) throw new Unavailable('Choose a base with the current manifest version.');
    return commit;
  }
  const revisions = git('rev-list', '--first-parent', revision, '--', file).trim().split('\n');
  let boundary: string | undefined;
  for (const commit of revisions) {
    if (!commit || manifestVersion(git, commit, file) !== version) break;
    boundary = commit;
  }
  if (!boundary) throw new Unavailable('The current manifest version must be committed before analysis.');
  if (boundary === revisions.at(-1) && git('rev-parse', '--is-shallow-repository').trim() === 'true') {
    throw new Unavailable('The shallow history does not establish the last version change. Fetch history or select a base.');
  }
  return boundary;
}

interface Capability {
  readonly contract: string;
  readonly id?: string;
  readonly contractVersion?: string;
  readonly required?: boolean;
  readonly features?: readonly string[];
  readonly transports?: readonly string[];
  readonly requiredFeatures?: readonly string[];
}

function strings(list: unknown): boolean {
  return list === undefined || (Array.isArray(list) && list.every(value => typeof value === 'string'));
}

function capability(value: unknown): value is Capability {
  return typeof value === 'object' && value !== null && 'contract' in value && typeof value.contract === 'string' &&
    /^[\w.-]+@[\d.]+$/.test(value.contract) &&
    (!('id' in value) || typeof value.id === 'string') &&
    (!('contractVersion' in value) || typeof value.contractVersion === 'string') &&
    (!('required' in value) || typeof value.required === 'boolean') &&
    (!('features' in value) || strings(value.features)) && (!('transports' in value) || strings(value.transports)) &&
    (!('requiredFeatures' in value) || strings(value.requiredFeatures));
}

interface Capabilities {
  readonly provides: readonly Capability[];
  readonly consumes: readonly Capability[];
}

function capabilities(raw: string | undefined): Capabilities {
  const doc = raw === undefined ? {} : json(raw);
  function list(entries: unknown): readonly Capability[] {
    if (entries === undefined) return [];
    if (!Array.isArray(entries) || !entries.every(capability)) throw new Unavailable('Review invalid capabilities.json contract declarations.');
    return entries;
  }
  return { provides: list('provides' in doc ? doc.provides : undefined), consumes: list('consumes' in doc ? doc.consumes : undefined) };
}

function contractBreaks(previous: Capabilities, current: Capabilities): string[] {
  const breaks: string[] = [];
  for (const before of previous.provides) {
    const after = current.provides.find(item => item.contract === before.contract && item.id === before.id);
    if (!after) {
      breaks.push(`Removed or replaced a provider of ${before.contract}.`);
      continue;
    }
    for (const field of ['features', 'transports'] as const) {
      if (before[field]?.some(item => !after[field]?.includes(item))) breaks.push(`Removed ${field} from ${before.contract}.`);
    }
    if (before.contractVersion && before.contractVersion.split('.')[0] !== after.contractVersion?.split('.')[0]) {
      breaks.push(`Changed the major contract version of ${before.contract}.`);
    }
  }
  for (const after of current.consumes.filter(item => item.required)) {
    const before = previous.consumes.find(item => item.contract === after.contract);
    if (!before?.required || after.requiredFeatures?.some(item => !before.requiredFeatures?.includes(item))) {
      breaks.push(`Added a required dependency or feature for ${after.contract}.`);
    }
  }
  return breaks;
}

function classify(message: string): Bump | null {
  const subject = message.split('\n', 1)[0] ?? '';
  const heading = /^([a-z]+)(?:\([^)]+\))?(!)?:\s+\S/i.exec(subject);
  if (heading?.[2] || /^BREAKING[ -]CHANGE:\s+\S/m.test(message)) return 'major';
  switch (heading?.[1]?.toLowerCase()) {
    case 'feat': return 'minor';
    case 'fix': case 'perf': case 'revert': return 'patch';
    default: return null;
  }
}

function gates(check: CheckReport | undefined): string[] {
  const steps = [
    'Review the commit range and local changes. Prepare the release on a short-lived branch.',
    'Update version metadata, changelog and OKF documentation together.',
    'Run repository tests, strict staged plugin validation and configured Rulebook checks.',
  ];
  if (check?.capabilities.site) steps.push('Validate deployment configuration, type-check, test and build the site. Check dist/version.json.');
  steps.push('Open a pull request and squash-merge after required checks and reviews pass.');
  if (check?.capabilities.vendor) steps.push('Verify the marketplace PR, release and published plugin revision.');
  if (check?.capabilities.site) steps.push('Verify the deployment and live website version against the merged commit.');
  return steps;
}

export function releasePlan(input: ReleasePlanRequest): ReleasePlanReport {
  let check: CheckReport | undefined;
  let revision: string | null = null;
  let base: string | null = null;
  let commitCount = 0;
  let bump: Bump | null = null;
  const blockers: string[] = [];
  const warnings: string[] = [];
  const breakingChanges: string[] = [];
  try {
    if (typeof input?.repoDir !== 'string' || !input.repoDir.trim() ||
        !lstatSync(input.repoDir, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Unavailable('Select a physical plugin repository directory.');
    }
    const repoDir = resolve(input.repoDir);
    const git = history(repoDir);
    if (git('rev-parse', '--show-prefix').trim()) throw new Unavailable('Select the repository root.');
    revision = git('rev-parse', '--verify', 'HEAD^{commit}').trim();
    if (git('diff-index', '--cached', '--no-ext-diff', '--no-textconv', '--name-only', revision, '--').length) {
      warnings.push('Staged edits are excluded from the commit range. Review and commit them before finalizing the recommendation.');
    }
    check = checkPlugin({ repoDir });
    for (const finding of check.findings) {
      if (finding.severity === 'error') blockers.push(finding.message);
      if (finding.severity === 'warn') warnings.push(finding.message);
    }
    const { version } = check;
    if (!check.plugin || !version || !isValidSemver(version)) throw new Unavailable('A named plugin with a stable X.Y.Z version is required.');
    const state = readVersionState(repoDir);
    if (!state.inSync) blockers.push('Align manifest and lockfile versions before preparing a release.');
    const file = Object.keys(state.manifests).find(key => state.manifests[key] === version) ??
      (check.capabilities.harnesses.includes('cursor') ? '.cursor-plugin/plugin.json' : undefined);
    if (!file || manifestVersion(git, revision, file) !== version) throw new Unavailable('Commit the current manifest version before analysis.');
    base = releaseBoundary(git, revision, file, version, input.base);
    const raw = git('log', '--no-show-signature', '--no-notes', '--no-merges', '-z', '--format=%B', base + '..' + revision);
    const messages = raw ? raw.split('\0').slice(0, -1) : [];
    commitCount = messages.length;
    const changes = messages.map(classify);
    const major = changes.filter(change => change === 'major').length;
    if (major) breakingChanges.push(`${major} commit(s) declare a breaking change.`);
    const fileName = 'capabilities.json';
    const committed = (ref: string): string | undefined => git('ls-tree', '--name-only', ref, '--', fileName).trim()
      ? git('cat-file', 'blob', ref + ':' + fileName) : undefined;
    const original = committed(base);
    const local = readSelected(repoDir, fileName, () => { throw new Unavailable('Cannot read local capabilities.json safely.'); })?.toString('utf8');
    if (local !== committed(revision)) blockers.push('Commit or restore local capability changes before release.');
    breakingChanges.push(...contractBreaks(capabilities(original), capabilities(local)));
    bump = breakingChanges.length ? 'major' : changes.includes('minor') ? 'minor' : changes.includes('patch') ? 'patch' : null;
    if (!bump) warnings.push('No release-triggering changes in this commit range.');
  } catch (error) {
    blockers.push(error instanceof Unavailable ? error.message : 'Cannot read the local release history. Check the Git root, commits and manifest data.');
  }
  const version = check?.version ?? null;
  return {
    ok: blockers.length === 0, version, recommendedVersion: version && bump ? computeNextVersion(version, bump) : null,
    bump, base, revision, commitCount, breakingChanges, blockers, warnings, findings: check?.findings ?? [], steps: gates(check),
  };
}
