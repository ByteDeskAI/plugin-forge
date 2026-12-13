import { checkDesign, designRevision } from './design.mts';
import { isUtf8 } from 'node:buffer';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  inspectPlugin, inspectionPaths, type FileOwner, type InspectionCapabilities, type InspectionFile,
} from './inspect.mts';
import type { FileChange } from './transaction.mts';

interface Versioned {
  readonly schemaVersion: 1;
}

export interface AdoptionManifest extends Versioned {
  readonly plugin: string;
  readonly version: string | null;
  /** The Forge release recording the snapshot, regardless of the original generator. */
  readonly forgeVersion: string;
  readonly templateRevision: string | null;
  readonly capabilities: InspectionCapabilities;
}

export interface AdoptionBaseline extends Versioned {
  readonly files: readonly InspectionFile[];
}

export interface AdoptionPolicy extends Versioned {
  readonly unknown: 'preserve';
  readonly owners: Readonly<Partial<Record<string, FileOwner>>>;
  readonly excluded: readonly string[];
}

export interface AdoptionMigrations extends Versioned {
  readonly applied: readonly string[];
}

export interface AdoptionState {
  readonly manifest: AdoptionManifest;
  readonly baseline: AdoptionBaseline;
  readonly policy: AdoptionPolicy;
  readonly migrations: AdoptionMigrations;
}

const keys = ['manifest', 'baseline', 'policy', 'migrations'] as const;
type DocumentKey = (typeof keys)[number];
const location = (key: DocumentKey): string => `.forge/${key}.json`;
export const adoptionPaths: readonly string[] = keys.map(location);

function object(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exact<T extends string>(value: unknown, fields: readonly T[]): value is Record<T, unknown> {
  return object(value) && Object.keys(value).length === fields.length &&
    fields.every(field => Object.hasOwn(value, field));
}

function unique<T>(value: unknown, valid: (entry: unknown) => entry is T): value is T[] {
  return Array.isArray(value) && value.every(valid) && new Set(value).size === value.length;
}

function capabilities(value: unknown): value is InspectionCapabilities {
  const flags = ['site', 'docs', 'ci', 'deploy', 'vendor', 'rulebook', 'hooks', 'spi'] as const;
  return exact(value, ['harnesses', ...flags]) && flags.every(key => typeof value[key] === 'boolean') &&
    unique(value.harnesses, (item): item is InspectionCapabilities['harnesses'][number] =>
      item === 'claude' || item === 'codex' || item === 'antigravity' || item === 'cursor') &&
    value.harnesses.length > 0;
}

function version(value: unknown): value is string {
  return typeof value === 'string' && /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(value);
}

function manifest(value: unknown): value is AdoptionManifest {
  return exact(value, ['schemaVersion', 'plugin', 'version', 'forgeVersion', 'templateRevision', 'capabilities']) &&
    value.schemaVersion === 1 && typeof value.plugin === 'string' && /^[\w.-]+$/.test(value.plugin) &&
    (value.version === null || version(value.version)) && version(value.forgeVersion) &&
    (value.templateRevision === null || (typeof value.templateRevision === 'string' &&
      /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value.templateRevision))) && capabilities(value.capabilities);
}

function selected(path: unknown): path is string {
  return typeof path === 'string' && inspectionPaths.includes(path);
}

function owner(value: unknown): value is FileOwner {
  return value === 'plugin' || value === 'rulebook' || value === 'shared' || value === 'template' || value === 'forge';
}

function entry(value: unknown): value is InspectionFile {
  return exact(value, ['path', 'owner', 'sha256']) && selected(value.path) && owner(value.owner) &&
    typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/.test(value.sha256);
}

function baseline(value: unknown): value is AdoptionBaseline {
  if (!exact(value, ['schemaVersion', 'files']) || value.schemaVersion !== 1 ||
      !Array.isArray(value.files) || !value.files.length || !value.files.every(entry)) return false;
  return new Set(value.files.map(file => file.path)).size === value.files.length;
}

function policy(value: unknown): value is AdoptionPolicy {
  if (!exact(value, ['schemaVersion', 'unknown', 'owners', 'excluded']) || value.schemaVersion !== 1 ||
      value.unknown !== 'preserve' || !object(value.owners) || !unique(value.excluded, selected)) return false;
  const excluded = new Set(value.excluded);
  return Object.entries(value.owners).every(([path, role]) => selected(path) && !excluded.has(path) && owner(role));
}

function migrations(value: unknown): value is AdoptionMigrations {
  return exact(value, ['schemaVersion', 'applied']) && value.schemaVersion === 1 &&
    unique(value.applied, (id): id is string => typeof id === 'string' && /^[a-z0-9][a-z0-9.-]{0,127}$/.test(id));
}

function validate(documents: ReadonlyMap<DocumentKey, unknown>): AdoptionState {
  function validated<T>(key: DocumentKey, matches: (value: unknown) => value is T): T {
    const value = documents.get(key);
    if (object(value) && 'schemaVersion' in value && value.schemaVersion !== 1) {
      throw new Error(`Unsupported schema version in ${location(key)}. Use a compatible Forge migration.`);
    }
    if (!matches(value)) throw new Error(`Invalid Forge state in ${location(key)}`);
    return value;
  }
  const state: AdoptionState = {
    manifest: validated('manifest', manifest),
    baseline: validated('baseline', baseline),
    policy: validated('policy', policy),
    migrations: validated('migrations', migrations),
  };
  const paths = new Set(state.baseline.files.map(file => file.path));
  for (const harness of state.manifest.capabilities.harnesses) {
    if (!paths.has(`.${harness}-plugin/plugin.json`)) throw new Error('Forge baseline lacks the recorded harness manifest');
  }
  return state;
}

function readText(target: string, file: string): string | null {
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1) throw new Error(`Unsafe Forge state path: ${file}`);
  const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const current = fstatSync(fd);
    if (!current.isFile() || current.nlink !== 1 || current.size > 1024 * 1024) {
      throw new Error(`Unsupported Forge state file: ${file}`);
    }
    const bytes = readFileSync(fd);
    if (!isUtf8(bytes)) throw new Error(`Invalid UTF-8 in ${file}`);
    return bytes.toString('utf8');
  } finally {
    closeSync(fd);
  }
}

interface Snapshot {
  readonly state: AdoptionState | null;
  readonly files: readonly FileChange[];
}

function snapshot(repoDir: string): Snapshot {
  const repo = resolve(repoDir);
  if (!repoDir.trim() || !lstatSync(repo, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Expected a physical repository directory');
  }
  const directory = lstatSync(join(repo, '.forge'), { throwIfNoEntry: false });
  if (!directory) return { state: null, files: [] };
  if (!directory.isDirectory()) throw new Error('Expected a physical .forge directory');
  const documents = new Map<DocumentKey, unknown>();
  const files: FileChange[] = [];
  for (const key of keys) {
    const file = location(key);
    const before = readText(join(repo, file), file);
    if (before === null) continue;
    try {
      const value: unknown = JSON.parse(before);
      documents.set(key, value);
    } catch {
      throw new Error(`Invalid JSON in ${file}`);
    }
    files.push({ file, before, after: before });
  }
  if (files.length === 0) return { state: null, files };
  if (files.length !== keys.length) throw new Error('Incomplete .forge state. Restore all four documents before continuing.');
  return { state: validate(documents), files };
}

export function readAdoption(repoDir: string): AdoptionState | null {
  return snapshot(repoDir).state;
}

/** Exact validated inputs for binding plans to the current policy and baseline. */
export function readAdoptionFiles(repoDir: string): readonly FileChange[] {
  return snapshot(repoDir).files;
}

function forgeVersion(): string {
  const metadata: unknown = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  if (!object(metadata) || !('version' in metadata) || !version(metadata.version)) {
    throw new Error('Missing Plugin Forge version');
  }
  return metadata.version;
}

export function planAdoption(repoDir: string): readonly FileChange[] {
  const existing = readAdoption(repoDir);
  const inspection = inspectPlugin({ repoDir });
  if (!inspection.ok || !inspection.plugin) throw new Error('Adoption requires an identifiable plugin with no inspection errors.');
  if (existing) {
    if (existing.manifest.plugin !== inspection.plugin) throw new Error('Adoption identity conflict. Review the existing baseline.');
    // Preserve the original snapshot, including local drift, exclusions and applied migrations.
    return [];
  }
  const nested = inspection.files.some(file => ['site/deploy.config.json', 'site/plugin.site.json', 'site/package.json'].includes(file.path));
  const templateRevision = inspection.capabilities.site && checkDesign(nested ? join(repoDir, 'site') : repoDir).ok
    ? designRevision : null;
  const state: AdoptionState = {
    manifest: {
      schemaVersion: 1, plugin: inspection.plugin, version: inspection.version,
      forgeVersion: forgeVersion(), templateRevision, capabilities: inspection.capabilities,
    },
    baseline: { schemaVersion: 1, files: inspection.files },
    policy: { schemaVersion: 1, unknown: 'preserve', excluded: [], owners: {} },
    migrations: { schemaVersion: 1, applied: [] },
  };
  validate(new Map(keys.map(key => [key, state[key]])));
  return keys.map(key => ({ file: location(key), before: null, after: `${JSON.stringify(state[key], null, 2)}\n` }));
}
