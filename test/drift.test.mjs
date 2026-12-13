// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { planAdoption } from '../lib/lifecycle/adoption.mts';
import { diffPlugin, statusPlugin } from '../lib/lifecycle/drift.mts';
import { fileTransaction } from '../lib/lifecycle/transaction.mts';

/** @param {string} root @param {string} file @param {string} content @returns {void} */
function put(root, file, content) {
  const name = path.join(root, file);
  fs.mkdirSync(path.dirname(name), { recursive: true });
  fs.writeFileSync(name, content);
}

/** @param {string} content @returns {string} */
function hash(content) {
  return createHash('sha256').update(content).digest('hex');
}

/** @param {import('node:test').TestContext} t @param {boolean} [adopt] @returns {string} */
function fixture(t, adopt = true) {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-diff-'));
  t.after(() => fs.rmSync(repoDir, { recursive: true, force: true }));
  put(repoDir, '.claude-plugin/plugin.json', '{"name":"example","version":"1.2.3"}');
  put(repoDir, 'package.json', '{"version":"1.2.3"}');
  put(repoDir, '.githooks/pre-commit', '# local hook');
  if (adopt) fileTransaction.apply(repoDir, planAdoption(repoDir));
  return repoDir;
}

test('unmanaged status is available without creating adoption files or inventing a clean diff', (t) => {
  const repoDir = fixture(t, false);
  const status = statusPlugin({ repoDir });
  assert.ok(status.ok);
  assert.equal(status.adoption, 'unmanaged');
  assert.equal(status.state, 'unknown');
  assert.deepEqual(status.capabilities.harnesses, ['claude']);
  const diff = diffPlugin({ repoDir });
  assert.equal(diff.ok, false);
  assert.equal(diff.state, 'unknown');
  assert.ok(diff.findings.some((f) => f.code === 'adoption.missing' && f.remediation));
  assert.equal(fs.existsSync(path.join(repoDir, '.forge')), false);
});

test('offline comparison identifies stable ownership and byte-level changes without capturing file bodies', (t) => {
  const repoDir = fixture(t);
  const baseline = path.join(repoDir, '.forge/baseline.json');
  const original = fs.readFileSync(baseline, 'utf8');
  assert.equal(statusPlugin({ repoDir }).state, 'clean');
  put(repoDir, 'skills/custom/SKILL.md', '# ignored');
  put(repoDir, '.env', 'excluded');
  assert.equal(diffPlugin({ repoDir }).state, 'clean');
  fs.unlinkSync(path.join(repoDir, '.githooks/pre-commit'));
  const pkg = '{"version":"1.2.3","description":"private content"}';
  const docs = '---\nokf_version: "0.2"\n---\n';
  put(repoDir, 'package.json', pkg);
  put(repoDir, 'docs/index.md', docs);
  const diff = diffPlugin({ repoDir });
  assert.ok(diff.ok);
  assert.equal(diff.state, 'drifted');
  assert.deepEqual(diff.changes, [
    { file: '.githooks/pre-commit', kind: 'removed', owner: 'shared', before: hash('# local hook'), after: null },
    { file: 'docs/index.md', kind: 'added', owner: 'plugin', before: null, after: hash(docs) },
    { file: 'package.json', kind: 'changed', owner: 'shared', before: hash('{"version":"1.2.3"}'), after: hash(pkg) },
  ]);
  assert.ok(diff.findings.every((finding) => finding.remediation));
  assert.ok(!JSON.stringify(diff).includes('private content'));
  const status = statusPlugin({ repoDir });
  assert.equal(status.adoption, 'adopted');
  assert.equal(status.capabilities.docs, true);
  assert.deepEqual(status.summary, { added: 1, changed: 1, removed: 1 });
  assert.deepEqual(status.findings, diff.findings);
  assert.deepEqual(diffPlugin({ repoDir }), diff);
  assert.equal(fs.readFileSync(baseline, 'utf8'), original);
});

test('policy overrides suggested ownership and excludes added, removed and changed files', (t) => {
  const repoDir = fixture(t);
  put(repoDir, '.forge/policy.json', JSON.stringify({
    schemaVersion: 1, excluded: ['.githooks/pre-commit', 'package.json', 'docs/index.md'],
    owners: { '.rules/config.json': 'plugin' }, unknown: 'preserve',
  }));
  fs.unlinkSync(path.join(repoDir, '.githooks/pre-commit'));
  put(repoDir, 'package.json', '{"version":"3.0.0"}');
  put(repoDir, 'docs/index.md', '# custom');
  assert.equal(diffPlugin({ repoDir }).state, 'clean');
  put(repoDir, '.rules/config.json', '{}');
  const result = diffPlugin({ repoDir });
  assert.ok(result.ok);
  assert.deepEqual(result.changes.map(({ file, owner }) => [file, owner]), [['.rules/config.json', 'plugin']]);
  assert.equal(result.findings[0]?.severity, 'info');
});

test('invalid, incomplete and mismatched adoption never report clean or disclose malformed data', (t) => {
  const repoDir = fixture(t);
  put(repoDir, '.claude-plugin/plugin.json', '{"name":"foreign","version":"1.2.3"}');
  assert.ok(diffPlugin({ repoDir }).findings.some((f) => f.code === 'adoption.mismatch'));
  put(repoDir, '.forge/baseline.json', '{"broken":"private contents",');
  const report = statusPlugin({ repoDir });
  assert.equal(report.adoption, 'invalid');
  assert.equal(report.state, 'unknown');
  assert.equal(report.ok, false);
  assert.ok(!JSON.stringify(report).includes('private contents'));
  fs.unlinkSync(path.join(repoDir, '.forge/baseline.json'));
  const diff = diffPlugin({ repoDir });
  assert.equal(diff.state, 'unknown');
  assert.equal(diff.ok, false);
  assert.deepEqual(diff.changes, []);
});

test('unreadable files are never misreported as removals', (t) => {
  const repoDir = fixture(t);
  const pkg = path.join(repoDir, 'package.json');
  fs.unlinkSync(pkg);
  fs.symlinkSync('missing-target', pkg);
  const diff = diffPlugin({ repoDir });
  assert.equal(diff.ok, false);
  assert.equal(diff.state, 'unknown');
  assert.deepEqual(diff.changes, []);
  assert.ok(diff.findings.some((finding) => finding.code === 'file.unsafe'));
});
