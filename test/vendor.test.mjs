import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditPlugin } from '../lib/audit.mjs';
import { inspectVendorManifest, vendorPlugin } from '../lib/sync.mjs';
import * as service from '../lib/lifecycle/vendor.mts';
import { handlePluginLifecycleRequest } from '../scripts/spi-plugin-lifecycle.mjs';

test('legacy vendor exports use the typed service and validate untyped caller input', () => {
  assert.equal(inspectVendorManifest, service.inspectVendorManifest);
  assert.equal(vendorPlugin, service.vendorPlugin);
  for (const repoDir of [null, undefined, 0, [], '', ' ']) {
    const inspection = inspectVendorManifest(repoDir);
    assert.deepEqual(inspection, { ok: false, error: 'Missing repository directory' });
    assert.deepEqual(vendorPlugin({ repoDir, checkOnly: true }), {
      ...inspection, checkOnly: true, vendoredCount: 0, updatedFiles: [],
    });
  }
  const invalid = vendorPlugin({ repoDir: process.cwd(), checkOnly: 'true' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.checkOnly, false);
  const verified = inspectVendorManifest(process.cwd());
  assert.equal(verified.ok, true);
  assert.ok(verified.manifest.output.includes('lib'));
});

test('vendor mutation requests return a non-retryable SPI error, never a publication receipt', () => {
  const repoRoot = process.cwd();
  assert.equal(vendorPlugin({ repoDir: repoRoot }).ok, false);
  for (const params of [{ repoRoot }, { repoRoot, checkOnly: false }]) {
    const response = handlePluginLifecycleRequest({ id: 'mutation', op: 'vendor', params });
    assert.equal(response.id, 'mutation');
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'UNSUPPORTED_OP');
    assert.equal(response.error.retryable, false);
    assert.match(response.error.message, /checkOnly: true/);
    assert.equal(response.result, undefined);
  }
  for (const checkOnly of ['false', 'true', 0, 1, null]) {
    const response = handlePluginLifecycleRequest({ op: 'vendor', params: { repoRoot, checkOnly } });
    assert.equal(response.error.code, 'INVALID_PARAMS');
  }
});

test('vendor check accepts explicit verification over the exec transport and records zero writes', () => {
  const input = JSON.stringify({ id: 'verify', op: 'vendor', params: { repoRoot: process.cwd(), checkOnly: true } });
  const stdout = execFileSync(process.execPath, ['scripts/spi-plugin-lifecycle.mjs'], { input, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(stdout), {
    spi: '0.2', provider: 'plugin-forge', id: 'verify', ok: true,
    result: { ok: true, vendoredCount: 0, updatedFiles: [] },
  });
});

test('vendor checks reject malformed, missing, disabled, and non-local outputs before staging', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-vendor-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repoRoot = path.join(root, 'plugin');
  const manifest = path.join(repoRoot, 'vendor.json');
  const output = ['.claude-plugin'];
  fs.mkdirSync(path.join(repoRoot, '.claude-plugin'), { recursive: true });
  fs.symlinkSync(root, path.join(repoRoot, 'outside'), 'dir');
  const params = { repoRoot, checkOnly: true };
  const req = { op: 'vendor', params };
  const failure = { ok: false, updatedFiles: [], vendoredCount: 0 };
  assert.deepEqual(handlePluginLifecycleRequest(req).result, failure);
  fs.writeFileSync(manifest, '{');
  assert.deepEqual(handlePluginLifecycleRequest(req).result, failure);
  for (const spec of [
    null, {}, { output: [] }, { output: 'skills' }, { output: ['vendor.json'] },
    { output, enabled: false }, { output, enabled: 'false' }, { output, test: 1 }, { output, build: {} },
    ...[null, 1, {}, '', ' ', 'bin', '../plugin', 'C:\\files', '/tmp', '.', 'outside', 'missing']
      .map((entry) => ({ output: [...output, entry] })),
  ]) {
    fs.writeFileSync(manifest, JSON.stringify(spec));
    assert.deepEqual(handlePluginLifecycleRequest(req).result, failure, JSON.stringify(spec));
  }
  assert.deepEqual(vendorPlugin({ repoDir: repoRoot, checkOnly: true }).missingOutputs, ['missing']);
  fs.writeFileSync(manifest, JSON.stringify({ output: [...output, 1] }));
  const audit = auditPlugin({ repoDir: repoRoot, runValidate: true });
  assert.ok(audit.errors.includes('Invalid vendor.json fields or output paths'));
  assert.equal(audit.claudeValidate, null);
});
