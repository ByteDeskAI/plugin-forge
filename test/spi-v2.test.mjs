// @ts-check
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { handleLifecycleRequest } from '../lib/lifecycle/spi.mts';
import { planChanges } from '../lib/lifecycle/plan.mts';

const envelope = { spi: '0.2', id: 'request-1', contract: 'plugin-lifecycle@0.2', contractVersion: '0.2.0' };
const operations = ['inspect', 'diff', 'plan', 'adopt', 'repair', 'prepare-release', 'apply', 'verify-release'];
const revision = 'a'.repeat(40);

/** @param {import('node:test').TestContext} t @returns {string} */
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-spi-v2-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.claude-plugin'));
  fs.writeFileSync(path.join(dir, '.claude-plugin/plugin.json'), '{"name":"sample","version":"1.0.0"}');
  return dir;
}

/** @param {string} op @param {unknown} params @returns {import('../lib/lifecycle/spi.mts').LifecycleResponse} */
function run(op, params) {
  return handleLifecycleRequest({ ...envelope, op, params });
}

/** @param {unknown} payload @param {import('../lib/lifecycle/plan.mts').PlanErrorCode} code @returns {void} */
function fails(payload, code) {
  const response = handleLifecycleRequest(payload);
  assert.ok(!response.ok);
  assert.equal(response.error.code, code);
  assert.equal(response.error.retryable, false);
  assert.ok(!('result' in response));
}

test('all lifecycle operations use closed wire results and only approved apply mutates the repo', (t) => {
  const repoRoot = fixture(t);
  const params = { repoRoot };
  const base = { id: envelope.id, spi: '0.2', provider: 'plugin-forge', ok: true };
  const identity = { name: 'sample', version: '1.0.0', adopted: false, operations };
  assert.deepEqual(run('inspect', params), { ...base, result: identity });
  const diff = run('diff', params);
  assert.ok(diff.ok && 'state' in diff.result);
  assert.equal(diff.result.state, 'unknown');
  assert.deepEqual(Object.keys(diff.result).sort(), ['findings', 'state']);
  for (const intent of ['adopt', 'repair', 'prepare-release']) {
    const extras = intent === 'prepare-release' ? { version: '1.1.0' } : intent === 'repair' ? { findingCodes: ['version.mismatch'] } : {};
    const direct = run(intent, { ...params, ...extras });
    assert.ok(direct.ok);
    assert.deepEqual(Object.keys(direct.result).sort(), ['changes', 'conflicts', 'findings', 'intent', 'planDigest']);
    assert.deepEqual(direct, run('plan', { ...params, intent, ...extras }));
  }
  assert.deepEqual(fs.readdirSync(repoRoot), ['.claude-plugin']);
  const plan = planChanges({ repoDir: repoRoot, intent: 'adopt' });
  const application = run('apply', { ...params, intent: 'adopt', planDigest: plan.planDigest, approval: 'apply' });
  assert.deepEqual(application, { ...base, result: {
    planDigest: plan.planDigest, changedFiles: plan.changes.map(item => item.path), findings: plan.findings,
  } });
  assert.deepEqual(run('inspect', params), { ...base, result: { ...identity, adopted: true } });
  assert.deepEqual(run('diff', params), { ...base, result: { state: 'clean', findings: [] } });
  const verification = run('verify-release', { ...params, revision, version: '1.0.0', targets: ['marketplace', 'site'] });
  assert.ok(verification.ok && 'results' in verification.result);
  assert.deepEqual(Object.keys(verification.result).sort(), ['results', 'revision', 'version']);
  assert.deepEqual(verification.result.results.map(({ target, status }) => [target, status]),
    [['marketplace', 'unknown'], ['site', 'unknown']]);
});

test('refuses unsupported operations, malformed fields and approval on preview routes', (t) => {
  const repoRoot = fixture(t);
  const invalid = [
    { op: 'inspect', params: {} },
    { op: 'inspect', params: { repoRoot, unexpected: false } },
    { op: 'apply', params: { repoRoot, intent: 'adopt', planDigest: '0'.repeat(64) } },
    { op: 'apply', params: { repoRoot, intent: 'adopt', approval: 'apply', planDigest: 'abc' } },
    { op: 'plan', params: { repoRoot, intent: 'prepare-release' } },
    { op: 'prepare-release', params: { repoRoot, version: '2.0.0', note: 'unrecognized' } },
    { op: 'adopt', params: { repoRoot, approval: 'apply' } },
    { op: 'repair', params: { repoRoot, findingCodes: [' '] } },
    { op: 'plan', params: { repoRoot, intent: 'upgrade', findingCodes: [] } },
    ...[[], ['site', 'site'], ['']].map(targets => ({
      op: 'verify-release', params: { repoRoot, version: '1.0.0', revision, targets },
    })),
  ];
  for (const item of invalid) fails({ ...envelope, ...item }, 'INVALID_PARAMS');
  fails({ ...envelope, op: 'vendor', params: {} }, 'UNSUPPORTED_OP');
  assert.equal(fs.existsSync(path.join(repoRoot, '.forge')), false);
});

test('rejects cross-channel mutation, stale approvals, wrong repository and ownership conflicts', (t) => {
  const repoRoot = fixture(t);
  const other = fixture(t);
  const plan = planChanges({ repoDir: repoRoot, intent: 'adopt' });
  const params = { repoRoot, intent: 'adopt', planDigest: plan.planDigest, approval: 'apply' };
  const input = { ...envelope, op: 'apply', params };
  fails({ ...input, spi: '0.1' }, 'INVALID_PARAMS');
  fails({ ...input, contract: 'plugin-lifecycle@0.1' }, 'INVALID_PARAMS');
  fails({ ...input, contractVersion: '0.1.0' }, 'INVALID_PARAMS');
  fails({ ...input, params: { ...params, repoRoot: other } }, 'STALE_PLAN');
  fs.writeFileSync(path.join(repoRoot, 'package.json'), '{"version":"1.0.0"}');
  fails(input, 'STALE_PLAN');
  const conflict = planChanges({ intent: 'upgrade', repoDir: repoRoot });
  fails({ ...input, params: { ...params, intent: 'upgrade', planDigest: conflict.planDigest } }, 'CONFLICT');
  for (const repo of [repoRoot, other]) assert.equal(fs.existsSync(path.join(repo, '.forge')), false);
});

test('linked launcher supports pooled requests before EOF and suppresses parse diagnostics', { timeout: 10000 }, async (t) => {
  const repoRoot = fixture(t);
  const linked = path.join(repoRoot, 'linked.mts');
  fs.symlinkSync(path.resolve('scripts/spi-lifecycle-v2.mts'), linked);
  const env = { PATH: process.env.PATH, HOME: repoRoot, HARNESS_SPI_HOME: path.join(repoRoot, 'spi') };
  const child = spawn(process.execPath, [linked], { env, cwd: repoRoot });
  t.after(() => { child.kill(); });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  child.stdin.write('{"marker":"private text",\n');
  const malformed = await lines.next();
  assert.match(malformed.value, /INVALID_PARAMS/);
  assert.doesNotMatch(malformed.value, /private text/);
  for (const op of ['spi.ping', 'inspect']) {
    const payload = { ...envelope, op, id: 'linked-' + op, params: op === 'inspect' ? { repoRoot: '.' } : {} };
    child.stdin.write(JSON.stringify(payload) + '\n');
    const response = await lines.next();
    assert.deepEqual(JSON.parse(response.value), handleLifecycleRequest({ ...payload, params: op === 'inspect' ? { repoRoot } : {} }));
  }
  child.stdin.end();
  assert.equal((await lines.next()).done, true);
  const output = execFileSync(process.execPath, ['--input-type=module', '--eval', 'import "./linked.mts";'], {
    env, cwd: repoRoot, encoding: 'utf8', input: 'invalid\n',
  });
  assert.equal(output, '');
});
