// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  getPluginLifecycleProviderStatus, registerPluginLifecycleProvider, unregisterPluginLifecycleProvider,
  PLUGIN_LIFECYCLE_CONTRACT, PLUGIN_LIFECYCLE_V2_CONTRACT, PLUGIN_LIFECYCLE_V2_FEATURES,
  PLUGIN_LIFECYCLE_V2_VERSION, SpiSingletonPort,
} from '../lib/spi-port.mjs';

/** @param {import('node:test').TestContext} t @returns {NodeJS.ProcessEnv} */
function environment(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-registration-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { HOME: dir, HARNESS_SPI_HOME: path.join(dir, 'isolated-spi') };
}

/** @param {NodeJS.ProcessEnv} env @param {readonly string[]} requiredFeatures */
function selection(env, requiredFeatures) {
  return new SpiSingletonPort({
    contractId: PLUGIN_LIFECYCLE_V2_CONTRACT, contractVersion: PLUGIN_LIFECYCLE_V2_VERSION,
    contractRange: '^0.2.0', bindEnvVar: 'HARNESS_SPI_BIND_PLUGIN_LIFECYCLE_V0_2',
    env, requiredFeatures,
  });
}

test('registration retains legacy fields and installs both advertised channels in isolation', t => {
  const env = environment(t);
  const reg = registerPluginLifecycleProvider({ env });
  assert.ok(reg.file && reg.v2.file && reg.descriptor && reg.v2.descriptor);
  assert.notEqual(reg.file, reg.v2.file);
  const status = getPluginLifecycleProviderStatus({ env });
  assert.equal(status.contract, PLUGIN_LIFECYCLE_CONTRACT);
  assert.equal(status.v2.contract, PLUGIN_LIFECYCLE_V2_CONTRACT);
  assert.deepEqual(status.descriptor, reg.descriptor);
  assert.deepEqual(status.v2.descriptor, reg.v2.descriptor);
  const manifest = JSON.parse(fs.readFileSync(new URL('../capabilities.json', import.meta.url), 'utf8'));
  for (const [i, channel] of [status, status.v2].entries()) {
    assert.ok(channel.registered);
    assert.ok(channel.descriptor?.exec?.args?.[0]);
    const descriptor = channel.descriptor;
    assert.equal(descriptor.id, 'plugin-forge');
    assert.equal(descriptor.contract, manifest.provides[i].contract);
    assert.equal(descriptor.contractVersion, manifest.provides[i].contractVersion);
    assert.deepEqual(descriptor.features, manifest.provides[i].features);
    const launcher = i === 0 ? 'spi-plugin-lifecycle.mjs' : 'spi-lifecycle-v2.mts';
    assert.equal(channel.descriptor.exec.args[0], path.resolve('scripts', launcher));
    assert.equal(fs.existsSync(channel.descriptor.exec.args[0]), true);
  }
  assert.deepEqual(selection(env, ['apply', 'verify-release']).explain().winner?.features, PLUGIN_LIFECYCLE_V2_FEATURES);
  const legacy = new SpiSingletonPort({
    env, contractId: PLUGIN_LIFECYCLE_CONTRACT, contractVersion: '0.1.0', contractRange: '^0.1.0',
    requiredFeatures: ['audit'], bindEnvVar: 'HARNESS_SPI_BIND_PLUGIN_LIFECYCLE_V0_1',
  });
  assert.equal(legacy.resolvedProviderId(), 'plugin-forge');
  assert.equal(selection(env, ['vendor']).hasProvider(), false);
  const removed = unregisterPluginLifecycleProvider({ env });
  assert.equal(removed.removed, true);
  assert.equal(removed.v2.removed, true);
  assert.equal(getPluginLifecycleProviderStatus({ env }).registered, false);
  assert.equal(getPluginLifecycleProviderStatus({ env }).v2.registered, false);
  assert.equal(unregisterPluginLifecycleProvider({ env }).v2.removed, false);
});

test('v2 requires inspect, diff and plan and negotiates optional features without falling back to v1', t => {
  const env = environment(t);
  const reg = registerPluginLifecycleProvider({ env });
  assert.ok(reg.v2.file && reg.v2.descriptor);
  for (const features of [undefined, [], ['inspect', 'diff'], ['inspect', 'diff', 'plan']]) {
    fs.writeFileSync(reg.v2.file, JSON.stringify({ ...reg.v2.descriptor, features }));
    assert.equal(selection(env, []).hasProvider(), features?.length === 3);
    assert.equal(selection(env, ['apply']).explain().candidates[0]?.reason, 'missing-feature');
  }
  registerPluginLifecycleProvider({ env, enabled: false });
  assert.equal(selection(env, []).hasProvider(), false);
  assert.equal(getPluginLifecycleProviderStatus({ env }).descriptor?.enabled, false);
  fs.unlinkSync(reg.v2.file);
  assert.equal(getPluginLifecycleProviderStatus({ env }).registered, true);
  assert.equal(getPluginLifecycleProviderStatus({ env }).v2.registered, false);
  assert.equal(selection(env, []).hasProvider(), false);
});

test('disabled registration leaves both channels untouched', t => {
  const env = environment(t);
  env['PLUGIN_FORGE_DISABLE_SPI_REGISTER'] = '1';
  const result = registerPluginLifecycleProvider({ env });
  assert.equal(result.skipped, true);
  assert.equal(result.v2.skipped, true);
  assert.equal(getPluginLifecycleProviderStatus({ env }).registered, false);
  assert.equal(getPluginLifecycleProviderStatus({ env }).v2.registered, false);
});

test('linked checkouts cannot replace or remove the default registrations', async t => {
  const env = environment(t);
  const home = env['HOME'];
  assert.ok(home);
  env['HARNESS_SPI_HOME'] = path.join(home, '.config', 'harness-spi');
  const checkout = path.join(home, 'disposable');
  fs.mkdirSync(path.join(checkout, 'lib'), { recursive: true });
  fs.copyFileSync('lib/spi-port.mjs', path.join(checkout, 'lib/spi-port.mjs'));
  fs.copyFileSync('package.json', path.join(checkout, 'package.json'));
  fs.writeFileSync(path.join(checkout, '.git'), 'gitdir: ../.git/worktrees/disposable\n');
  /** @type {typeof import('../lib/spi-port.mjs')} */
  const linked = await import(pathToFileURL(path.join(checkout, 'lib/spi-port.mjs')).href);
  const status = linked.getPluginLifecycleProviderStatus({ env });
  for (const channel of [status, status.v2]) {
    fs.mkdirSync(path.dirname(channel.descriptorPath), { recursive: true });
    fs.writeFileSync(channel.descriptorPath, 'persistent');
  }
  assert.equal(linked.registerPluginLifecycleProvider({ env }).reason, 'linked-worktree-without-isolated-spi-home');
  assert.equal(linked.unregisterPluginLifecycleProvider({ env }).skipped, true);
  for (const channel of [status, status.v2]) assert.equal(fs.readFileSync(channel.descriptorPath, 'utf8'), 'persistent');
});
