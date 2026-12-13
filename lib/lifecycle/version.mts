import fs from 'node:fs';
import path from 'node:path';
import { fileTransaction, type FileChange, type TransactionPort } from './transaction.mts';

interface VersionFields {
  version?: string;
}

interface VersionDocument extends VersionFields {
  releases?: unknown;
}

interface VersionSource {
  readonly file: string;
  readonly before: string;
  readonly data: VersionDocument;
  readonly root?: VersionFields;
  readonly lock: boolean;
}

interface Inspection {
  readonly state: VersionState;
  readonly sources: readonly VersionSource[];
  readonly errors: readonly string[];
}

export interface VersionState {
  readonly repoDir: string;
  readonly manifests: Readonly<Record<string, string | null>>;
  readonly primaryVersion: string | null;
  readonly inSync: boolean;
  readonly uniqueVersions: readonly string[];
}

export interface BumpOptions {
  readonly repoDir: string;
  readonly bump: string;
  readonly releaseNote?: string;
  readonly dryRun?: boolean;
}

export interface VersionUpdate {
  readonly file: string;
  readonly from: string | null;
  readonly to: string;
}

interface BumpSuccess {
  readonly ok: true;
  readonly dryRun: boolean;
  readonly repoDir: string;
  readonly from: string;
  readonly to: string;
  readonly updated: readonly VersionUpdate[];
}

interface BumpFailure {
  readonly ok: false;
  readonly error: string;
}

export type BumpResult = BumpSuccess | BumpFailure;

export interface VersionPlan {
  readonly result: BumpSuccess;
  readonly changes: readonly FileChange[];
}

export const MANIFEST_PATHS: readonly string[] = [
  '.claude-plugin/plugin.json',
  '.codex-plugin/plugin.json',
  '.antigravity-plugin/plugin.json',
  'capabilities.json',
  'package.json',
  'site/package.json',
  'site/plugin.site.json',
];

const lockfiles = ['package-lock.json', 'npm-shrinkwrap.json'].flatMap((name) => [name, `site/${name}`]);

export function isValidSemver(v: unknown): boolean {
  return typeof v === 'string' && /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(v.trim());
}

export function computeNextVersion(current: string, bump: string): string {
  const cleanCurrent = typeof current === 'string' ? current.trim().replace(/^v/, '') : '';
  if (!isValidSemver(cleanCurrent)) {
    throw new Error(`Current version "${current}" is not valid X.Y.Z semver`);
  }
  const cleanBump = typeof bump === 'string' ? bump.trim() : '';
  const explicit = cleanBump.replace(/^v/, '');
  if (isValidSemver(explicit)) return explicit;

  const [maj = 0n, min = 0n, pat = 0n] = cleanCurrent.split('.').map(BigInt);
  if (cleanBump === 'major') return `${maj + 1n}.0.0`;
  if (cleanBump === 'minor') return `${maj}.${min + 1n}.0`;
  if (cleanBump === 'patch') return `${maj}.${min}.${pat + 1n}`;
  throw new Error(`Unsupported bump target "${bump}": use patch, minor, major, or X.Y.Z`);
}

function hasVersionFields(value: unknown): value is VersionFields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && (!('version' in value) || typeof value.version === 'string');
}

function readSource(repo: string, file: string): VersionSource {
  const abs = path.join(repo, file);
  if (!fs.lstatSync(abs).isFile() || fs.realpathSync(abs) !== path.join(fs.realpathSync(repo), file)) {
    throw new Error('Expected a regular, unlinked version file');
  }
  const before = fs.readFileSync(abs, 'utf8');
  const data: unknown = JSON.parse(before);
  if (!hasVersionFields(data)) throw new Error('Invalid version metadata');
  const lock = lockfiles.includes(file);
  const source = { file, before, data, lock };
  if (!lock) return source;
  const format = 'lockfileVersion' in data ? data.lockfileVersion : undefined;
  if (format !== undefined && format !== 1 && format !== 2 && format !== 3) {
    throw new Error('Unsupported npm lockfile version');
  }
  if (!('packages' in data) && format !== 2 && format !== 3) return source;
  const packages = 'packages' in data ? data.packages : undefined;
  if (!packages || typeof packages !== 'object' || !('' in packages) || !hasVersionFields(packages[''])) {
    throw new Error('Invalid npm root package metadata');
  }
  return { ...source, root: packages[''] };
}

function inspectVersions(repoDir: string): Inspection {
  const repo = path.resolve(repoDir);
  const found: Record<string, string | null> = {};
  const sources: VersionSource[] = [];
  const errors: string[] = [];
  for (const file of [...MANIFEST_PATHS, ...lockfiles]) {
    try {
      if (!fs.lstatSync(path.join(repo, file), { throwIfNoEntry: false })) continue;
      const source = readSource(repo, file);
      sources.push(source);
      found[file] = source.data.version ?? null;
      if (source.root) found[`${file}#packages[""]`] = source.root.version ?? null;
    } catch (err) {
      errors.push(`${file}: ${err instanceof Error ? err.message : 'Invalid metadata'}`);
      found[file] = '<invalid-json>';
    }
  }
  const versions = Object.values(found).filter((v) => v !== null);
  const unique = [...new Set(versions)];
  const primaryVersion = sources.find(({ data, lock }) => !lock && data.version != null)?.data.version ?? null;
  const incompleteLock = sources.some(({ lock, data, root }) => lock && (!data.version || (root && !root.version)));
  return {
    sources,
    errors,
    state: {
      repoDir: repo,
      manifests: found,
      primaryVersion,
      inSync: unique.length <= 1 && !incompleteLock && errors.length === 0,
      uniqueVersions: unique,
    },
  };
}

export function readVersionState(repoDir: string): VersionState {
  return inspectVersions(repoDir).state;
}

function updateReleases(data: VersionDocument, version: string, summary: string): void {
  const previous = data.releases ?? [];
  if (!Array.isArray(previous)) throw new Error('Invalid releases in site/plugin.site.json');
  const releases: unknown[] = previous;
  if (!releases.every((entry) => hasVersionFields(entry) && entry.version)) {
    throw new Error('Invalid releases in site/plugin.site.json');
  }
  const index = releases.findIndex((entry) => hasVersionFields(entry) && entry.version === version);
  const entry = { version, date: new Date().toISOString().slice(0, 10), summary };
  if (index >= 0) releases[index] = entry;
  else releases.unshift(entry);
  data.releases = releases;
}

/** Build the complete write set without mutating the repository. */
export function planVersionBump(options: BumpOptions): VersionPlan {
  const { repoDir, bump, releaseNote = '', dryRun = false } = options;
  if (typeof repoDir !== 'string' || !repoDir.trim() || typeof bump !== 'string'
      || typeof releaseNote !== 'string' || typeof dryRun !== 'boolean') {
    throw new Error('Invalid version bump options');
  }
  const { state, sources, errors } = inspectVersions(repoDir);
  if (errors.length) throw new Error(errors.join('; '));
  if (!state.primaryVersion) {
    throw new Error(`No versioned manifest found in ${state.repoDir} (expected .claude-plugin/plugin.json or package.json)`);
  }

  const to = computeNextVersion(state.primaryVersion, bump);
  const updated: VersionUpdate[] = [];
  const changes: FileChange[] = [];
  for (const { file, before, data, root } of sources) {
    updated.push({ file, from: data.version ?? null, to });
    data.version = to;
    if (root) root.version = to;
    if (file === 'site/plugin.site.json' && releaseNote.trim()) updateReleases(data, to, releaseNote.trim());
    changes.push({ file, before, after: `${JSON.stringify(data, null, 2)}\n` });
  }
  return {
    result: { ok: true, dryRun, repoDir: state.repoDir, from: state.primaryVersion, to, updated },
    changes,
  };
}

export function bumpVersion(options: BumpOptions, transaction: TransactionPort<FileChange> = fileTransaction): BumpResult {
  try {
    const { result, changes } = planVersionBump(options);
    if (!result.dryRun) transaction.apply(result.repoDir, changes);
    return result;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Version bump failed' };
  }
}
