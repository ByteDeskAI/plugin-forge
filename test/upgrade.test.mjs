import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { executeTool } from '../lib/mcp.mjs';

/** @param {import('node:test').TestContext} t @returns {string} */
function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'forge-upgrade-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(join(dir, '.claude-plugin'));
  fs.writeFileSync(join(dir, '.claude-plugin/plugin.json'), '{"name":"demo","version":"1.0.0"}');
  fs.writeFileSync(join(dir, 'package.json'), '{"name":"demo","version":"1.0.0"}');
  fs.writeFileSync(join(dir, 'plugin.site.json'), '{"marketplace":"ryanhelms/marketplace","custom":"preserve"}');
  const preview = executeTool('forge_adopt', { repo_dir: dir });
  assert.equal(executeTool('forge_adopt', { repo_dir: dir, apply: true, plan_digest: preview.planDigest }).ok, true);
  return dir;
}

test('a reviewed upgrade refreshes only its own snapshots and records a single migration', t => {
  const dir = fixture(t);
  const args = { repo_dir: dir };
  const preview = executeTool('forge_plan', args);
  assert.equal(preview.ok, true);
  assert.deepEqual(preview, executeTool('forge_upgrade', args));
  assert.ok(preview.changes.some(item => item.path === 'plugin.site.json'));
  const result = executeTool('forge_upgrade', { ...args, apply: true, plan_digest: preview.planDigest });
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(join(dir, 'plugin.site.json'), 'utf8')),
    { marketplace: 'Helms-AI/marketplace', custom: 'preserve' });
  assert.deepEqual(JSON.parse(fs.readFileSync(join(dir, '.forge/migrations.json'), 'utf8')).applied, ['003-marketplace-owner']);
  assert.deepEqual(executeTool('forge_plan', args).changes, []);
  assert.equal(executeTool('forge_diff', args).state, 'clean');
});

test('version repair preserves unrelated edits, while conflicting upgrades and exclusions cannot write', t => {
  const dir = fixture(t);
  const args = { repo_dir: dir, finding: 'version.mismatch' };
  fs.appendFileSync(join(dir, 'plugin.site.json'), '\n');
  assert.equal(executeTool('forge_upgrade', { repo_dir: dir }).ok, false);
  fs.writeFileSync(join(dir, 'package.json'), '{"name":"demo","version":"2.0.0","description":"local"}');
  const plan = executeTool('forge_repair', args);
  assert.equal(plan.ok, true);
  assert.equal(executeTool('forge_repair', { ...args, apply: true, plan_digest: plan.planDigest }).ok, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8')),
    { name: 'demo', version: '1.0.0', description: 'local' });
  assert.equal(executeTool('forge_diff', { repo_dir: dir }).state, 'drifted');
  const policy = join(dir, '.forge/policy.json');
  const doc = JSON.parse(fs.readFileSync(policy, 'utf8'));
  doc.excluded.push('plugin.site.json');
  fs.writeFileSync(policy, JSON.stringify(doc));
  assert.deepEqual(executeTool('forge_upgrade', { repo_dir: dir }).changes, []);
});

test('a changed primary version requires a release decision before repairing other manifests', t => {
  const dir = fixture(t);
  fs.writeFileSync(join(dir, '.claude-plugin/plugin.json'), '{"name":"demo","version":"3.0.0"}');
  const result = executeTool('forge_repair', { repo_dir: dir, finding: 'version.mismatch' });
  assert.equal(result.ok, false);
  assert.match(result.conflicts.join(' '), /primary version/);
  assert.equal(result.changes.length, 0);
});
