import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { initPlugin } from '../lib/scaffold.mjs';
import { executeTool } from '../lib/mcp.mjs';

for (const withSite of [false, true]) {
  test('new plugins receive a clean baseline and standalone hooks, withSite=' + withSite, t => {
    const targetDir = mkdtempSync(join(tmpdir(), 'forge-dev-'));
    t.after(() => rmSync(targetDir, { recursive: true, force: true }));
    const params = { targetDir, name: 'demo', withRulebook: false, withSite };
    const preview = initPlugin({ ...params, dryRun: true });
    assert.ok(preview.createdFiles.includes('.forge/manifest.json'));
    assert.equal(existsSync(join(targetDir, '.forge')), false);
    assert.equal(initPlugin(params).ok, true);
    const report = executeTool('forge_check', { repo_dir: targetDir });
    assert.equal(report.ok, true);
    assert.equal(report.adoption, 'adopted');
    assert.equal(report.state, 'clean');
    const cli = execFileSync(process.execPath, ['scripts/plugin-forge.mjs', 'check', '--repo', targetDir], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(cli), report);
    assert.ok(existsSync(join(targetDir, 'scripts/check-lifecycle.mts')));
    for (const hook of ['pre-commit', 'pre-push']) assert.ok(statSync(join(targetDir, '.githooks', hook)).mode & 0o111);
  });
}
