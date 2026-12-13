import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectVendorManifest } from '../lib/lifecycle/vendor.mts';
import { inspectPlugin } from '../lib/lifecycle/inspect.mts';

test('marketplace payload runs inspection through CLI and stdio MCP without the development checkout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-runtime-'));
  try {
    const manifest = inspectVendorManifest(process.cwd());
    assert.ok(manifest.ok);
    for (const file of manifest.manifest.output) cpSync(file, join(dir, file), { recursive: true });
    for (const harness of ['claude', 'antigravity', 'codex']) {
      const plugin = JSON.parse(readFileSync(join(dir, '.' + harness + '-plugin/plugin.json'), 'utf8'));
      assert.equal(plugin.name, 'plugin-forge');
    }
    const expected = inspectPlugin({ repoDir: dir });
    assert.equal(expected.ok, true);
    const env = { PATH: process.env.PATH, HOME: dir, HARNESS_SPI_HOME: join(dir, '.spi') };
    const options = { cwd: dir, encoding: 'utf8', env };
    const cli = 'scripts/plugin-forge.mjs';
    const report = execFileSync(process.execPath, [cli, 'inspect'], options);
    assert.deepEqual(JSON.parse(report), expected);
    const call = { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'forge_inspect', arguments: {} } };
    const reply = JSON.parse(execFileSync(process.execPath, [cli, 'mcp'], { ...options, input: JSON.stringify(call) + '\n' }));
    assert.equal(reply.result.isError, false);
    assert.deepEqual(JSON.parse(reply.result.content[0].text), expected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
