import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { executeTool } from '../lib/mcp.mjs';

test('CLI and MCP review the same local adoption and reject stale approvals', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-cli-'));
  try {
    mkdirSync(join(dir, '.claude-plugin'));
    const file = join(dir, '.claude-plugin/plugin.json');
    const original = '{"name":"sample","version":"1.0.0"}';
    writeFileSync(file, original);
    const cli = ['scripts/plugin-forge.mjs', 'adopt', '--repo', dir];
    const preview = JSON.parse(execFileSync(process.execPath, cli, { encoding: 'utf8' }));
    assert.equal(preview.ok, true);
    assert.equal(preview.changes.length, 4);
    assert.deepEqual(executeTool('forge_adopt', { repo_dir: dir, dry_run: true }), preview);
    const approval = { repo_dir: dir, apply: true, plan_digest: preview.planDigest };
    assert.equal(executeTool('forge_adopt', { ...approval, dry_run: true }).ok, false);
    writeFileSync(file, original + '\n');
    assert.equal(executeTool('forge_adopt', approval).code, 'STALE_PLAN');
    assert.equal(existsSync(join(dir, '.forge')), false);
    writeFileSync(file, original);
    const result = JSON.parse(execFileSync(process.execPath, [...cli, '--apply', '--plan-digest', preview.planDigest], { encoding: 'utf8' }));
    assert.equal(result.changedFiles.length, 4);
    assert.equal(executeTool('forge_status', { repo_dir: dir }).adoption, 'adopted');
    assert.equal(executeTool('forge_diff', { repo_dir: dir }).state, 'clean');
    assert.deepEqual(executeTool('forge_adopt', { repo_dir: dir }).changes, []);
    assert.equal(readFileSync(file, 'utf8'), original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
