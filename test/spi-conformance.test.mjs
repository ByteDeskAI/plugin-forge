// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { planAdoption, readAdoptionFiles } from '../lib/lifecycle/adoption.mts';
import { fileTransaction } from '../lib/lifecycle/transaction.mts';

const forge = path.resolve(import.meta.dirname, '../scripts/plugin-forge.mjs');
const requested = process.env['PLUGIN_FORGE_TCK_ROOT'];
const harness = requested ? path.resolve(requested) : path.resolve(import.meta.dirname, '../../harness-spi');
const cli = path.join(harness, 'scripts/harness-spi.mts');
const compiler = path.join(harness, 'catalog/build-catalog.mts');
const contract = 'plugin-lifecycle@0.2';
const available = [cli, compiler, path.join(harness, 'catalog/src/lifecycle.mts')].every(file => fs.existsSync(file));

/**
 * @typedef {object} TckReport
 * @property {boolean} ok
 * @property {string} contract
 * @property {string} provider
 * @property {{passed: number, failed: number, skipped: number}} summary
 * @property {readonly unknown[]} checks
 */

/** @param {unknown} result @returns {result is TckReport} */
function isTckReport(result) {
  if (!result || typeof result !== 'object' || !('summary' in result)) return false;
  const stats = result.summary;
  return Boolean(stats && typeof stats === 'object' &&
    'passed' in stats && typeof stats.passed === 'number' &&
    'failed' in stats && typeof stats.failed === 'number' &&
    'skipped' in stats && typeof stats.skipped === 'number' &&
    'ok' in result && typeof result.ok === 'boolean' &&
    'provider' in result && typeof result.provider === 'string' &&
    'contract' in result && typeof result.contract === 'string' &&
    'checks' in result && Array.isArray(result.checks));
}

test('official plugin-lifecycle@0.2 TCK runs against an isolated offline provider and disposable adopted plugin', {
  skip: !requested && !available && 'Optional Harness SPI checkout with the lifecycle catalog is unavailable',
}, t => {
  assert.ok(available, 'Expected a Harness SPI checkout containing the lifecycle contract and TCK');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-conformance-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'spi-home');
  const workspace = path.join(root, 'sample');
  const catalog = path.join(root, 'catalog');
  fs.mkdirSync(home, { mode: 0o700 });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ spiVersion: '0.2', catalogMode: 'local-only' }));
  fs.mkdirSync(path.join(workspace, '.claude-plugin'), { recursive: true });
  // A fixture without a Helms-AI source cannot initiate remote release verification.
  const file = path.join(workspace, '.claude-plugin/plugin.json');
  const original = JSON.stringify({ name: 'sample', version: '0.1.0' });
  fs.writeFileSync(file, original);
  fileTransaction.apply(workspace, planAdoption(workspace));
  const before = readAdoptionFiles(workspace);
  const env = {
    HOME: root, TMPDIR: root, XDG_CONFIG_HOME: root, HARNESS_SPI_HOME: home,
    HARNESS_SPI_CATALOG_DIR: catalog, PLUGIN_FORGE_DISABLE_NPX_FALLBACK: '1',
    // Both CLI and registered provider have absolute Node paths. No gh, curl or user tools.
    PATH: path.join(root, 'empty-bin'),
  };

  /** @param {string[]} args @returns {string} */
  function run(args) {
    const result = spawnSync(process.execPath, args, { cwd: workspace, env, encoding: 'utf8', timeout: 60_000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout;
  }

  // Build from the official source into scratch space, never the checkout's dist/catalog.
  run(['--input-type=module', '--eval',
    'const { buildCatalog } = await import(process.argv[2]); buildCatalog(process.argv[1]);',
    catalog, pathToFileURL(compiler).href]);
  run([forge, 'spi', 'register']);
  assert.ok(fs.existsSync(path.join(home, 'contracts', contract, 'providers/plugin-forge.json')));
  const output = run([cli, 'verify', contract, 'plugin-forge', '--workspace', workspace, '--json']);
  /** @type {unknown} */
  const result = JSON.parse(output);
  assert.ok(isTckReport(result), 'Unexpected TCK report');
  assert.equal(result.contract, contract);
  assert.equal(result.provider, 'plugin-forge');
  assert.equal(result.ok, true, JSON.stringify(result.checks));
  assert.equal(result.summary.failed, 0);
  assert.equal(result.summary.skipped, 0);
  assert.ok(result.summary.passed >= 17);
  t.diagnostic(`${result.summary.passed} official lifecycle checks passed, none skipped.`);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.deepEqual(readAdoptionFiles(workspace), before);
  assert.equal(fs.existsSync(path.join(workspace, 'CHANGELOG.md')), false);
});
