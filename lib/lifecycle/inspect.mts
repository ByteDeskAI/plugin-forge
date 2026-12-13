// Structural inspection only. Never import a target's code or enumerate arbitrary files.
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isVendorManifest } from './vendor.mts';

export interface InspectionRequest {
  readonly repoDir: string;
}

export type Harness = 'claude' | 'codex' | 'antigravity' | 'cursor';
const owners = ['shared', 'plugin', 'rulebook', 'template', 'forge'] as const;
export type FileOwner = (typeof owners)[number];
export type InspectionId =
  | 'repository.invalid' | 'file.unsafe' | 'file.unreadable' | 'json.invalid'
  | 'plugin.unknown' | 'plugin.invalid' | 'plugin.mismatch' | 'version.invalid' | 'version.mismatch'
  | 'docs.format' | 'site.incomplete' | 'site.unconfigured' | 'vendor.invalid';

export interface InspectionFinding {
  readonly id: InspectionId;
  readonly severity: 'error' | 'warning' | 'info';
  readonly path: string;
  readonly message: string;
  readonly remediation: string;
}

export interface InspectionFile {
  readonly path: string;
  /** Lowercase SHA-256 of the exact bytes, without normalization. */
  readonly sha256: string;
  /** Suggested ownership only. Existing files require adoption before modification. */
  readonly owner: FileOwner;
}

export interface InspectionCapabilities {
  readonly harnesses: readonly Harness[];
  readonly site: boolean;
  readonly docs: boolean;
  readonly ci: boolean;
  readonly deploy: boolean;
  readonly vendor: boolean;
  readonly rulebook: boolean;
  readonly hooks: boolean;
  readonly spi: boolean;
}

export interface InspectionResult {
  readonly ok: boolean;
  readonly plugin: string | null;
  readonly version: string | null;
  readonly findings: readonly InspectionFinding[];
  readonly capabilities: InspectionCapabilities;
  readonly files: readonly InspectionFile[];
}

const harnesses: readonly Harness[] = ['claude', 'codex', 'antigravity', 'cursor'];
const harnessPath = (harness: Harness): string => `.${harness}-plugin/plugin.json`;
const locks = ['package-lock.json', 'npm-shrinkwrap.json'].flatMap((path) => [path, `site/${path}`]);
const siteRoots = ['site/', ''];
const workflows = ['ci', 'deploy-site', 'vendor', 'release', 'forge-check', 'sync-ryanhelms-deps'];
const workflowPaths = (name: string): string[] => ['yml', 'yaml'].map((ext) => `.github/workflows/${name}.${ext}`);

// Do not include credentials, MCP environment settings, Worker bindings or user-defined paths.
const selected: Readonly<Record<FileOwner, readonly string[]>> = {
  shared: [
    ...harnesses.map(harnessPath), 'capabilities.json', 'package.json', 'site/package.json', ...locks,
    'vendor.json', 'scripts/check-lifecycle.mts', '.githooks/pre-commit', '.githooks/pre-push', '.github/dependabot.yml', ...workflows.flatMap(workflowPaths),
    ...siteRoots.flatMap((root) => [`${root}deploy.config.json`, `${root}plugin.site.json`]),
  ],
  plugin: ['docs/index.md'],
  rulebook: ['.rules/config.json', '.rules/sync.mjs'],
  template: siteRoots.flatMap((root) => [
    `${root}scripts/check-docs-precommit.mjs`, `${root}scripts/validate-deploy-config.mjs`,
    `${root}scripts/configure-deploy.mjs`, `${root}scripts/sync-ryanhelms-deps.mjs`,
  ]),
  // The presence of a familiar path does not prove Forge generated it.
  forge: [],
};

export const inspectionPaths: readonly string[] = owners.flatMap(owner => selected[owner]);

type Report = (id: InspectionId, path: string, message: string, remediation: string, severity?: InspectionFinding['severity']) => void;

export function readSelected(repo: string, path: string, report: Report): Buffer | undefined {
  const parts = path.split('/');
  let current = repo;
  try {
    for (const [index, part] of parts.entries()) {
      current = join(current, part);
      const stat = lstatSync(current, { throwIfNoEntry: false });
      if (!stat) return undefined;
      const regular = index < parts.length - 1 ? stat.isDirectory() : stat.isFile() && stat.nlink === 1;
      if (regular) continue;
      report('file.unsafe', path, 'Skipped a linked or non-regular path.', 'Review path ownership before adoption.');
      return undefined;
    }
    const fd = openSync(current, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16 * 1024 * 1024) {
        report('file.unsafe', path, 'Skipped an unsupported file.', 'Check the file type, links and 16 MiB inspection limit.');
        return undefined;
      }
      return readFileSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    report('file.unreadable', path, 'Could not read the selected file.', 'Check file access and retry inspection.');
    return undefined;
  }
}

function isObject(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readObject(bytes: Buffer, path: string, report: Report): object | undefined {
  try {
    const parsed: unknown = JSON.parse(bytes.toString('utf8'));
    if (isObject(parsed)) return parsed;
  } catch {
    // Parse diagnostics can include target file contents.
  }
  report('json.invalid', path, 'Expected a JSON object.', 'Repair the JSON document before adoption.');
  return undefined;
}

function inventory(files: ReadonlySet<string>): InspectionCapabilities {
  const workflow = (name: string): boolean => workflowPaths(name).some((path) => files.has(path));
  return {
    harnesses: harnesses.filter((harness) => files.has(harnessPath(harness))),
    site: files.has('site/package.json') || siteRoots.some((root) =>
      files.has(`${root}deploy.config.json`) || files.has(`${root}plugin.site.json`)),
    docs: files.has('docs/index.md'),
    ci: workflow('ci'),
    deploy: workflow('deploy-site'),
    vendor: workflow('vendor'),
    rulebook: files.has('.rules/config.json'),
    hooks: files.has('.githooks/pre-commit'),
    spi: files.has('capabilities.json'),
  };
}

interface Identity {
  readonly plugin: string | null;
  readonly version: string | null;
}

function inspectIdentity(documents: ReadonlyMap<string, object>, report: Report): Identity {
  let plugin: string | null = null;
  let version: string | null = null;
  const compareVersion = (path: string, candidate: unknown): void => {
    if (typeof candidate !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(candidate)) {
      report('version.invalid', path, 'Invalid release version.', 'Supply a semantic version.');
    } else if (version !== null && version !== candidate) {
      report('version.mismatch', path, 'Release versions disagree.', 'Review manifest and lockfile parity before releasing.');
    } else {
      version = candidate;
    }
  };
  for (const harness of harnesses) {
    const path = harnessPath(harness);
    const manifest = documents.get(path);
    if (!manifest) continue;
    if (!('name' in manifest) || typeof manifest.name !== 'string' || !/^[\w.-]+$/.test(manifest.name)) {
      report('plugin.invalid', path, 'No recognized plugin name.', 'Review the harness manifest name.');
    } else if (plugin && plugin !== manifest.name) {
      report('plugin.mismatch', path, 'Harness names differ.', 'Confirm which manifests belong to this release unit.');
    } else {
      plugin = manifest.name;
    }
    if ('version' in manifest) compareVersion(path, manifest.version);
  }
  for (const path of ['capabilities.json', 'package.json', 'site/package.json', 'site/plugin.site.json', 'plugin.site.json']) {
    const doc = documents.get(path);
    if (doc && 'version' in doc) compareVersion(path, doc.version);
  }
  for (const path of locks) {
    const lock = documents.get(path);
    if (!lock) continue;
    if ('version' in lock) compareVersion(path, lock.version);
    if ('packages' in lock && isObject(lock.packages) && '' in lock.packages) {
      const root = lock.packages[''];
      if (isObject(root) && 'version' in root && (!('version' in lock) || root.version !== lock.version)) {
        compareVersion(path, root.version);
      }
    }
  }
  return { plugin, version };
}

function inspectLayout(paths: ReadonlySet<string>, docs: ReadonlyMap<string, object>, capabilities: InspectionCapabilities, report: Report): void {
  if (!capabilities.harnesses.length) {
    report('plugin.unknown', '.', 'No recognized root harness manifest.', 'Confirm the intended plugin or standalone site root.', 'warning');
  }
  for (const root of siteRoots) {
    const config = `${root}deploy.config.json`;
    const metadata = `${root}plugin.site.json`;
    if (paths.has(config) !== paths.has(metadata)) {
      report('site.incomplete', paths.has(config) ? metadata : config, 'Only one site descriptor is present.', 'Review the site layout before using deployment helpers.', 'warning');
    }
    const deploy = docs.get(config);
    if (deploy && 'configured' in deploy && deploy.configured === false) {
      report('site.unconfigured', config, 'Site configuration is pending.', 'Configure the site before deployment.', 'warning');
    }
  }
  const vendor = docs.get('vendor.json');
  if (vendor && !isVendorManifest(vendor)) {
    report('vendor.invalid', 'vendor.json', 'Missing or invalid output list.', 'Review the declared runtime files.');
  }
}

export function inspectPlugin({ repoDir }: InspectionRequest): InspectionResult {
  const findings: InspectionFinding[] = [];
  const report: Report = (id, path, message, remediation, severity = 'error') => {
    findings.push({ id, severity, path, message, remediation });
  };
  const files: InspectionFile[] = [];
  const documents = new Map<string, object>();
  let root: string | undefined;
  try {
    if (repoDir.trim() && lstatSync(resolve(repoDir)).isDirectory()) root = resolve(repoDir);
  } catch {
    // Return a stable finding without exposing local paths.
  }
  if (!root) {
    report('repository.invalid', '.', 'Expected an accessible directory.', 'Select the physical repository directory.');
  } else {
    for (const owner of owners) {
      for (const path of selected[owner]) {
        const bytes = readSelected(root, path, report);
        if (!bytes) continue;
        files.push({ path, owner, sha256: createHash('sha256').update(bytes).digest('hex') });
        if (path.endsWith('.json')) {
          const doc = readObject(bytes, path, report);
          if (doc) documents.set(path, doc);
        } else if (path === 'docs/index.md' && !/^---\r?\nokf_version:\s*["']?0\.2["']?\s*\r?\n---(?:\r?\n|$)/.test(bytes.toString('utf8'))) {
          report('docs.format', path, 'Unrecognized OKF 0.2 header.', 'Review documentation ownership before changing its format.', 'warning');
        }
      }
    }
  }
  const paths = new Set(files.map((file) => file.path));
  const capabilities = inventory(paths);
  const identity = inspectIdentity(documents, report);
  if (root) inspectLayout(paths, documents, capabilities, report);
  return { ok: !findings.some((finding) => finding.severity === 'error'), ...identity, findings, capabilities, files };
}
