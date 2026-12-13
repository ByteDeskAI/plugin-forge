// @ts-check
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { releasePlan } from '../lib/lifecycle/release-plan.mts';

/** @param {string} cwd @param {...string} args @returns {string} */
function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=Forge Tests', '-c', 'user.email=forge@example.org',
    '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args],
  { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim();
}

/** @param {import('node:test').TestContext} t @returns {string} */
function fixture(t) {
  const repo = fs.mkdtempSync(join(tmpdir(), 'release-plan-'));
  t.after(() => fs.rmSync(repo, { force: true, recursive: true }));
  git(repo, 'init', '-q', '-b', 'main');
  fs.mkdirSync(join(repo, '.claude-plugin'));
  return repo;
}

/** @param {string} repo @param {string} subject @param {string} [version] @returns {string} */
function commit(repo, subject, version) {
  if (version) fs.writeFileSync(join(repo, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'example', version }));
  git(repo, 'add', '.');
  git(repo, 'commit', '--allow-empty', '-qm', subject);
  return git(repo, 'rev-parse', 'HEAD');
}

test('automatic base finds the last actual manifest version change, excluding older features and tags', t => {
  const repoDir = fixture(t);
  const old = commit(repoDir, 'feat!: old change', '1.1.0');
  git(repoDir, 'tag', 'v1.1.0');
  const release = commit(repoDir, 'chore: release', '2.0.0');
  const patch = commit(repoDir, 'fix(core): handle edge case');
  fs.appendFileSync(join(repoDir, '.claude-plugin/plugin.json'), '\n');
  const revision = commit(repoDir, 'docs: format manifest');
  const report = releasePlan({ repoDir });
  assert.equal(report.ok, true, JSON.stringify(report.blockers));
  assert.equal(report.version, '2.0.0');
  assert.equal(report.base, release);
  assert.equal(report.revision, revision);
  assert.equal(report.commitCount, 2);
  assert.equal(report.recommendedVersion, '2.0.1');
  assert.equal(releasePlan({ repoDir, base: patch }).recommendedVersion, null);
  assert.match(releasePlan({ repoDir, base: old }).blockers.join(' '), /current manifest version/);
  assert.equal(releasePlan({ repoDir, base: '--all' }).ok, false);
  assert.equal(releasePlan({ repoDir, base: 'missing-ref' }).ok, false);
  commit(repoDir, 'feat(ui): add support');
  assert.equal(releasePlan({ repoDir }).recommendedVersion, '2.1.0');
  commit(repoDir, 'chore: replace old API\n\nBREAKING CHANGE: removed API');
  assert.equal(releasePlan({ repoDir }).recommendedVersion, '3.0.0');
});

test('Conventional Commit bang, both breaking footers, performance, revert and non-release changes', t => {
  const repoDir = fixture(t);
  let base = commit(repoDir, 'chore: initial', '0.5.4');
  for (const [message, expected] of /** @type {const} */ ([
    ['docs: usage', null], ['ci: verify', null], ['refactor: reuse', null], ['test: coverage', null],
    ['perf: speed up checks', '0.5.5'], ['revert: revert behavior', '0.5.5'],
    ['feat!: remove old version', '1.0.0'], ['fix(api)!: remove a flag', '1.0.0'],
    ['chore: metadata\n\nBREAKING-CHANGE: renamed commands', '1.0.0'],
  ])) {
    const revision = commit(repoDir, message);
    assert.equal(releasePlan({ repoDir, base }).recommendedVersion, expected, message);
    base = revision;
  }
});

test('capability removals and new required integrations override a declared patch', t => {
  const repoDir = fixture(t);
  const file = join(repoDir, 'capabilities.json');
  const provider = { id: 'example', contract: 'plugin-lifecycle@0.1', features: ['audit', 'vendor'], transports: ['exec'] };
  fs.writeFileSync(file, JSON.stringify({ provides: [provider] }));
  commit(repoDir, 'chore: initial', '1.2.3');
  fs.writeFileSync(file, JSON.stringify({
    provides: [{ ...provider, features: ['audit'] }], consumes: [{ contract: 'example@1', required: true }],
  }));
  assert.equal(releasePlan({ repoDir }).ok, false);
  commit(repoDir, 'fix: dependency update');
  const plan = releasePlan({ repoDir });
  assert.equal(plan.ok, true);
  assert.equal(plan.recommendedVersion, '2.0.0');
  assert.equal(plan.breakingChanges.length, 2);
  fs.unlinkSync(file);
  commit(repoDir, 'chore: remove declarations');
  assert.match(releasePlan({ repoDir }).breakingChanges.join(' '), /Removed or replaced/);
});

test('readiness blocks missing Git, missing plugin, lifecycle errors and malformed capability input', t => {
  const repoDir = fixture(t);
  assert.equal(releasePlan({ repoDir: '' }).ok, false);
  assert.equal(releasePlan({ repoDir: join(repoDir, 'missing') }).ok, false);
  assert.equal(releasePlan({ repoDir }).ok, false);
  commit(repoDir, 'chore: initial');
  assert.equal(releasePlan({ repoDir }).ok, false);
  commit(repoDir, 'chore: manifest', '0.1.0');
  fs.writeFileSync(join(repoDir, 'package.json'), '{"version":"0.2.0"}');
  fs.writeFileSync(join(repoDir, 'capabilities.json'), '{"provides":[null]}');
  commit(repoDir, 'fix: malformed');
  const report = releasePlan({ repoDir });
  assert.equal(report.ok, false);
  assert.ok(report.findings.some(f => f.code === 'version.mismatch'));
  assert.match(report.blockers.join(' '), /capabilities.json/);
  fs.rmSync(join(repoDir, '.git'), { recursive: true });
  assert.equal(releasePlan({ repoDir }).ok, false);
});

test('release planning leaves the index and source untouched and executes no target scripts', t => {
  const repoDir = fixture(t);
  const manifest = join(repoDir, 'package.json');
  fs.writeFileSync(manifest, '{"scripts":{"test":"touch unexpected","prepare":"touch unexpected"}}');
  commit(repoDir, 'chore: initial', '1.0.0');
  fs.appendFileSync(manifest, '\n');
  git(repoDir, 'add', 'package.json');
  const index = join(repoDir, '.git/index');
  const snapshot = fs.readFileSync(index);
  const source = fs.readFileSync(manifest);
  const hook = join(repoDir, '.git/hooks/fsmonitor');
  fs.mkdirSync(dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\ntouch unexpected\n', { mode: 0o755 });
  git(repoDir, 'config', 'core.fsmonitor', hook);
  const report = releasePlan({ repoDir });
  assert.equal(report.recommendedVersion, null);
  assert.match(report.warnings.join(' '), /Staged edits/);
  assert.deepEqual(fs.readFileSync(index), snapshot);
  assert.deepEqual(fs.readFileSync(manifest), source);
  assert.equal(fs.existsSync(join(repoDir, 'unexpected')), false);
});
