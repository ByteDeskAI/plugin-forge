// @ts-check
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { planAdoption } from '../lib/lifecycle/adoption.mts';
import { applyChanges, planChanges } from '../lib/lifecycle/plan.mts';
import { applyRecoverable, rollbackPlugin } from '../lib/lifecycle/recovery.mts';
import { fileTransaction } from '../lib/lifecycle/transaction.mts';

const planDigest = 'a'.repeat(64);
const pkg = { file: 'package.json', before: '{"name":"private-before"}', after: '{"name":"private-after"}' };
const hook = { file: '.githooks/pre-commit', before: '# original', after: '# replaced' };
const journal = '.git/plugin-forge-recovery.json';

/** @param {string} repo @param {...string} args @returns {string} */
function git(repo, ...args) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Test',
    '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgSign=false', ...args], {
    cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: repo, GIT_CONFIG_NOSYSTEM: '1' },
  });
}

/** @param {import('node:test').TestContext} t @param {boolean} [useGit] @returns {string} */
function fixture(t, useGit = true) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-recovery-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, '.claude-plugin'));
  fs.mkdirSync(path.join(repo, '.githooks'));
  fs.writeFileSync(path.join(repo, '.claude-plugin/plugin.json'), '{"name":"fixture","version":"0.1.0"}');
  fs.writeFileSync(path.join(repo, pkg.file), pkg.before);
  fs.writeFileSync(path.join(repo, hook.file), hook.before, { mode: 0o755 });
  fileTransaction.apply(repo, planAdoption(repo));
  if (useGit) {
    git(repo, 'init', '--quiet');
    git(repo, 'add', '.');
    git(repo, 'commit', '--quiet', '-m', 'test: adopt');
  }
  return repo;
}

/** @param {string} repoDir @returns {string} */
function preview(repoDir) {
  const plan = rollbackPlugin({ repoDir, apply: false });
  assert.ok(plan.ok && plan.planDigest, plan.error);
  assert.deepEqual(plan.changedFiles, []);
  return plan.planDigest;
}

test('a private hash-only receipt restores exact committed files without altering Git or unrelated edits', (t) => {
  const repoDir = fixture(t);
  const head = git(repoDir, 'rev-parse', 'HEAD');
  const file = path.join(repoDir, pkg.file);
  const unrelated = path.join(repoDir, 'unrelated.txt');
  fs.writeFileSync(unrelated, 'retain me');
  applyRecoverable(repoDir, [pkg, hook], planDigest);
  const receipt = fs.readFileSync(path.join(repoDir, journal), 'utf8');
  assert.equal(fs.statSync(path.join(repoDir, journal)).mode & 0o077, 0);
  assert.ok(!receipt.includes('private-'));
  for (const content of [pkg.before, pkg.after]) assert.ok(receipt.includes(createHash('sha256').update(content).digest('hex')));
  const digest = preview(repoDir);
  assert.equal(rollbackPlugin({ repoDir, apply: true, digest: planDigest }).ok, false);
  assert.equal(fs.readFileSync(file, 'utf8'), pkg.after);
  const result = rollbackPlugin({ repoDir, apply: true, digest });
  assert.equal(result.ok, true);
  assert.deepEqual([...result.changedFiles].sort(), [hook.file, pkg.file]);
  assert.equal(fs.readFileSync(file, 'utf8'), pkg.before);
  assert.equal(fs.readFileSync(unrelated, 'utf8'), 'retain me');
  assert.equal(fs.statSync(path.join(repoDir, hook.file)).mode & 0o111, 0o111);
  assert.equal(git(repoDir, 'rev-parse', 'HEAD'), head);
  assert.equal(git(repoDir, 'status', '--porcelain'), '?? unrelated.txt\n');
  assert.deepEqual(rollbackPlugin({ repoDir, apply: true, digest: preview(repoDir) }).changedFiles, []);
});

test('a process interruption after the first replacement can resume rollback using Git blobs', (t) => {
  const repoDir = fixture(t);
  const real = fileTransaction.apply;
  const spy = t.mock.method(fileTransaction, 'apply',
    (/** @type {string} */ dir, /** @type {readonly import('../lib/lifecycle/transaction.mts').FileChange[]} */ edits) => {
      if (dir.endsWith('.git')) return real(dir, edits);
      real(dir, edits.slice(0, 1));
      throw new Error('Simulated process interruption');
    });
  assert.throws(() => applyRecoverable(repoDir, [pkg, hook], planDigest), /interruption/);
  spy.mock.restore();
  const digest = preview(repoDir);
  const result = rollbackPlugin({ repoDir, apply: true, digest });
  assert.deepEqual(result.changedFiles, [pkg.file]);
  assert.equal(git(repoDir, 'status', '--porcelain'), '');
});

test('rejects an uncommitted baseline, dirty originals and staged replacements', (t) => {
  const repoDir = fixture(t);
  const policy = path.join(repoDir, '.forge/policy.json');
  fs.appendFileSync(policy, '\n');
  assert.throws(() => applyRecoverable(repoDir, [pkg], planDigest));
  fs.writeFileSync(policy, git(repoDir, 'show', 'HEAD:.forge/policy.json'));
  const file = path.join(repoDir, pkg.file);
  const dirty = '{"name":"local"}';
  fs.writeFileSync(file, dirty);
  assert.throws(() => applyRecoverable(repoDir, [{ ...pkg, before: dirty }], planDigest));
  git(repoDir, 'add', pkg.file);
  fs.writeFileSync(file, pkg.before);
  assert.throws(() => applyRecoverable(repoDir, [pkg], planDigest));
  assert.equal(fs.existsSync(path.join(repoDir, journal)), false);
});

test('newer edits, changed identity and changed HEAD invalidate rollback approval', (t) => {
  const repoDir = fixture(t);
  applyRecoverable(repoDir, [pkg, hook], planDigest);
  const digest = preview(repoDir);
  fs.writeFileSync(path.join(repoDir, hook.file), '# keep this');
  assert.equal(rollbackPlugin({ repoDir, apply: true, digest }).ok, false);
  assert.equal(fs.readFileSync(path.join(repoDir, pkg.file), 'utf8'), pkg.after);
  fs.writeFileSync(path.join(repoDir, hook.file), hook.after);
  const identity = path.join(repoDir, '.claude-plugin/plugin.json');
  fs.writeFileSync(identity, '{"name":"another"}');
  assert.equal(rollbackPlugin({ repoDir, apply: true, digest }).ok, false);
  fs.writeFileSync(identity, git(repoDir, 'show', 'HEAD:.claude-plugin/plugin.json'));
  git(repoDir, 'commit', '--allow-empty', '--quiet', '-m', 'test: new head');
  assert.equal(rollbackPlugin({ repoDir, apply: true, digest }).ok, false);
});

test('unmanaged paths and symlinks are ineligible for recovery', (t) => {
  const repoDir = fixture(t);
  assert.throws(() => applyRecoverable(repoDir, [{ ...pkg, file: '.env' }], planDigest));
  applyRecoverable(repoDir, [pkg], planDigest);
  const digest = preview(repoDir);
  const file = path.join(repoDir, pkg.file);
  const other = path.join(repoDir, 'other');
  fs.renameSync(file, other);
  fs.symlinkSync(other, file);
  assert.equal(rollbackPlugin({ repoDir, apply: true, digest }).ok, false);
  assert.equal(fs.readFileSync(other, 'utf8'), pkg.after);
});

test('non-Git fixtures use ordinary local transactions with no persistent receipt', (t) => {
  const repoDir = fixture(t, false);
  applyRecoverable(repoDir, [pkg], planDigest);
  assert.equal(fs.readFileSync(path.join(repoDir, pkg.file), 'utf8'), pkg.after);
  const result = rollbackPlugin({ repoDir, apply: false });
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /Git/);
  assert.equal(fs.existsSync(path.join(repoDir, '.git')), false);
});

test('a reviewed migration rolls back its baseline and history alongside the managed update', (t) => {
  const repoDir = fixture(t, false);
  fs.rmSync(path.join(repoDir, '.forge'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'plugin.site.json'), '{"marketplace":"ryanhelms/marketplace"}');
  fileTransaction.apply(repoDir, planAdoption(repoDir));
  git(repoDir, 'init', '--quiet');
  git(repoDir, 'add', '.');
  git(repoDir, 'commit', '--quiet', '-m', 'test: legacy marketplace');
  const plan = planChanges({ repoDir, intent: 'upgrade' });
  assert.ok(plan.ok);
  const result = applyChanges({ repoDir, intent: 'upgrade', planDigest: plan.planDigest, approval: 'apply' });
  assert.ok(result.changedFiles.includes('.forge/baseline.json'));
  assert.ok(result.changedFiles.includes('.forge/migrations.json'));
  assert.ok(result.changedFiles.includes('plugin.site.json'));
  const rollback = rollbackPlugin({ repoDir, apply: true, digest: preview(repoDir) });
  assert.ok(rollback.ok, rollback.error);
  assert.equal(git(repoDir, 'status', '--porcelain'), '');
  assert.deepEqual(planChanges({ repoDir, intent: 'upgrade' }), plan);
});
