import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { executeTool } from '../lib/mcp.mjs';
import { initPlugin } from '../lib/scaffold.mjs';
import { designRevision } from '../lib/lifecycle/design.mts';

test('fresh sites record design evidence and include the reviewed CI action', t => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-design-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  initPlugin({ targetDir: dir, name: 'demo', withRulebook: false });
  const manifest = JSON.parse(readFileSync(join(dir, '.forge/manifest.json'), 'utf8'));
  assert.equal(manifest.templateRevision, designRevision);
  const workflow = readFileSync(join(dir, '.github/workflows/forge-check.yml'), 'utf8');
  assert.match(workflow, /uses: Helms-AI\/plugin-forge@[a-f0-9]{40}/);
  const expected = executeTool('forge_site_check', { repo_dir: dir });
  assert.ok(expected.ok, JSON.stringify(expected.findings));
  const raw = execFileSync(process.execPath, ['scripts/plugin-forge.mjs', 'site-check', '--repo', dir], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(raw), expected);
  appendFileSync(join(dir, 'site/src/styles/site.css'), '\n/* custom */\n');
  const result = executeTool('forge_check', { repo_dir: dir });
  assert.ok(result.findings.some(f => f.code === 'design.modified' && f.file === 'site/src/styles/site.css'));
});
