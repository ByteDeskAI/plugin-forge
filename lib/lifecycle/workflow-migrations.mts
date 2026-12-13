import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderDependabotConfig, renderLocalDeployWorkflow } from '../../templates/site/scripts/configure-deploy.mjs';
import { renderCiWorkflow } from './ci.mts';
import type { FileOwner } from './inspect.mts';
import type { PlanFinding } from './plan.mts';

export interface WorkflowResult {
  readonly after: string;
  readonly applied: readonly string[];
  readonly findings: readonly PlanFinding[];
  readonly conflicts: readonly string[];
}

interface Upgrade {
  readonly code: string;
  readonly current: string;
  readonly historical: readonly string[];
  readonly marker: string;
}

// SHA-256 of the complete generated LF text, pluginPath ".". A similar name or
// matching header alone is insufficient evidence for rewriting a workflow.
const deployHashes = {
  site: [
    'dfa9911c3683c07c2b3b2f93b303753570819e285ab33c56ed4115f881e1b5f5', // 20de895
    '711343ffed35b031675aceba8a111032c30823d0d2be93d9393efc320fc53655', // 2d0dae8
    'a3d05ad33fc72814e0b2375fc53d5fac59f1773dafc9248706893444bb706421', // d155449
    'fd327615bb9ca9338b0656c10c7b247447aeb0f95bae1d7433b072efae8a0f4c', // b26b93e
  ],
  '.': [
    'd396e1dfaaec0ece3047cc91b923b3e10f9409ec6c983124a34c75149261a9ec',
    'f8313bf3528c2f84fe5ad2b73038866f9af51e6ebb7f641c21d9edf567cbe1ba',
    '2cbc8adc6d4b95ccc94116cefc9d37460fe096e9988ea9407055e5a0ea233104',
    '936ea15435cc58528f26253d159ae79d3f35ed3a745e4768124a9f3a84bf8f3e',
  ],
};

function hash(source: string): string {
  return createHash('sha256').update(source).digest('hex');
}

function upgradeFor(file: string, repo: string): Upgrade | undefined {
  const hasSite = lstatSync(join(repo, 'site'), { throwIfNoEntry: false })?.isDirectory() &&
    lstatSync(join(repo, 'site/package.json'), { throwIfNoEntry: false })?.isFile() === true;
  const sitePath = hasSite ? 'site' : '.';
  const path = file.replace(/\.yaml$/, '.yml');
  switch (path) {
    case '.github/workflows/deploy-site.yml':
      return {
        code: '004-deploy-workflow',
        current: renderLocalDeployWorkflow({ sitePath }),
        historical: deployHashes[sitePath],
        marker: '# Self-contained local Cloudflare Workers Static Assets deployment workflow.',
      };
    case '.github/workflows/ci.yml':
      return {
        code: '004-deploy-workflow',
        current: renderCiWorkflow({ withSite: Boolean(hasSite) }),
        // ceeeec6 delegated site validation to a shared workflow. A plugin
        // attaching a site may also retain the generated headless CI.
        historical: hasSite ? [
          '5f44fdeddb1c9b5ec776778e17f5e3faaf7c99594aae9e3e688bfc51e110b45a',
          hash(renderCiWorkflow({ withSite: false })),
        ] : [],
        marker: 'name: ci',
      };
    case '.github/dependabot.yml': {
      const hasRootPackageJson = lstatSync(join(repo, 'package.json'), { throwIfNoEntry: false })?.isFile() === true;
      // 20de895 with the generated registry block for the site directory.
      const base = !hasSite ? '005a65de1604740057400111b612fa22f1db3506e2a7405a4f204dc53a7b9404'
        : hasRootPackageJson ? '7e13e78bfdea0b3b124e9c40388985b81eb41027618715d3d31c388746698321'
          : 'c1f21517cf62c381d8a3877b10c9706923394de8a8a115280ff768fc88908baf';
      return {
        code: '005-dependabot',
        current: renderDependabotConfig({ sitePath, hasRootPackageJson }),
        historical: [base],
        marker: 'version: 2',
      };
    }
    case '.githooks/pre-commit':
      return {
        code: '006-pre-commit',
        current: readFileSync(new URL('../../templates/site/.githooks/pre-commit', import.meta.url), 'utf8'),
        historical: [],
        marker: '#!/usr/bin/env sh',
      };
    default:
      return undefined;
  }
}

// Preserve a local YAML preamble and Dependabot schedules only when removing
// those exact edits reconstructs the entire generated base. Reject ambiguous
// edits and changes for which the upstream slot no longer has its base value.
function merge(source: string, upgrade: Upgrade): string | undefined {
  const text = source.replaceAll('\r\n', '\n');
  const start = text.indexOf(upgrade.marker + '\n');
  if (start < 0) return undefined;
  const preamble = text.slice(0, start);
  if (preamble && (upgrade.code === '006-pre-commit' || !/^(?:#[^\n]*\n|\n)+$/.test(preamble))) return undefined;
  let base = text.slice(start);
  if (base === upgrade.current) return source;
  const intervals: string[] = [];
  if (upgrade.code === '005-dependabot') {
    base = base.replace(/^      interval: (daily|weekly|monthly)$/gm, (line: string) => {
      intervals.push(line);
      return '      interval: weekly';
    });
    if (base === upgrade.current) return source;
  }
  if (!upgrade.historical.includes(hash(base))) return undefined;
  let index = 0;
  const upstream = upgrade.current.replace(/^      interval: weekly$/gm, line => intervals[index++] ?? line);
  if (index !== intervals.length) return undefined;
  const result = preamble + upstream;
  return source.includes('\r\n') ? result.replaceAll('\n', '\r\n') : result;
}

export function migrateWorkflow(file: string, source: string, repoDir: string, owner: FileOwner): WorkflowResult {
  const unchanged: WorkflowResult = { after: source, applied: [], findings: [], conflicts: [] };
  if (owner !== 'shared' && owner !== 'forge') return unchanged;
  const upgrade = upgradeFor(file, repoDir);
  if (!upgrade) return unchanged;
  const after = owner === 'forge' && source === '' ? upgrade.current : merge(source, upgrade);
  if (after === source) return unchanged;
  if (after !== undefined) return { ...unchanged, after, applied: [upgrade.code] };
  const message = `Preserved ${file} because its contents differ from known generated versions.`;
  if (owner === 'forge') return { ...unchanged, conflicts: [message] };
  return { ...unchanged, findings: [{
    code: upgrade.code, severity: 'info', file, message,
    remediation: 'Review local customizations before merging upstream changes.',
  }] };
}
