// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { planAdoption, readAdoption } from '../lib/lifecycle/adoption.mts';
import { diffPlugin } from '../lib/lifecycle/drift.mts';
import { applyChanges, planChanges } from '../lib/lifecycle/plan.mts';
import { fileTransaction } from '../lib/lifecycle/transaction.mts';
import { readVersionState } from '../lib/lifecycle/version.mts';

/** @param {string} repo @param {string} file @param {string} content @returns {void} */
function put(repo, file, content) {
  const target = path.join(repo, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

/** @param {import('node:test').TestContext} t @returns {string} */
function fixture(t) {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-release-'));
  t.after(() => fs.rmSync(repoDir, { recursive: true, force: true }));
  put(repoDir, '.claude-plugin/plugin.json', '{"name":"demo","version":"1.8.9"}');
  return repoDir;
}

/** @param {string} repoDir @returns {import('../lib/lifecycle/plan.mts').PlanRequest} */
function release(repoDir) {
  return { repoDir, intent: 'prepare-release', version: 'minor', note: 'Support coordinated updates.' };
}

test('reviewed release aligns site, npm locks, adopted files and a single dated log section', t => {
  const repoDir = fixture(t);
  const today = new Date().toISOString().slice(0, 10);
  const pkg = '{"name":"demo","version":"1.8.9"}';
  const lock = '{"lockfileVersion":3,"version":"1.8.9","packages":{"":{"version":"1.8.9"},"node_modules/lib":{"version":"3.1.2"}}}';
  for (const dir of ['', 'site/']) {
    put(repoDir, dir + 'package.json', pkg);
    put(repoDir, dir + 'package-lock.json', lock);
  }
  put(repoDir, '.cursor-plugin/plugin.json', pkg);
  put(repoDir, '.codex-plugin/plugin.json', pkg);
  put(repoDir, 'site/plugin.site.json', '{"name":"demo","version":"1.8.9","custom":"user field","releases":[{"version":"1.8.9","summary":"Previous."}]}');
  put(repoDir, 'docs/index.md', '---\nokf_version: "0.2"\n---\n');
  put(repoDir, 'docs/log.md', `# Documentation Log\n\n## ${today}\n\n- Existing note.\n`);
  put(repoDir, 'CHANGELOG.md', '# Changelog\r\n\r\n## [Unreleased]\r\n\r\n- Keep for later.\r\n\r\n## [1.8.9]\r\n');
  fileTransaction.apply(repoDir, planAdoption(repoDir));

  const request = release(repoDir);
  const plan = planChanges(request);
  assert.ok(plan.ok, plan.conflicts.join(', '));
  assert.deepEqual(planChanges(request), plan);
  assert.ok(!JSON.stringify(plan).includes('user field'));
  assert.equal(fs.readFileSync(path.join(repoDir, 'package.json'), 'utf8'), pkg);
  const response = applyChanges({ ...request, approval: 'apply', planDigest: plan.planDigest });
  assert.deepEqual(response.changedFiles, plan.changes.map(c => c.path));
  assert.deepEqual(readVersionState(repoDir).uniqueVersions, ['1.9.0']);
  assert.equal(readAdoption(repoDir)?.manifest.version, '1.9.0');
  assert.deepEqual(readAdoption(repoDir)?.migrations.applied, []);
  assert.equal(diffPlugin({ repoDir }).state, 'clean');
  const site = fs.readFileSync(path.join(repoDir, 'site/plugin.site.json'), 'utf8');
  assert.match(site, /"custom": "user field"/);
  assert.match(site, /"summary": "Support coordinated updates\."/);
  assert.match(site, /"summary": "Previous\."/);
  assert.match(fs.readFileSync(path.join(repoDir, '.cursor-plugin/plugin.json'), 'utf8'), /"version": "1.9.0"/);
  assert.match(fs.readFileSync(path.join(repoDir, 'site/package-lock.json'), 'utf8'), /"version": "3.1.2"/);
  const log = fs.readFileSync(path.join(repoDir, 'docs/log.md'), 'utf8');
  assert.equal(log.split('## ' + today).length, 2);
  assert.match(log, /\[Version 1\.9\.0\]\(index\.md\).*\n\n- Existing note\./);
  const changelog = fs.readFileSync(path.join(repoDir, 'CHANGELOG.md'), 'utf8');
  assert.match(changelog, /Keep for later\.\r\n\r\n## 1\.9\.0 .+\r\n\r\n- Support coordinated updates\.\r\n\r\n## \[1\.8\.9\]/);
});

test('a root-scoped release preserves custom site fields and reports absent documentation', t => {
  const repoDir = fixture(t);
  fs.renameSync(path.join(repoDir, '.claude-plugin/plugin.json'), path.join(repoDir, 'plugin.json'));
  put(repoDir, 'plugin.site.json', '{"name":"demo","version":"1.8.9","banner":"keep"}');
  const request = { ...release(repoDir), version: 'v2.0.0' };
  const plan = planChanges(request);
  assert.ok(plan.ok, plan.conflicts.join(', '));
  assert.ok(plan.findings.some(item => item.code === 'release.docs.absent'));
  applyChanges({ ...request, planDigest: plan.planDigest, approval: 'apply' });
  assert.equal(fs.existsSync(path.join(repoDir, 'docs')), false);
  assert.match(fs.readFileSync(path.join(repoDir, 'plugin.json'), 'utf8'), /"version": "2.0.0"/);
  assert.match(fs.readFileSync(path.join(repoDir, 'plugin.site.json'), 'utf8'), /"banner": "keep"/);
  assert.match(fs.readFileSync(path.join(repoDir, 'CHANGELOG.md'), 'utf8'), /## 2\.0\.0/);
});

test('incompatible versions, linked inputs, duplicate entries and unsupported layouts have no partial plan', t => {
  const repoDir = fixture(t);
  const request = release(repoDir);
  for (const version of ['1.8.9', '1.8.8', '1.7.99', 'bad']) {
    assert.equal(planChanges({ ...request, version }).ok, false);
  }
  fs.symlinkSync('.claude-plugin/plugin.json', path.join(repoDir, 'CHANGELOG.md'));
  assert.equal(planChanges(request).ok, false);
  fs.unlinkSync(path.join(repoDir, 'CHANGELOG.md'));
  for (const content of ['# Changelog\n\n## 1.9.0\n', 'custom header']) {
    put(repoDir, 'CHANGELOG.md', content);
    assert.deepEqual(planChanges(request).changes, []);
  }
  put(repoDir, 'CHANGELOG.md', '# Changelog\n');
  put(repoDir, 'docs/log.md', '# Documentation Log\n\n## custom\n');
  assert.equal(planChanges(request).ok, false);
  put(repoDir, 'docs/log.md', '# Documentation Log\n');
  put(repoDir, 'site/deploy.config.json', '{"pluginPath":"plugins/other"}');
  assert.equal(planChanges(request).ok, false);
  assert.equal(readVersionState(repoDir).primaryVersion, '1.8.9');
});

test('ownership exclusions and plugin locks stop the complete release', t => {
  const repoDir = fixture(t);
  fileTransaction.apply(repoDir, planAdoption(repoDir));
  const manifest = '.claude-plugin/plugin.json';
  for (const policy of [{ owners: {}, excluded: [manifest] }, { owners: { [manifest]: 'plugin' }, excluded: [] }]) {
    put(repoDir, '.forge/policy.json', JSON.stringify({ schemaVersion: 1, unknown: 'preserve', ...policy }));
    const plan = planChanges(release(repoDir));
    assert.equal(plan.ok, false);
    assert.deepEqual(plan.changes, []);
    assert.ok(plan.conflicts.some(c => c.includes('ownership')));
  }
});

test('a stale approval or late write failure leaves all originals intact', t => {
  const repoDir = fixture(t);
  const request = release(repoDir);
  put(repoDir, 'docs/index.md', '---\nokf_version: "0.2"\n---\n');
  const initial = planChanges(request);
  put(repoDir, 'CHANGELOG.md', '# Changelog\n\nAuthored after preview.\n');
  assert.throws(() => applyChanges({ ...request, approval: 'apply', planDigest: initial.planDigest }), { code: 'STALE_PLAN' });
  const plan = planChanges(request);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (/** @type {fs.PathLike} */ from, /** @type {fs.PathLike} */ to) => {
    if (String(to).endsWith('docs/log.md')) throw new Error('Injected write failure');
    rename(from, to);
  });
  assert.throws(() => applyChanges({ ...request, approval: 'apply', planDigest: plan.planDigest }), { code: 'CONFLICT' });
  assert.deepEqual(planChanges(request), plan);
  assert.equal(fs.existsSync(path.join(repoDir, 'docs/log.md')), false);
});
