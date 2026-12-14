// Pure document strategies. Workflows, renderer output and package resolution belong to their owning tools.
import { MARKETPLACE } from './marketplace.mts';
import type { PlanFinding } from './plan.mts';

export interface MigrationResult {
  readonly after: string;
  readonly applied: readonly string[];
  readonly findings: readonly PlanFinding[];
}

type MigrationId = '001-rulebook-config' | '002-package-scope' | '003-marketplace-owner'
  | '007-site-config' | '009-site-template' | '010-spi-declarations';

interface DocumentContext {
  readonly file: string;
  readonly applied: Set<MigrationId>;
  readonly findings: PlanFinding[];
}

type Strategy = (document: object, context: DocumentContext) => void;

function object(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function delegate(context: DocumentContext, code: MigrationId, message: string, remediation: string): void {
  context.findings.push({ file: context.file, severity: 'warn', code, message, remediation });
}

const rulebook: Strategy = (config, context) => {
  if (!('version' in config) || config.version === 1 || config.version === 2 || 'hub' in config) {
    delegate(context, '001-rulebook-config', 'Legacy Rulebook configuration requires the Rulebook migrator.',
      'Review subscriptions, run forge_sync_rules with migrate and fetch enabled, then run npm run check:rules.');
  }
};

const legacyPackages = new Set(['tokens', 'ui', 'docs', 'okf', 'mcp-kit'].map(name => `@ryanhelms/${name}`));
const packageSections = new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']);

const dependencies: Strategy = (pkg, context) => {
  for (const [key, section] of Object.entries(pkg)) {
    if (!packageSections.has(key) || !object(section)) continue;
    if (!Object.keys(section).some(name => legacyPackages.has(name))) continue;
    delegate(context, '002-package-scope', 'Legacy shared packages need coordinated import and lockfile changes.',
      'Review @helms-ai equivalents and registry access. Update imports and dependencies together, regenerate the lockfile with the project package manager, then build and test.');
    return;
  }
};

const catalog = MARKETPLACE.repository;
const oldCatalog = 'ryanhelms/marketplace';
const github = 'https://github.com/';

function installer(value: unknown): boolean {
  if (!object(value) || !('id' in value) || !('command' in value) || typeof value.command !== 'string') return false;
  if (value.id === 'claude' && /^\/plugin install [\w.-]+ --marketplace ryanhelms\/marketplace$/.test(value.command)) {
    value.command = value.command.replace(oldCatalog, catalog);
    return true;
  }
  if (value.id === 'codex' && value.command === `codex plugin marketplace add ${github}${oldCatalog}`) {
    value.command = `codex plugin marketplace add ${github}${catalog}`;
    return true;
  }
  return false;
}

const marketplace: Strategy = (doc, context) => {
  if ('marketplace' in doc) {
    if (doc.marketplace === oldCatalog || doc.marketplace === github + oldCatalog) {
      doc.marketplace = doc.marketplace.replace(oldCatalog, catalog);
      context.applied.add('003-marketplace-owner');
    } else if (doc.marketplace !== catalog && doc.marketplace !== github + catalog) {
      return;
    }
  }
  if ('harnesses' in doc && Array.isArray(doc.harnesses)) {
    for (const row of doc.harnesses) {
      if (installer(row)) context.applied.add('003-marketplace-owner');
    }
  }
};

const deployment: Strategy = (doc, context) => {
  if ('orgDeps' in doc && object(doc.orgDeps) && 'scope' in doc.orgDeps && doc.orgDeps.scope === '@ryanhelms') {
    if ('registry' in doc.orgDeps && doc.orgDeps.registry === 'https://npm.pkg.github.com') {
      doc.orgDeps.scope = '@helms-ai';
      context.applied.add('007-site-config');
    } else {
      delegate(context, '002-package-scope', 'Legacy package scope with an unrecognized registry.',
        'Verify the package registry and dependency migration before updating orgDeps.scope.');
    }
  }
  if ('docs' in doc && object(doc.docs) && 'format' in doc.docs && doc.docs.format === 'okf-0.2' && !('mounts' in doc.docs)) {
    Object.assign(doc.docs, { mounts: [] });
    context.applied.add('007-site-config');
  }
  if ('rulebook' in doc && object(doc.rulebook) && 'hub' in doc.rulebook &&
      (doc.rulebook.hub === 'plugin-site-rulebook-hub' || doc.rulebook.hub === 'plugin-rulebook-hub')) {
    delegate(context, '001-rulebook-config', 'The site references a legacy Rulebook hub.',
      'Check the subscribed Rulebook remote and packs, align the site configuration, then run forge_validate_deploy.');
  }
};

const template: Strategy = (doc, context) => {
  if (!('harnesses' in doc) || !Array.isArray(doc.harnesses)) return;
  const missingPrompt = doc.harnesses.some((item: unknown) =>
    object(item) && 'command' in item && typeof item.command === 'string' && !('harnessPrompt' in item));
  if (missingPrompt) {
    delegate(context, '009-site-template', 'Some site installer examples lack matching harness requests.',
      'Run npm run sync:design -- --check <site-directory> from plugin-site-template. Review local installer copy and add the missing harnessPrompt entries.');
  }
};

// Only normalize explicit unqualified channel IDs. Never infer features, provider IDs or contract ranges.
function channel(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{1,62}@(?:[1-9]\d*|0\.(?:0|[1-9]\d*))$/.test(value);
}

const declarations: Strategy = (doc, context) => {
  const knownManifest = 'spiVersion' in doc && (doc.spiVersion === '0.1' || doc.spiVersion === '0.2') &&
    'plugin' in doc && typeof doc.plugin === 'string' && 'version' in doc && typeof doc.version === 'string';
  const consumes = 'consumes' in doc ? doc.consumes : undefined;
  if (knownManifest && Array.isArray(consumes) && consumes.length && consumes.every(channel)) {
    Object.assign(doc, { consumes: consumes.map(contract => ({ contract })) });
    context.applied.add('010-spi-declarations');
  }
  const invalid = Object.entries(doc).some(([key, entries]) => {
    if (!['provides', 'consumes', 'subscribes'].includes(key)) return false;
    return !Array.isArray(entries) || entries.some((item: unknown) =>
      !object(item) || !('contract' in item) || typeof item.contract !== 'string' ||
      (key === 'provides' && (!('id' in item) || typeof item.id !== 'string')));
  });
  if (!knownManifest || invalid) {
    delegate(context, '010-spi-declarations', 'Harness SPI declarations require review.',
      'Run harness-spi validate capabilities capabilities.json and verify provider identifiers and supported contracts.');
  }
};

const strategies = new Map<string, readonly Strategy[]>([
  ['.rules/config.json', [rulebook]],
  ['package.json', [dependencies]],
  ['site/package.json', [dependencies]],
  ['plugin.site.json', [marketplace, template]],
  ['site/plugin.site.json', [marketplace, template]],
  ['deploy.config.json', [marketplace, deployment]],
  ['site/deploy.config.json', [marketplace, deployment]],
  ['capabilities.json', [declarations]],
]);

export function migrateDocument(file: string, source: string): MigrationResult {
  const steps = strategies.get(file);
  if (!steps) return { after: source, applied: [], findings: [] };
  let document: unknown;
  try {
    document = JSON.parse(source);
  } catch {
    // Diagnostics must never include source text.
  }
  if (!object(document)) {
    return { after: source, applied: [], findings: [{
      file, code: 'json.invalid', severity: 'error', message: 'Expected a JSON object.',
      remediation: 'Repair this document before retrying the migration.',
    }] };
  }
  const context: DocumentContext = { file, findings: [], applied: new Set() };
  for (const run of steps) run(document, context);
  const after = context.applied.size ? JSON.stringify(document, null, 2) + '\n' : source;
  return { after, applied: [...context.applied], findings: context.findings };
}
