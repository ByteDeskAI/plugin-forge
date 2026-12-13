// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { applyChanges, planChanges, PlanError } from '../lib/lifecycle/plan.mts';

/** @param {import('node:test').TestContext} t @returns {import('../lib/lifecycle/plan.mts').PlanRequest} */
function fixture(t) {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-plan-'));
  t.after(() => fs.rmSync(repoDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repoDir, '.claude-plugin'));
  fs.writeFileSync(path.join(repoDir, '.claude-plugin/plugin.json'),
    JSON.stringify({ name: 'atlas', version: '1.0.0', description: 'private sample content' }));
  return { repoDir, intent: 'adopt' };
}

test('planning is deterministic for the same physical repository and exposes no snapshots', (t) => {
  const request = fixture(t);
  const { repoDir } = request;
  const preview = planChanges(request);
  assert.equal(preview.ok, true);
  assert.match(preview.planDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(planChanges({ ...request, repoDir: repoDir + '/.claude-plugin/..' }), preview);
  assert.deepEqual(planChanges({ ...request, repoDir: fs.realpathSync(repoDir) }), preview);
  assert.equal(fs.existsSync(path.join(repoDir, '.forge')), false);
  assert.deepEqual(preview.changes.map(edit => edit.path).sort(),
    ['.forge/baseline.json', '.forge/manifest.json', '.forge/migrations.json', '.forge/policy.json']);
  for (const edit of preview.changes) {
    assert.equal(edit.action, 'create');
    assert.deepEqual(Object.keys(edit).sort(), ['action', 'description', 'path']);
  }
  assert.doesNotMatch(JSON.stringify(preview), /private sample content|forge-plan-|"(?:before|after)":/);
  const other = fixture(t);
  assert.notEqual(planChanges(other).planDigest, preview.planDigest);
  assert.throws(() => applyChanges({ ...other, approval: 'apply', planDigest: preview.planDigest }), { code: 'STALE_PLAN' });
  assert.equal(fs.existsSync(path.join(other.repoDir, '.forge')), false);
});

test('review binds selected files and policy, ignores unrelated paths and makes subsequent adoption a no-op', (t) => {
  const request = fixture(t);
  const { repoDir } = request;
  const preview = planChanges(request);
  const manifest = path.join(repoDir, '.claude-plugin/plugin.json');
  fs.appendFileSync(manifest, '\n');
  assert.throws(() => applyChanges({ ...request, approval: 'apply', planDigest: preview.planDigest }), { code: 'STALE_PLAN' });
  assert.equal(fs.existsSync(path.join(repoDir, '.forge')), false);
  const updated = planChanges(request);
  const original = fs.readFileSync(manifest);
  fs.writeFileSync(path.join(repoDir, 'unrelated'), 'author content');
  const result = applyChanges({ ...request, approval: 'apply', planDigest: updated.planDigest });
  assert.deepEqual(result, { ok: true, planDigest: updated.planDigest,
    changedFiles: updated.changes.map(edit => edit.path), findings: updated.findings });
  assert.deepEqual(fs.readFileSync(manifest), original);
  assert.throws(() => applyChanges({ ...request, approval: 'apply', planDigest: updated.planDigest }), { code: 'STALE_PLAN' });
  const noop = planChanges(request);
  assert.deepEqual(noop.changes, []);
  assert.deepEqual(applyChanges({ ...request, approval: 'apply', planDigest: noop.planDigest }).changedFiles, []);
  const policy = path.join(repoDir, '.forge/policy.json');
  fs.appendFileSync(policy, '\n');
  const current = fs.readFileSync(policy);
  assert.throws(() => applyChanges({ ...request, approval: 'apply', planDigest: noop.planDigest }), { code: 'STALE_PLAN' });
  assert.deepEqual(fs.readFileSync(policy), current);
});

test('a new conflict invalidates a prior plan, and a reviewed conflict still cannot be applied', (t) => {
  const request = fixture(t);
  const preview = planChanges(request);
  const dir = path.join(request.repoDir, '.forge');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'policy.json'), 'malformed local policy');
  assert.throws(() => applyChanges({ ...request, approval: 'apply', planDigest: preview.planDigest }), { code: 'STALE_PLAN' });
  const conflict = planChanges(request);
  assert.equal(conflict.ok, false);
  assert.ok(conflict.conflicts.length > 0);
  assert.doesNotMatch(JSON.stringify(conflict), /malformed local policy/);
  assert.throws(() => applyChanges({ ...request, approval: 'apply', planDigest: conflict.planDigest }), { code: 'CONFLICT' });
  assert.deepEqual(fs.readdirSync(dir), ['policy.json']);
  assert.equal(fs.readFileSync(path.join(dir, 'policy.json'), 'utf8'), 'malformed local policy');
});

test('unapproved or malformed requests never write files', (t) => {
  const request = fixture(t);
  const { planDigest } = planChanges(request);
  assert.throws(() => planChanges({ ...request, version: '1.0.0' }), { code: 'INVALID_PARAMS' });
  assert.throws(() => planChanges({ ...request, findingCodes: ['docs.format'] }), { code: 'INVALID_PARAMS' });
  assert.throws(() => planChanges({ ...request, intent: 'prepare-release' }), { code: 'INVALID_PARAMS' });
  assert.throws(() => planChanges({ ...request, intent: 'upgrade' }), { code: 'UNSUPPORTED_OP' });
  for (const payload of [
    { ...request, planDigest },
    { ...request, approval: true, planDigest },
    { ...request, approval: 'apply', planDigest: '123' },
    { ...request, approval: 'apply', planDigest, changes: [] },
  ]) {
    assert.throws(() => Reflect.apply(applyChanges, undefined, [payload]),
      error => error instanceof PlanError && error.code === 'INVALID_PARAMS');
  }
  assert.equal(fs.existsSync(path.join(request.repoDir, '.forge')), false);
});
