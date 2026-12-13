// @ts-check
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { planAdoption } from '../lib/lifecycle/adoption.mts';
import { inspectionPaths } from '../lib/lifecycle/inspect.mts';
import { fileTransaction } from '../lib/lifecycle/transaction.mts';

/** @param {string} repo @param {...string} args @returns {string} */
function git(repo, ...args) {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
    cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: repo, GIT_CONFIG_NOSYSTEM: '1' },
  }).trim();
}

/** @param {import('node:test').TestContext} t @param {string} [hooks] @returns {string} */
function fixture(t, hooks = '.githooks') {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-hooks-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '--quiet');
  fs.cpSync(hooks, path.join(repo, '.githooks'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'scripts'));
  fs.copyFileSync('scripts/check-lifecycle.mts', path.join(repo, 'scripts/check-lifecycle.mts'));
  fs.mkdirSync(path.join(repo, '.claude-plugin'));
  fs.writeFileSync(path.join(repo, '.claude-plugin/plugin.json'), '{"name":"sample","version":"1.0.0"}');
  fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"例","version":"1.0.0"}');
  git(repo, 'add', '.');
  return repo;
}

/** @param {string} repo @param {'pre-commit'|'pre-push'} name @param {string} [input] @returns {import('node:child_process').SpawnSyncReturns<string>} */
function hook(repo, name, input = '') {
  return spawnSync(path.join(repo, '.githooks', name), [], {
    cwd: repo, encoding: 'utf8', input, timeout: 10_000,
    env: { PATH: process.env.PATH, HOME: repo, GIT_CONFIG_NOSYSTEM: '1' },
  });
}

test('both hook sets parse as POSIX shell and preserve docs checks without the helper', (t) => {
  for (const hooks of ['.githooks', 'templates/site/.githooks']) {
    const repo = fixture(t, hooks);
    for (const file of ['pre-commit', 'pre-push']) execFileSync('sh', ['-n', path.join(hooks, file)]);
    fs.unlinkSync(path.join(repo, 'scripts/check-lifecycle.mts'));
    fs.writeFileSync(path.join(repo, 'scripts/check-docs-precommit.mjs'), 'process.exitCode = 17;');
    assert.equal(hook(repo, 'pre-commit').status, 17);
    git(repo, 'config', '--local', 'forge.prePush', 'true');
    assert.equal(hook(repo, 'pre-push', 'bogus input').status, 0);
  }
});

test('standalone hooks validate the index in an unborn headless plugin despite dirty files', (t) => {
  const repo = fixture(t, 'templates/site/.githooks');
  const pkg = path.join(repo, 'package.json');
  fs.writeFileSync(pkg, '{"version":"2.0.0"}');
  assert.equal(hook(repo, 'pre-commit').status, 0);
  git(repo, 'add', 'package.json');
  fs.writeFileSync(pkg, '{"version":"1.0.0"}');
  const failure = hook(repo, 'pre-commit');
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /Version mismatch/);
  git(repo, 'add', 'package.json');
  fs.mkdirSync(path.join(repo, 'site'));
  fs.writeFileSync(path.join(repo, 'site/package-lock.json'),
    '{"lockfileVersion":3,"version":"1.0.0","packages":{"":{"version":"2.0.0"}}}');
  git(repo, 'add', 'site');
  assert.match(hook(repo, 'pre-commit').stderr, /root package/);
});

test('adoption documents must form a complete validated staged snapshot', (t) => {
  const repo = fixture(t);
  fileTransaction.apply(repo, planAdoption(repo));
  git(repo, 'add', '.forge/manifest.json');
  assert.match(hook(repo, 'pre-commit').stderr, /baseline.json/);
  git(repo, 'add', '.forge');
  assert.equal(hook(repo, 'pre-commit').status, 0);
  const policy = path.join(repo, '.forge/policy.json');
  fs.writeFileSync(policy, JSON.stringify({
    schemaVersion: 1, unknown: 'preserve', owners: {}, excluded: inspectionPaths,
  }));
  git(repo, 'add', '.forge');
  const complete = hook(repo, 'pre-commit');
  assert.equal(complete.status, 0, complete.stderr);
  fs.writeFileSync(policy, '{"name":"private marker",');
  git(repo, 'add', '.forge');
  const broken = hook(repo, 'pre-commit');
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /Invalid JSON/);
  assert.doesNotMatch(broken.stderr, /private marker/);
  fs.writeFileSync(policy, '{"schemaVersion":1,"unknown":"preserve","owners":{},"excluded":[".env"]}');
  git(repo, 'add', '.forge');
  assert.match(hook(repo, 'pre-commit').stderr, /policy.json/);
});

test('pre-push is local opt-in and checks the pushed revision instead of staged or dirty files', (t) => {
  const repo = fixture(t);
  git(repo, 'commit', '--quiet', '-m', 'test: consistent');
  const initial = git(repo, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(repo, 'vendor.json'), '{"output":[".claude-plugin","skills"]}');
  git(repo, 'add', 'vendor.json');
  git(repo, 'commit', '--quiet', '-m', 'test: missing declared output');
  const later = git(repo, 'rev-parse', 'HEAD');
  const deleted = '0'.repeat(later.length);
  const valid = `refs/heads/main ${initial} refs/heads/main ${deleted}\n`;
  const invalid = `refs/heads/test ${later} refs/heads/test ${initial}\n`;
  assert.equal(hook(repo, 'pre-push', invalid).status, 0);
  git(repo, 'config', '--local', 'forge.prePush', 'true');
  fs.writeFileSync(path.join(repo, 'package.json'), '{"version":"4.0.0"}');
  git(repo, 'add', '.');
  assert.equal(hook(repo, 'pre-push', valid).status, 0);
  assert.equal(hook(repo, 'pre-push', `(delete) ${deleted} refs/heads/test ${initial}\n`).status, 0);
  const push = hook(repo, 'pre-push', valid + invalid);
  assert.equal(push.status, 1);
  assert.match(push.stderr, /vendor.json output/);
});

test('a generated site-free plugin can make its first real commit through the installed hook', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-hooks-init-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '--quiet');
  execFileSync(process.execPath, ['scripts/plugin-forge.mjs', 'init', repo, '--name', 'demo', '--no-site', '--no-rulebook'], {
    env: { PATH: process.env.PATH, HOME: repo, GIT_CONFIG_NOSYSTEM: '1' },
  });
  assert.equal(git(repo, 'config', '--local', 'core.hooksPath'), '.githooks');
  git(repo, 'add', '.');
  git(repo, 'commit', '--quiet', '-m', 'feat: initialize plugin');
  assert.equal(git(repo, 'status', '--porcelain'), '');
  git(repo, 'config', '--local', 'forge.prePush', 'true');
  const head = git(repo, 'rev-parse', 'HEAD');
  const result = hook(repo, 'pre-push', `refs/heads/main ${head} refs/heads/main ${'0'.repeat(head.length)}\n`);
  assert.equal(result.status, 0, result.stderr);
});
