// @ts-check
// Lockstep semantic version inspection and bumping across multi-harness plugin and website manifests.
import fs from 'node:fs';
import path from 'node:path';

/** @typedef {{ version?: string }} VersionFields */
/** @typedef {{ version: string, date: string, summary: string }} Release */
/** @typedef {VersionFields & { releases?: Release[] }} VersionDocument */
/** @typedef {{ file: string, data: VersionDocument, root?: VersionFields, lock: boolean }} VersionSource */
/** @typedef {{ repoDir: string, manifests: Record<string, string | null>, primaryVersion: string | null, inSync: boolean, uniqueVersions: string[] }} VersionState */
/** @typedef {{ repoDir: string, bump: string, releaseNote?: string, dryRun?: boolean }} BumpOptions */
/** @typedef {{ file: string, from: string | null, to: string }} VersionUpdate */
/** @typedef {{ ok: true, dryRun: boolean, repoDir: string, from: string, to: string, updated: VersionUpdate[] } | { ok: false, error: string }} BumpResult */

export const MANIFEST_PATHS = [
  '.claude-plugin/plugin.json',
  '.codex-plugin/plugin.json',
  '.antigravity-plugin/plugin.json',
  'capabilities.json',
  'package.json',
  'site/package.json',
  'site/plugin.site.json',
];

const lockfiles = ['package-lock.json', 'npm-shrinkwrap.json'].flatMap((name) => [name, `site/${name}`]);

/** @param {unknown} v @returns {boolean} */
export function isValidSemver(v) {
  return typeof v === 'string' && /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(v.trim());
}

/** @param {string} current @param {string} bump @returns {string} */
export function computeNextVersion(current, bump) {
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

/** @param {unknown} value @returns {value is VersionFields} */
function hasVersionFields(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && (!('version' in value) || typeof value.version === 'string');
}

/** @param {string} repo @param {string} file @returns {VersionSource} */
function readSource(repo, file) {
  const abs = path.join(repo, file);
  if (fs.realpathSync(abs) !== path.join(fs.realpathSync(repo), file)) {
    throw new Error('Refusing a linked version file');
  }
  /** @type {unknown} */
  const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
  if (!hasVersionFields(data)) throw new Error('Invalid version metadata');
  const lock = lockfiles.includes(file);
  if (!lock) return { file, data, lock };
  const format = 'lockfileVersion' in data ? data.lockfileVersion : undefined;
  if (format !== undefined && format !== 1 && format !== 2 && format !== 3) {
    throw new Error('Unsupported npm lockfile version');
  }
  if (!('packages' in data) && format !== 2 && format !== 3) return { file, data, lock };
  const packages = 'packages' in data ? data.packages : undefined;
  if (!packages || typeof packages !== 'object' || !('' in packages) || !hasVersionFields(packages[''])) {
    throw new Error('Invalid npm root package metadata');
  }
  return { file, data, lock, root: packages[''] };
}

/** @param {string} repoDir @returns {{ state: VersionState, sources: VersionSource[], errors: string[] }} */
function inspectVersions(repoDir) {
  const repo = path.resolve(repoDir);
  /** @type {VersionState['manifests']} */
  const found = {};
  /** @type {VersionSource[]} */
  const sources = [];
  const errors = [];
  for (const file of [...MANIFEST_PATHS, ...lockfiles]) {
    if (!fs.existsSync(path.join(repo, file))) continue;
    try {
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

/** @param {string} repoDir @returns {VersionState} */
export function readVersionState(repoDir) {
  return inspectVersions(repoDir).state;
}

/** @param {BumpOptions} options @returns {BumpResult} */
export function bumpVersion({ repoDir, bump, releaseNote = '', dryRun = false }) {
  if (!repoDir || typeof repoDir !== 'string' || typeof releaseNote !== 'string' || typeof dryRun !== 'boolean') {
    return { ok: false, error: 'Invalid version bump options' };
  }
  const { state, sources, errors } = inspectVersions(repoDir);
  if (errors.length) return { ok: false, error: errors.join('; ') };
  if (!state.primaryVersion) {
    return {
      ok: false,
      error: `No versioned manifest found in ${state.repoDir} (expected .claude-plugin/plugin.json or package.json)`,
    };
  }

  try {
    const nextVersion = computeNextVersion(state.primaryVersion, bump);
    const updated = [];
    const today = new Date().toISOString().slice(0, 10);

    for (const { file, data, root } of sources) {
      updated.push({ file, from: data.version ?? null, to: nextVersion });
      data.version = nextVersion;
      if (root) root.version = nextVersion;

      if (file === 'site/plugin.site.json' && releaseNote.trim()) {
        data.releases ??= [];
        if (!Array.isArray(data.releases) || !data.releases.every((r) => hasVersionFields(r) && r.version)) {
          return { ok: false, error: `Invalid releases in ${file}` };
        }
        const existingIdx = data.releases.findIndex((r) => r.version === nextVersion);
        const entry = { version: nextVersion, date: today, summary: releaseNote.trim() };
        if (existingIdx >= 0) data.releases[existingIdx] = entry;
        else data.releases.unshift(entry);
      }
    }

    if (!dryRun) {
      for (const { file, data } of sources) {
        fs.writeFileSync(path.join(state.repoDir, file), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
      }
    }
    return { ok: true, dryRun, repoDir: state.repoDir, from: state.primaryVersion, to: nextVersion, updated };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Version bump failed' };
  }
}
