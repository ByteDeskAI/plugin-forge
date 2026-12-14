// @ts-check
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { planAdoption } from '../lib/lifecycle/adoption.mts';
import { checkPlugin } from '../lib/lifecycle/check.mts';
import {
  MARKETPLACE, describeLegacyNames, isMarketplaceTextPath, legacyNameFinding, rewriteLegacyNames, scanLegacyNames,
} from '../lib/lifecycle/marketplace.mts';
import { applyChanges, planChanges } from '../lib/lifecycle/plan.mts';
import { rollbackPlugin } from '../lib/lifecycle/recovery.mts';
import { fileTransaction } from '../lib/lifecycle/transaction.mts';
import { DEFAULT_MARKETPLACE, DEFAULT_MARKETPLACE_ALIAS } from '../lib/marketplace.mjs';
import { initPlugin } from '../lib/scaffold.mjs';

const old = 'ryanhelms';
const preserved = [
  'Uses `@ryanhelms/ui` and @ryanhelms/tokens from https://github.com/ryanhelms/demo.',
  'Rules come from ryanhelms/rulebook-global-hub. Run scripts/sync-ryanhelms-deps.mjs.',
  'Mail ryan@ryanhelms.dev or ask @ryanhelms. The scope is "@ryanhelms".',
].join('\n') + '\n';

/** @param {string} repo @param {...string} args @returns {string} */
function git(repo, ...args) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Test',
    '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgSign=false', ...args], {
    cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: repo, GIT_CONFIG_NOSYSTEM: '1' },
  });
}

/** @param {string} repo @param {string} file @param {string} text @returns {void} */
function write(repo, file, text) {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
}

/** @param {string} repo @param {string} file @returns {string} */
const read = (repo, file) => fs.readFileSync(path.join(repo, file), 'utf8');

const sources = {
  'README.md': `claude plugin install demo@${old}\nThen enable \`demo@${old}\` in /plugins.\n${preserved}`,
  'plugin.site.json': JSON.stringify({
    marketplace: 'Helms-AI/marketplace', marketplaceAlias: old,
    harnesses: [{ id: 'codex', command: 'codex plugin add demo', harnessPrompt: 'Add demo.', note: `Enable demo@${old} in /plugins.` }],
  }, null, 2) + '\n',
  'deploy.config.json': JSON.stringify({
    configured: true, marketplaceAlias: old, orgDeps: { scope: '@ryanhelms', registry: 'https://example.org' },
    rulebook: { remote: 'https://github.com/ryanhelms/rulebook-global-hub.git' },
  }, null, 2) + '\n',
  'command-examples.json': `{"claude plugin install demo@${old}": "Install Demo from the ${old} catalog."}\n`,
  'docs/index.md': `---\nokf_version: "0.2"\n---\nInstall \`<plugin-name>@${old}\`.\n`,
  'docs/getting-started/installation.md': `# Install\n\ncodex plugin add demo@${old}\n`,
  'skills/demo/SKILL.md': `Keep the \`@${old}\` suffix.\n`,
};
const skippedFiles = [
  'CHANGELOG.md', 'docs/CHANGELOG.md', 'docs/log.md', 'docs/node_modules/pkg/README.md', 'docs/.cache/note.md',
  'docs/image.png', 'skills/rule-hub--plugin/SKILL.md', '.rules/hub/global/plugin.md', '.claude/rules/hub/plugin.md',
  '.agents/rules/plugin.md', '.claude/skills/rule-plugin/SKILL.md', 'src/notes.md',
];

/** @param {import('node:test').TestContext} t @param {boolean} [adopt] @returns {string} */
function oldScaffold(t, adopt = true) {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'forge-marketplace-')));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  write(repo, '.claude-plugin/plugin.json', '{"name":"demo","version":"1.0.0"}');
  write(repo, 'package.json', '{"version":"1.0.0","dependencies":{"@ryanhelms/ui":"^1.0.0"}}');
  for (const [file, text] of Object.entries(sources)) write(repo, file, text);
  for (const file of skippedFiles) write(repo, file, `Enable demo@${old} here.\n`);
  if (adopt) {
    fileTransaction.apply(repo, planAdoption(repo));
    git(repo, 'init', '--quiet');
    git(repo, 'add', '.');
    git(repo, 'commit', '--quiet', '-m', 'test: old scaffold');
  }
  return repo;
}

/** @param {readonly import('../lib/lifecycle/plan.mts').PlanFinding[]} findings @param {string} [severity] @returns {(string | undefined)[]} */
function flagged(findings, severity) {
  return findings.filter(item => item.code === legacyNameFinding && item.file && (!severity || item.severity === severity))
    .map(item => item.file).sort();
}

test('one descriptor names the marketplace for scaffolds and migrations', () => {
  assert.deepEqual(MARKETPLACE, { repository: 'Helms-AI/marketplace', name: 'helms-ai', legacyNames: [old] });
  assert.equal(DEFAULT_MARKETPLACE, MARKETPLACE.repository);
  assert.equal(DEFAULT_MARKETPLACE_ALIAS, MARKETPLACE.name);
  assert.equal(legacyNameFinding, 'marketplace.legacy-name');
});

test('the rewrite replaces only legacy install suffixes, aliases and catalog text', () => {
  const cases = [
    [`claude plugin install demo-tool@${old}`, 'claude plugin install demo-tool@helms-ai'],
    [`Enable my.plugin@${old}.`, 'Enable my.plugin@helms-ai.'],
    [`<plugin-name>@${old} and \${slug}@${old}`, '<plugin-name>@helms-ai and ${slug}@helms-ai'],
    [`the \`@${old}\` suffix`, 'the `@helms-ai` suffix'],
    [`{ "marketplaceAlias" : "${old}" }`, '{ "marketplaceAlias" : "helms-ai" }'],
    [`from the ${old} catalog, a ${old} marketplace plugin`, 'from the helms-ai catalog, a helms-ai marketplace plugin'],
  ];
  for (const [before, after] of cases) assert.equal(rewriteLegacyNames(before ?? '').after, after);
  const kept = rewriteLegacyNames(preserved + 'npm:demo@ryanhelms/ui demo@ryanhelms-next "marketplaceAlias": "team"\n');
  assert.equal(kept.count, 0);
  assert.deepEqual(kept.lines, []);
  assert.equal(kept.after.startsWith(preserved), true);

  const result = rewriteLegacyNames(`a@${old}\nplain\nb@${old} c@${old}\n`);
  assert.deepEqual({ count: result.count, lines: result.lines }, { count: 3, lines: [1, 3] });
  assert.equal(rewriteLegacyNames(result.after).count, 0);
  assert.equal(describeLegacyNames(result), '3 legacy marketplace names on lines 1, 3');
  assert.equal(describeLegacyNames(rewriteLegacyNames(`a@${old}`)), '1 legacy marketplace name on line 1');
  assert.match(describeLegacyNames(rewriteLegacyNames(`a@${old}\n`.repeat(21))), /lines 1, .* 20, …$/);

  const custom = { repository: 'acme/catalog', name: 'acme', legacyNames: ['a.b', 'old'] };
  assert.equal(rewriteLegacyNames('x@a.b x@axb x@old', custom).after, 'x@acme x@axb x@acme');
  assert.equal(rewriteLegacyNames(`x@${old}`, { ...custom, legacyNames: [] }).count, 0);
});

test('only Forge-relevant text paths qualify for the scan and the repair', () => {
  for (const file of ['README.md', 'site/README.md', 'site/plugin.site.json', 'deploy.config.json', '.codex-plugin/plugin.json',
    'docs/a/b.md', 'skills/demo/SKILL.md', 'commands/run.md', 'agents/helper.yaml', 'docs/data.json']) {
    assert.equal(isMarketplaceTextPath(file), true, file);
  }
  for (const file of [...skippedFiles, 'AGENTS.md', 'package.json', 'site/src/App.tsx', 'docs', 'docs//a.md', 'docs/a.mjs',
    'docs/1/2/3/4/5/6/deep.md', 'skills/dist/a.md']) {
    assert.equal(isMarketplaceTextPath(file), false, file);
  }
});

test('a fresh scaffold contains no legacy marketplace name', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-marketplace-init-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(initPlugin({ targetDir: dir, name: 'demo-tool', description: 'Demo plugin.', withSite: true, withRulebook: false }).ok, true);
  assert.deepEqual(scanLegacyNames(dir), []);
  assert.deepEqual(flagged(checkPlugin({ repoDir: dir }).findings), []);
  assert.equal(JSON.parse(read(dir, 'site/deploy.config.json')).marketplaceAlias, 'helms-ai');
  assert.equal(JSON.parse(read(dir, 'site/plugin.site.json')).marketplaceAlias, 'helms-ai');
  assert.match(read(dir, 'README.md'), /claude plugin install demo-tool@helms-ai/);
  // Check every generated text file, not only the scanned ones. Package scopes and file names may remain.
  const suffix = /[\w.>}`-]@ryanhelms(?![\w/-])|"marketplaceAlias":\s*"ryanhelms"|ryanhelms (?:catalog|marketplace)/;
  /** @param {string} current @returns {void} */
  const visit = current => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) visit(target);
      else if (entry.isFile()) assert.doesNotMatch(fs.readFileSync(target, 'utf8'), suffix, path.relative(dir, target));
    }
  };
  visit(dir);
});

test('check reports each file with a legacy name and skips history, projections, scopes and owners', t => {
  const repo = oldScaffold(t);
  const expected = Object.keys(sources).sort();
  const report = checkPlugin({ repoDir: repo });
  assert.deepEqual(flagged(report.findings, 'warn'), expected);
  assert.equal(report.ok, true);
  assert.equal(checkPlugin({ repoDir: repo, failOn: 'warn' }).ok, false);
  const readme = report.findings.find(item => item.code === legacyNameFinding && item.file === 'README.md');
  assert.equal(readme?.message, 'Found 2 legacy marketplace names on lines 1, 2. The marketplace name is helms-ai.');
  assert.match(readme?.remediation ?? '', /^Preview forge_repair with finding marketplace\.legacy-name/);
  assert.ok(!JSON.stringify(report).includes('demo@'));
  assert.deepEqual(scanLegacyNames(repo).map(match => match.file), expected);

  const unmanaged = oldScaffold(t, false);
  const advisory = checkPlugin({ repoDir: unmanaged });
  assert.deepEqual(flagged(advisory.findings, 'warn'), expected);
  assert.match(advisory.findings.find(item => item.code === legacyNameFinding)?.remediation ?? '', /^Adopt the plugin, then preview/);
  assert.equal(planChanges({ repoDir: unmanaged, intent: 'repair', findingCodes: [legacyNameFinding] }).ok, false);
});

test('the scan ignores links, binary files and missing directories', t => {
  const repo = oldScaffold(t, false);
  fs.rmSync(path.join(repo, 'README.md'));
  fs.symlinkSync(path.join(repo, 'docs/getting-started/installation.md'), path.join(repo, 'README.md'));
  fs.symlinkSync(path.join(repo, 'docs'), path.join(repo, 'commands'));
  fs.symlinkSync(path.join(repo, 'docs/getting-started'), path.join(repo, 'skills/linked'));
  fs.writeFileSync(path.join(repo, 'docs/binary.md'), Buffer.from([0xff, 0xfe, ...Buffer.from(`demo@${old}`)]));
  const found = scanLegacyNames(repo).map(match => match.file);
  assert.deepEqual(found, Object.keys(sources).filter(file => file !== 'README.md').sort());
  assert.deepEqual(scanLegacyNames(path.join(repo, 'missing')), []);
  assert.deepEqual(scanLegacyNames(' '), []);
  assert.deepEqual(scanLegacyNames(path.join(repo, 'README.md')), []);
});

test('upgrade rewrites unedited shared files and reports edited, unrecorded and plugin-owned files', t => {
  const repo = oldScaffold(t);
  const edited = read(repo, 'deploy.config.json').replace('"configured": true', '"configured": true,\n  "local": "keep"');
  write(repo, 'deploy.config.json', edited);
  git(repo, 'commit', '--quiet', '-am', 'test: local edit');
  const before = Object.fromEntries(Object.keys(sources).map(file => [file, read(repo, file)]));

  const plan = planChanges({ repoDir: repo, intent: 'upgrade' });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.changes.map(item => item.path), ['plugin.site.json', '.forge/baseline.json', '.forge/migrations.json']);
  assert.deepEqual(flagged(plan.findings, 'info'), ['plugin.site.json']);
  assert.deepEqual(flagged(plan.findings, 'warn'), Object.keys(sources).filter(file => file !== 'plugin.site.json').sort());
  const local = plan.findings.find(item => item.code === legacyNameFinding && item.file === 'deploy.config.json');
  assert.match(local?.message ?? '', /Preserved because the file has local changes or no recorded owner\.$/);
  assert.match(plan.findings.find(item => item.file === 'docs/index.md' && item.code === legacyNameFinding)?.message ?? '', /plugin ownership/);
  // A preview writes nothing.
  for (const file of Object.keys(sources)) assert.equal(read(repo, file), before[file]);
  assert.ok(!checkPlugin({ repoDir: repo }).findings.some(item => item.code === 'upgrade.conflict'));

  applyChanges({ repoDir: repo, intent: 'upgrade', planDigest: plan.planDigest, approval: 'apply' });
  assert.equal(read(repo, 'plugin.site.json'), before['plugin.site.json']?.replaceAll(old, 'helms-ai'));
  assert.equal(read(repo, 'deploy.config.json'), edited);
  assert.equal(read(repo, 'README.md'), before['README.md']);
  assert.deepEqual(JSON.parse(read(repo, '.forge/migrations.json')).applied, [legacyNameFinding]);
  assert.deepEqual(planChanges({ repoDir: repo, intent: 'upgrade' }).changes, []);
});

test('a targeted repair shows each change, rewrites only the name, and changes nothing on a second run', t => {
  const repo = oldScaffold(t);
  const edited = read(repo, 'deploy.config.json').replace('"configured": true', '"configured": true,\n  "local": "keep"');
  write(repo, 'deploy.config.json', edited);
  git(repo, 'commit', '--quiet', '-am', 'test: local edit');
  const request = { repoDir: repo, intent: /** @type {const} */ ('repair'), findingCodes: [legacyNameFinding] };
  const fixed = Object.keys(sources).filter(file => file !== 'docs/index.md').sort();

  const plan = planChanges(request);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.changes.map(item => item.path).sort(), ['.forge/baseline.json', '.forge/migrations.json', ...fixed].sort());
  assert.deepEqual(flagged(plan.findings, 'info'), fixed);
  assert.deepEqual(flagged(plan.findings, 'warn'), ['docs/index.md']);
  assert.equal(plan.findings.find(item => item.file === 'README.md')?.message,
    'Replace 2 legacy marketplace names on lines 1, 2 with helms-ai.');
  // The targeted repair leaves other findings and migrations out of scope.
  assert.ok(plan.findings.every(item => item.code === legacyNameFinding));
  assert.equal(read(repo, 'README.md'), sources['README.md']);

  const result = applyChanges({ ...request, planDigest: plan.planDigest, approval: 'apply' });
  assert.deepEqual([...result.changedFiles].sort(), plan.changes.map(item => item.path).sort());
  assert.equal(read(repo, 'README.md'), `claude plugin install demo@helms-ai\nThen enable \`demo@helms-ai\` in /plugins.\n${preserved}`);
  assert.equal(read(repo, 'deploy.config.json'), edited.replace(`"marketplaceAlias": "${old}"`, '"marketplaceAlias": "helms-ai"'));
  assert.deepEqual(JSON.parse(read(repo, 'deploy.config.json')).orgDeps, { scope: '@ryanhelms', registry: 'https://example.org' });
  assert.equal(read(repo, 'command-examples.json'), '{"claude plugin install demo@helms-ai": "Install Demo from the helms-ai catalog."}\n');
  assert.equal(read(repo, 'skills/demo/SKILL.md'), 'Keep the `@helms-ai` suffix.\n');
  assert.equal(read(repo, 'docs/index.md'), sources['docs/index.md']);
  assert.match(read(repo, 'package.json'), /@ryanhelms\/ui/);
  for (const file of skippedFiles) assert.equal(read(repo, file), `Enable demo@${old} here.\n`, file);

  const again = planChanges(request);
  assert.equal(again.ok, true);
  assert.deepEqual(again.changes, []);
  assert.deepEqual(flagged(checkPlugin({ repoDir: repo }).findings), ['docs/index.md']);

  // The receipt restores every rewritten file, including those without a recorded owner.
  const preview = rollbackPlugin({ repoDir: repo, apply: false });
  assert.equal(preview.ok, true);
  assert.ok(preview.changes.some(item => item.path === 'README.md'));
  assert.equal(rollbackPlugin({ repoDir: repo, apply: true, digest: preview.planDigest ?? '' }).ok, true);
  assert.equal(read(repo, 'README.md'), sources['README.md']);
  assert.equal(read(repo, 'deploy.config.json'), edited);
});

test('exclusions and ownership overrides keep a file out of the rewrite', t => {
  const repo = oldScaffold(t);
  const policy = { schemaVersion: 1, unknown: 'preserve', owners: { 'deploy.config.json': 'template' }, excluded: ['plugin.site.json'] };
  write(repo, '.forge/policy.json', JSON.stringify(policy));
  git(repo, 'commit', '--quiet', '-am', 'test: policy');
  const plan = planChanges({ repoDir: repo, intent: 'repair', findingCodes: [legacyNameFinding] });
  assert.equal(plan.ok, true);
  assert.ok(!plan.changes.some(item => item.path === 'plugin.site.json' || item.path === 'deploy.config.json'));
  assert.ok(!flagged(plan.findings).includes('plugin.site.json'));
  assert.match(plan.findings.find(item => item.file === 'deploy.config.json')?.message ?? '', /Preserved under template ownership\.$/);
  assert.ok(!flagged(checkPlugin({ repoDir: repo }).findings).includes('plugin.site.json'));
  applyChanges({ repoDir: repo, intent: 'repair', findingCodes: [legacyNameFinding], planDigest: plan.planDigest, approval: 'apply' });
  assert.equal(read(repo, 'plugin.site.json'), sources['plugin.site.json']);
  assert.equal(read(repo, 'deploy.config.json'), sources['deploy.config.json']);
  assert.match(read(repo, 'README.md'), /demo@helms-ai/);
  // A repair for another finding leaves marketplace names alone.
  assert.deepEqual(planChanges({ repoDir: repo, intent: 'repair', findingCodes: ['version.mismatch'] }).changes, []);
});

test('the name rewrite combines with the catalog owner migration in one upgrade', t => {
  const repo = oldScaffold(t, false);
  write(repo, 'plugin.site.json', `{"marketplace":"${old}/marketplace","marketplaceAlias":"${old}"}`);
  fileTransaction.apply(repo, planAdoption(repo));
  const plan = planChanges({ repoDir: repo, intent: 'upgrade' });
  assert.equal(plan.ok, true);
  applyChanges({ repoDir: repo, intent: 'upgrade', planDigest: plan.planDigest, approval: 'apply' });
  assert.deepEqual(JSON.parse(read(repo, 'plugin.site.json')), { marketplace: 'Helms-AI/marketplace', marketplaceAlias: 'helms-ai' });
  assert.deepEqual(JSON.parse(read(repo, '.forge/migrations.json')).applied, ['003-marketplace-owner', legacyNameFinding]);
  assert.equal(read(repo, 'deploy.config.json'), sources['deploy.config.json'].replace(`"marketplaceAlias": "${old}"`, '"marketplaceAlias": "helms-ai"'));
});
