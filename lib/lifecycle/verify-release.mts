import { execFileSync } from 'node:child_process';
import { inspectPlugin, readSelected, type InspectionResult } from './inspect.mts';
import { isValidSemver } from './version.mts';

export interface VerifyRequest {
  readonly repoDir: string;
  readonly version: string;
  readonly revision: string;
  readonly targets?: readonly string[];
}

export interface ReleaseEvidence {
  readonly target: string;
  readonly status: 'verified' | 'pending' | 'unknown' | 'failed';
  readonly evidence: string;
}

export interface VerifyReport {
  readonly ok: boolean;
  readonly version: string;
  readonly revision: string;
  readonly results: readonly ReleaseEvidence[];
}

type ApiPath = `repos/Helms-AI/${string}`;
type Artifact = 'version.json' | 'docs.json';
type SiteUrl = `https://${string}.helms.ai/${Artifact}`;

export interface EvidencePorts {
  github(path: ApiPath): string;
  https(url: SiteUrl): string;
}

function run(tool: 'gh' | 'curl', args: string[]): string {
  // Read only public artifacts. Do not run from the target or expose diagnostic output.
  return execFileSync(tool, args, {
    cwd: '/', encoding: 'utf8', timeout: 15_000, maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

const live: EvidencePorts = {
  github: path => run('gh', ['api', '--hostname', 'github.com', '--method', 'GET', path,
    '-H', 'Accept: application/vnd.github.raw+json']),
  https: url => run('curl', ['--disable', '--fail', '--silent', '--proto', '=https', '--max-time', '12',
    '--location', '--max-redirs', '0', url]),
};

function object(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parse(text: string): object {
  const value: unknown = JSON.parse(text);
  if (!object(value)) throw new Error('Expected an object');
  return value;
}

function local(repo: string, file: string): object {
  const bytes = readSelected(repo, file, () => { throw new Error('Unsafe local metadata'); });
  if (!bytes) throw new Error('Missing local metadata');
  return parse(bytes.toString('utf8'));
}

interface Source {
  readonly plugin: string;
  readonly version: string;
  readonly revision: string;
  readonly repo: ApiPath;
  readonly origin: string;
  readonly inspection: InspectionResult;
}

function sourceFor(input: VerifyRequest, inspection: InspectionResult, ports: EvidencePorts): Source {
  const plugin = inspection.plugin;
  if (!plugin || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(plugin)) throw new Error('Invalid plugin slug');
  const origin = `https://github.com/Helms-AI/${plugin}`;
  const manifest = local(input.repoDir, '.claude-plugin/plugin.json');
  if (!('repository' in manifest) || manifest.repository !== origin || !('name' in manifest) || manifest.name !== plugin) {
    throw new Error('Unrecognized source');
  }
  const repo: ApiPath = `repos/Helms-AI/${plugin}`;
  const info = parse(ports.github(repo));
  if (!('private' in info) || info.private !== false || !('full_name' in info) || info.full_name !== `Helms-AI/${plugin}`) {
    throw new Error('Cannot confirm public source');
  }
  // Public artifacts use abbreviated revisions. Resolve the complete requested SHA
  // before accepting a prefix and bind it to the version in the source tree.
  const published = parse(ports.github(`${repo}/contents/.claude-plugin/plugin.json?ref=${input.revision}`));
  if (!('name' in published) || published.name !== plugin || !('repository' in published) ||
      published.repository !== origin || !('version' in published) || published.version !== input.version) {
    throw new Error('Unconfirmed release identity');
  }
  return { plugin, version: input.version, revision: input.revision, repo, origin, inspection };
}

function hasSite(source: Source, repoDir: string): boolean {
  const nested = source.inspection.files.some(item => item.path === 'site/deploy.config.json');
  const config = local(repoDir, nested ? 'site/deploy.config.json' : 'deploy.config.json');
  return 'configured' in config && config.configured === true &&
    'repository' in config && config.repository === source.origin &&
    'pluginName' in config && config.pluginName === source.plugin &&
    'cloudflare' in config && object(config.cloudflare) && 'customDomain' in config.cloudflare &&
    config.cloudflare.customDomain === `${source.plugin}.helms.ai`;
}

function matchesRevision(value: unknown, revision: string): boolean {
  return typeof value === 'string' && /^[a-f0-9]{7,40}$/.test(value) && revision.startsWith(value);
}

function siteEvidence(source: Source, target: 'site' | 'docs', read: (file: Artifact) => object): ReleaseEvidence {
  const current = read('version.json');
  if (!('name' in current) || !('version' in current) || !('commit' in current)) {
    return { target, status: 'unknown', evidence: 'version.json lacks release identity.' };
  }
  if (current.name !== source.plugin || current.version !== source.version || !matchesRevision(current.commit, source.revision)) {
    return { target, status: 'failed', evidence: 'Live site identity, version or commit differs from the requested release.' };
  }
  if (target === 'docs') {
    const docs = read('docs.json');
    if (!('pluginName' in docs) || !('version' in docs) || !('conceptCount' in docs)) {
      return { target, status: 'unknown', evidence: 'Missing documentation identity or concept count.' };
    }
    if (docs.pluginName !== source.plugin || docs.version !== `v${source.version}` ||
        typeof docs.conceptCount !== 'number' || !Number.isSafeInteger(docs.conceptCount) || docs.conceptCount < 1) {
      return { target, status: 'failed', evidence: 'Published documentation is empty or has a different release identity.' };
    }
  }
  const artifact = target === 'docs' ? 'docs.json and version.json' : 'version.json';
  return { target, status: 'verified', evidence: `${source.plugin}.helms.ai ${artifact} match v${source.version} at ${current.commit}.` };
}

function marketplace(source: Source, ports: EvidencePorts): ReleaseEvidence {
  const target = 'marketplace';
  const head = parse(ports.github('repos/Helms-AI/marketplace/commits/main'));
  if (!('sha' in head) || typeof head.sha !== 'string' || !/^[a-f0-9]{40}$/.test(head.sha)) {
    return { target, status: 'unknown', evidence: 'No immutable marketplace revision.' };
  }
  const ref = head.sha;
  const content = (file: string): string => ports.github(`repos/Helms-AI/marketplace/contents/${file}?ref=${ref}`);
  const folder = `plugins/${source.plugin}`;
  const catalog = parse(content('.claude-plugin/marketplace.json'));
  if (!('plugins' in catalog) || !Array.isArray(catalog.plugins)) {
    return { target, status: 'unknown', evidence: 'Missing marketplace catalog.' };
  }
  const entries: unknown[] = catalog.plugins.filter((item: unknown) => object(item) && 'name' in item && item.name === source.plugin);
  const entry = entries[0];
  if (!entry) return { target, status: 'pending', evidence: 'The catalog has no entry for this plugin yet.' };
  if (entries.length !== 1 || !object(entry) || !('source' in entry) || entry.source !== `./${folder}`) {
    return { target, status: 'failed', evidence: 'Catalog source does not uniquely identify the expected package.' };
  }
  const manifest = parse(content(`${folder}/.claude-plugin/plugin.json`));
  const marker = /^v(\d+\.\d+\.\d+) ([0-9a-f]{7,40})$/.exec(content(`${folder}/.vendored-from`).trim());
  if (!marker || !('name' in manifest) || !('version' in manifest) || !('repository' in manifest)) {
    return { target, status: 'unknown', evidence: 'Incomplete marketplace manifest or provenance marker.' };
  }
  if (manifest.name !== source.plugin || manifest.repository !== source.origin ||
      manifest.version !== source.version || marker[1] !== source.version || !matchesRevision(marker[2], source.revision) ||
      ('version' in entry && entry.version !== source.version)) {
    return { target, status: 'failed', evidence: 'Marketplace package, catalog or provenance differs from the requested release.' };
  }
  return { target, status: 'verified', evidence: `Marketplace ${ref} contains ${folder} v${source.version} from ${marker[2]}.` };
}

const workflow = /^\.github\/workflows\/(ci|deploy-site|vendor)\.ya?ml$/;

function workflows(source: Source, ports: EvidencePorts): ReleaseEvidence {
  const target = 'workflows';
  const expected = source.inspection.files.map(item => item.path).filter(path => workflow.test(path));
  if (!expected.length) return { target, status: 'unknown', evidence: 'No recognized source workflows.' };
  const data = parse(ports.github(`${source.repo}/actions/runs?event=push&branch=main&head_sha=${source.revision}&per_page=100`));
  if (!('workflow_runs' in data) || !Array.isArray(data.workflow_runs)) throw new Error('Missing workflow evidence');
  const runs: readonly unknown[] = data.workflow_runs;
  const pending: string[] = [];
  for (const path of expected) {
    const run = runs.find(item => object(item) && 'path' in item && item.path === path &&
      'head_sha' in item && item.head_sha === source.revision && 'event' in item && item.event === 'push' &&
      'head_branch' in item && item.head_branch === 'main');
    if (!object(run) || !('status' in run) || run.status !== 'completed') {
      pending.push(path);
    } else if (!('conclusion' in run) || run.conclusion !== 'success') {
      return { target, status: 'failed', evidence: `${path} did not succeed at the requested revision.` };
    }
  }
  return pending.length
    ? { target, status: 'pending', evidence: `Awaiting main push evidence for ${pending.join(', ')}.` }
    : { target, status: 'verified', evidence: `Successful main push runs at ${source.revision} for ${expected.join(', ')}.` };
}

function defaults(inspection: InspectionResult): string[] {
  const { site, docs, vendor } = inspection.capabilities;
  const targets: string[] = [];
  if (site) targets.push('site');
  if (site && docs) targets.push('docs');
  if (vendor || inspection.files.some(item => item.path === 'vendor.json')) targets.push('marketplace');
  if (inspection.files.some(item => workflow.test(item.path))) targets.push('workflows');
  return targets.length ? targets : ['workflows'];
}

export function verifyRelease(input: VerifyRequest, ports: EvidencePorts = live): VerifyReport {
  const { version, revision } = input;
  if (!isValidSemver(version) || version.trim() !== version || !/^[a-f0-9]{40}$/.test(revision) ||
      (input.targets !== undefined && (!Array.isArray(input.targets) || !input.targets.length || new Set(input.targets).size !== input.targets.length ||
        input.targets.some((item: unknown) => typeof item !== 'string' || !item.trim())))) {
    throw new TypeError('Expected X.Y.Z, a full lowercase commit SHA and unique nonempty target names.');
  }
  const inspection = inspectPlugin(input);
  const targets = input.targets ?? defaults(inspection);
  let source: Source | undefined;
  const supported = new Set(['site', 'docs', 'marketplace', 'workflows']);
  if (targets.some(target => supported.has(target))) {
    try {
      source = sourceFor(input, inspection, ports);
    } catch {
      // An untrusted checkout or unavailable public metadata cannot prove a release.
    }
  }
  const cache = new Map<Artifact, object>();
  const results = targets.map((target): ReleaseEvidence => {
    if (!supported.has(target)) return { target, status: 'unknown', evidence: 'Unsupported publication target.' };
    if (!source) return { target, status: 'unknown', evidence: 'No verified public Helms-AI source repository.' };
    const verified = source;
    try {
      switch (target) {
        case 'marketplace': return marketplace(verified, ports);
        case 'workflows': return workflows(verified, ports);
        case 'site':
        case 'docs': {
          if (!hasSite(verified, input.repoDir)) return { target, status: 'unknown', evidence: 'Unrecognized site configuration.' };
          return siteEvidence(verified, target, file => {
            const previous = cache.get(file);
            if (previous) return previous;
            const value = parse(ports.https(`https://${verified.plugin}.helms.ai/${file}`));
            cache.set(file, value);
            return value;
          });
        }
        default: return { target, status: 'unknown', evidence: 'Unsupported publication target.' };
      }
    } catch {
      return { target, status: 'unknown', evidence: 'Could not read complete public release evidence for this target.' };
    }
  });
  return { ok: results.every(item => item.status === 'verified'), version, revision, results };
}
