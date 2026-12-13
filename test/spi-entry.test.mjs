// @ts-check
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectVendorManifest } from '../lib/lifecycle/vendor.mts';

test('SPI provider responds once through symlinked package and launcher paths and stays silent on import', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-spi-entry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const pkg = join(dir, 'plugin-forge');
  const alias = join(dir, 'alias');
  const provider = join('scripts', 'spi-plugin-lifecycle.mjs');
  const fileAlias = join(dir, 'provider.mjs');
  const manifest = inspectVendorManifest(process.cwd());
  assert.ok(manifest.ok);
  for (const file of manifest.manifest.output) cpSync(file, join(pkg, file), { recursive: true });
  symlinkSync(pkg, alias, 'dir');
  symlinkSync(join(pkg, provider), fileAlias, 'file');

  const spiHome = join(dir, 'spi');
  /** @param {string[]} args @returns {string} */
  const run = (args) => execFileSync(process.execPath, args, {
    cwd: dir, encoding: 'utf8', timeout: 10_000,
    env: { HOME: dir, HARNESS_SPI_HOME: spiHome, PATH: process.env.PATH },
    input: JSON.stringify({ spi: '0.2', id: 'alias-check', op: 'spi.ping', params: {} }),
  });
  const direct = run([join(pkg, provider)]);
  assert.match(direct, /"id":"alias-check"/);
  assert.match(direct, /"pong":true/);
  assert.equal(direct.trim().split('\n').length, 1);
  assert.equal(run([join(alias, provider)]), direct);
  assert.equal(run([fileAlias]), direct);
  assert.equal(run(['--input-type=module', '--eval', 'import "./provider.mjs";']), '');
  assert.equal(existsSync(spiHome), false);
});
