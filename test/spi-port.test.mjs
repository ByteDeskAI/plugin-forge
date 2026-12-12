import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditPlugin } from '../lib/audit.mjs';
import { setupRepoGithub } from '../lib/deploy.mjs';
import { initPlugin, wireRulebook } from '../lib/scaffold.mjs';
import {
  getPluginLifecycleProviderStatus,
  isIsolatedTestEnvironment,
  PLUGIN_LIFECYCLE_CONTRACT,
  registerPluginLifecycleProvider,
  RULEBOOK_ENGINE_CONTRACT,
  SECRET_PROVIDER_CONTRACT,
  SecretProviderPort,
  RulebookEnginePort,
  unregisterPluginLifecycleProvider,
} from '../lib/spi-port.mjs';
import { syncRules } from '../lib/sync.mjs';
import { handlePluginLifecycleRequest } from '../scripts/spi-plugin-lifecycle.mjs';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeExecProviderDescriptor(spiHome, contractId, descriptor) {
  const dir = path.join(spiHome, 'contracts', contractId, 'providers');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${descriptor.id}.json`);
  fs.writeFileSync(file, `${JSON.stringify(descriptor, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.chmodSync(file, 0o600);
  return file;
}

function makeMockExecScript(dir, filename, handlerBody) {
  const file = path.join(dir, filename);
  fs.writeFileSync(
    file,
    `#!/usr/bin/env node
import fs from 'node:fs';
const req = JSON.parse(fs.readFileSync(0, 'utf8').trim() || '{}');
const { id = 'req', op = '', params = {} } = req;
function reply(payload) {
  process.stdout.write(JSON.stringify({ spi: '0.2', id, ...payload }) + '\\n');
}
function dispatch() {
${handlerBody}
}
dispatch();
`,
    { encoding: 'utf8', mode: 0o755 },
  );
  fs.chmodSync(file, 0o755);
  return file;
}

test('zero-provider fallback: wireRulebook, syncRules, setupRepoGithub, and auditPlugin work with empty HARNESS_SPI_HOME', () => {
  const root = makeTmpDir('pf-zero-spi-');
  const spiHome = path.join(root, 'empty-spi-home');
  const repoDir = path.join(root, 'demo-plugin');
  const env = {
    ...process.env,
    HOME: root,
    HARNESS_SPI_HOME: spiHome,
    PATH: '',
    PLUGIN_FORGE_DISABLE_NPX_FALLBACK: '1',
  };

  try {
    const initRes = initPlugin({
      targetDir: repoDir,
      name: 'zero-spi-demo',
      customDomain: 'zero-spi.helms.ai',
      withSite: true,
      withRulebook: true,
      env,
    });
    assert.equal(initRes.ok, true);
    assert.equal(initRes.rulebook.mode, 'portable-fallback');
    assert.equal(initRes.rulebook.synced, false);
    assert.ok(fs.existsSync(path.join(repoDir, '.rules', 'config.json')));

    // Add a mock embedded .rules/sync.mjs to verify syncRules zero-provider fallback
    fs.writeFileSync(
      path.join(repoDir, '.rules', 'sync.mjs'),
      'process.stdout.write(JSON.stringify({ ok: true, inSync: true, source: "embedded" }));\n',
      'utf8',
    );
    const syncRes = syncRules({ repoDir, check: true, env });
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.mode, 'embedded-sync');
    assert.equal(syncRes.result.source, 'embedded');

    const ghPlan = setupRepoGithub({ repoDir, dryRun: true, env });
    assert.equal(ghPlan.ok, true);
    assert.equal(ghPlan.mode, 'dispatch');
    assert.equal(ghPlan.vault.repository, 'Helms-AI/plugin-deploy-vault');
    assert.equal(ghPlan.includeVendor, false);

    const audit = auditPlugin({ repoDir, runValidate: false, env });
    assert.equal(audit.ok, true);
    assert.equal(audit.secretProvider.available, false);
    assert.equal(audit.secretProvider.fallback, 'local-vault-defaults');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('zero-provider PATH fallback: wireRulebook uses rulebook on PATH when zero SPI providers exist', () => {
  const root = makeTmpDir('pf-path-rb-');
  const spiHome = path.join(root, 'empty-spi-home');
  const binDir = path.join(root, 'bin');
  const repoDir = path.join(root, 'path-demo');
  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });

  const logFile = path.join(root, 'path-calls.log');
  const fakeBin = path.join(binDir, 'rulebook');
  fs.writeFileSync(
    fakeBin,
    `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(args) + '\\n');
const repoIdx = args.indexOf('--repo');
const repo = repoIdx >= 0 ? args[repoIdx + 1] : process.cwd();
if (args[0] === 'init') {
  fs.mkdirSync(path.join(repo, '.rules'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.rules', 'sync.mjs'), 'process.stdout.write(JSON.stringify({ ok: true }));\\n');
}
if (args[0] === 'hub' && args[1] === 'subscribe') {
  fs.writeFileSync(path.join(repo, '.rules', 'config.json'), JSON.stringify({ version: 3, hubs: [{ enabled: true, name: 'plugin-site-rulebook-hub' }] }));
}
process.stdout.write(JSON.stringify({ ok: true }));
`,
    { encoding: 'utf8', mode: 0o755 },
  );
  fs.chmodSync(fakeBin, 0o755);

  const env = {
    ...process.env,
    HOME: root,
    HARNESS_SPI_HOME: spiHome,
    PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}`,
  };

  try {
    const wired = wireRulebook(repoDir, { pack: 'plugin-full', env });
    assert.equal(wired.ok, true);
    assert.equal(wired.mode, 'path-fallback');
    assert.equal(wired.synced, true);
    assert.equal(wired.cli, fakeBin);
    const logged = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(logged[0][0], 'init');
    assert.equal(logged[1][0], 'hub');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('swapped mock providers: rulebook-engine@0.1 selects highest priority exec provider and supports env binding swap', () => {
  const root = makeTmpDir('pf-swap-rb-');
  const spiHome = path.join(root, 'spi-home');
  const repoDir = path.join(root, 'repo');
  fs.mkdirSync(repoDir, { recursive: true });

  const lowScript = makeMockExecScript(
    root,
    'rb-low.mjs',
    `
    if (op === 'status') return reply({ provider: 'rb-low', ok: true, result: { initialized: true, inSync: true, ruleCount: 2 } });
    if (op === 'effective-rules') return reply({ provider: 'rb-low', ok: true, result: { scope: 'merged', rules: [{ id: 'low-1', scope: 'project', title: 'Low', severity: 'info' }] } });
    if (op === 'subscribe') return reply({ provider: 'rb-low', ok: true, result: { subscribed: true, source: params.source, addedRules: ['low-1'] } });
    if (op === 'sync') return reply({ provider: 'rb-low', ok: true, result: { synced: true, updatedFiles: ['CLAUDE.md'] } });
    return reply({ provider: 'rb-low', ok: false, error: { code: 'UNSUPPORTED_OP', message: 'unsupported' } });
    `,
  );
  const highScript = makeMockExecScript(
    root,
    'rb-high.mjs',
    `
    if (op === 'status') return reply({ provider: 'rb-high', ok: true, result: { initialized: true, inSync: true, ruleCount: 7 } });
    if (op === 'effective-rules') return reply({ provider: 'rb-high', ok: true, result: { scope: 'merged', rules: [{ id: 'high-1', scope: 'project', title: 'High', severity: 'error' }] } });
    if (op === 'subscribe') return reply({ provider: 'rb-high', ok: true, result: { subscribed: true, source: params.source, addedRules: ['high-1'] } });
    if (op === 'sync') return reply({ provider: 'rb-high', ok: true, result: { synced: true, updatedFiles: ['AGENTS.md'] } });
    return reply({ provider: 'rb-high', ok: false, error: { code: 'UNSUPPORTED_OP', message: 'unsupported' } });
    `,
  );

  writeExecProviderDescriptor(spiHome, RULEBOOK_ENGINE_CONTRACT, {
    spiVersion: '0.2',
    contract: RULEBOOK_ENGINE_CONTRACT,
    contractVersion: '0.1.0',
    id: 'rb-low',
    priority: 50,
    features: ['status', 'effective-rules', 'sync', 'subscribe'],
    transport: 'exec',
    exec: { command: process.execPath, args: [lowScript] },
  });
  writeExecProviderDescriptor(spiHome, RULEBOOK_ENGINE_CONTRACT, {
    spiVersion: '0.2',
    contract: RULEBOOK_ENGINE_CONTRACT,
    contractVersion: '0.1.0',
    id: 'rb-high',
    priority: 200,
    features: ['status', 'effective-rules', 'sync', 'subscribe'],
    transport: 'exec',
    exec: { command: process.execPath, args: [highScript] },
  });

  const baseEnv = { ...process.env, HOME: root, HARNESS_SPI_HOME: spiHome };

  try {
    const wireHigh = wireRulebook(repoDir, { pack: 'plugin-full', env: baseEnv });
    assert.equal(wireHigh.ok, true);
    assert.equal(wireHigh.mode, 'spi');
    assert.equal(wireHigh.provider, 'rb-high');
    assert.equal(wireHigh.status.ruleCount, 7);
    assert.equal(wireHigh.effectiveRules.rules[0].id, 'high-1');

    // Swap active provider via env binding without changing code
    const swappedEnv = { ...baseEnv, HARNESS_SPI_BIND_RULEBOOK_ENGINE_V0_1: 'rb-low' };
    const syncLow = syncRules({ repoDir, check: true, env: swappedEnv });
    assert.equal(syncLow.ok, true);
    assert.equal(syncLow.mode, 'spi');
    assert.equal(syncLow.provider, 'rb-low');
    assert.equal(syncLow.status.ruleCount, 2);
    assert.deepEqual(syncLow.result.updatedFiles, ['CLAUDE.md']);

    // Programmatic DI mock swap
    const injectedSync = syncRules({
      repoDir,
      env: baseEnv,
      rulebookProvider: {
        id: 'injected-rb',
        invoke: (op) => {
          if (op === 'status') return { initialized: true, inSync: true, ruleCount: 1 };
          if (op === 'effective-rules') return { scope: 'merged', rules: [] };
          if (op === 'sync') return { synced: true, updatedFiles: ['injected.md'] };
          return { ok: false, error: { code: 'UNSUPPORTED_OP', message: 'unsupported' } };
        },
      },
    });
    assert.equal(injectedSync.ok, true);
    assert.equal(injectedSync.provider, 'injected-rb');
    assert.deepEqual(injectedSync.result.updatedFiles, ['injected.md']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('swapped mock providers: secret-provider@0.1 supports provision, resolve-env fallback, and fail-closed on locked backend', () => {
  const root = makeTmpDir('pf-swap-secret-');
  const spiHome = path.join(root, 'spi-home');
  const repoDir = path.join(root, 'secret-demo');

  try {
    initPlugin({
      targetDir: repoDir,
      name: 'secret-demo',
      customDomain: 'secret-demo.helms.ai',
      withSite: true,
      withRulebook: false,
      env: { ...process.env, HOME: root, HARNESS_SPI_HOME: spiHome, PATH: '' },
    });

    // 1. Provider with provision support
    const provScript = makeMockExecScript(
      root,
      'sec-prov.mjs',
      `
      if (op === 'health') return reply({ provider: 'sec-prov', ok: true, result: { ok: true, status: 'healthy', backend: 'infisical' } });
      if (op === 'provision') return reply({ provider: 'sec-prov', ok: true, result: { provisioned: true, names: params.names, target: params.target, message: 'Provisioned via Infisical' } });
      if (op === 'resolve-env') return reply({ provider: 'sec-prov', ok: true, result: { env: {}, resolvedNames: [], backend: 'infisical' } });
      if (op === 'list-names') return reply({ provider: 'sec-prov', ok: true, result: { names: ['CLOUDFLARE_API_TOKEN'], backend: 'infisical' } });
      return reply({ provider: 'sec-prov', ok: false, error: { code: 'UNSUPPORTED_OP', message: 'unsupported' } });
      `,
    );

    // 2. Alternate provider without provision (falls back to resolve-env)
    const resolveOnlyScript = makeMockExecScript(
      root,
      'sec-resolve.mjs',
      `
      if (op === 'health') return reply({ provider: 'sec-resolve', ok: true, result: { ok: true, status: 'healthy', backend: 'os-keychain' } });
      if (op === 'resolve-env') {
        const outEnv = {};
        for (const n of params.names || []) outEnv[n] = 'mock-secret-value';
        return reply({ provider: 'sec-resolve', ok: true, result: { env: outEnv, resolvedNames: params.names || [], missingNames: [], backend: 'os-keychain' } });
      }
      if (op === 'list-names') return reply({ provider: 'sec-resolve', ok: true, result: { names: ['CLOUDFLARE_API_TOKEN'], backend: 'os-keychain' } });
      return reply({ provider: 'sec-resolve', ok: false, error: { code: 'UNSUPPORTED_OP', message: 'provision unsupported' } });
      `,
    );

    // 3. Locked provider -> MUST fail-closed
    const lockedScript = makeMockExecScript(
      root,
      'sec-locked.mjs',
      `
      if (op === 'health') return reply({ provider: 'sec-locked', ok: true, result: { ok: false, status: 'locked', backend: 'vault', detail: 'Unlock required' } });
      return reply({ provider: 'sec-locked', ok: false, error: { code: 'PERMISSION_DENIED', message: 'Vault is locked' } });
      `,
    );

    writeExecProviderDescriptor(spiHome, SECRET_PROVIDER_CONTRACT, {
      spiVersion: '0.2',
      contract: SECRET_PROVIDER_CONTRACT,
      contractVersion: '0.1.0',
      id: 'sec-prov',
      priority: 200,
      features: ['health', 'resolve-env', 'list-names', 'provision'],
      transport: 'exec',
      exec: { command: process.execPath, args: [provScript] },
    });
    writeExecProviderDescriptor(spiHome, SECRET_PROVIDER_CONTRACT, {
      spiVersion: '0.2',
      contract: SECRET_PROVIDER_CONTRACT,
      contractVersion: '0.1.0',
      id: 'sec-resolve',
      priority: 100,
      features: ['health', 'resolve-env', 'list-names'],
      transport: 'exec',
      exec: { command: process.execPath, args: [resolveOnlyScript] },
    });
    writeExecProviderDescriptor(spiHome, SECRET_PROVIDER_CONTRACT, {
      spiVersion: '0.2',
      contract: SECRET_PROVIDER_CONTRACT,
      contractVersion: '0.1.0',
      id: 'sec-locked',
      priority: 50,
      features: ['health', 'resolve-env', 'list-names'],
      transport: 'exec',
      exec: { command: process.execPath, args: [lockedScript] },
    });

    const baseEnv = { ...process.env, HOME: root, HARNESS_SPI_HOME: spiHome };

    const provRes = setupRepoGithub({ repoDir, dryRun: true, env: baseEnv });
    assert.equal(provRes.ok, true);
    assert.equal(provRes.mode, 'spi-provision');
    assert.equal(provRes.provider, 'sec-prov');
    assert.equal(provRes.backend, 'infisical');
    assert.equal(provRes.includeVendor, false);
    assert.ok(!provRes.provisioned.includes('APP_PRIVATE_KEY'));
    assert.ok(!provRes.provisioned.includes('HELMS_MARKETPLACE_APP_PRIVATE_KEY'));

    // Swap to resolve-only provider and ensure dryRun never leaks secret values
    const resolveEnv = { ...baseEnv, HARNESS_SPI_BIND_SECRET_PROVIDER_V0_1: 'sec-resolve' };
    const resEnvPlan = setupRepoGithub({ repoDir, dryRun: true, env: resolveEnv });
    assert.equal(resEnvPlan.ok, true);
    assert.equal(resEnvPlan.mode, 'spi-resolve-env');
    assert.equal(resEnvPlan.provider, 'sec-resolve');
    assert.equal(resEnvPlan.backend, 'os-keychain');
    assert.ok(resEnvPlan.resolvedNames.includes('CLOUDFLARE_API_TOKEN'));
    assert.equal(JSON.stringify(resEnvPlan).includes('mock-secret-value'), false);

    // Swap to locked provider and verify fail-closed
    const lockedEnv = { ...baseEnv, HARNESS_SPI_BIND_SECRET_PROVIDER_V0_1: 'sec-locked' };
    const lockedRes = setupRepoGithub({ repoDir, dryRun: true, env: lockedEnv });
    assert.equal(lockedRes.ok, false);
    assert.equal(lockedRes.failClosed, true);
    assert.equal(lockedRes.provider, 'sec-locked');

    const auditLocked = auditPlugin({ repoDir, checkSecrets: true, env: lockedEnv });
    assert.equal(auditLocked.ok, false);
    assert.equal(auditLocked.secretProvider.available, true);
    assert.equal(auditLocked.secretProvider.ok, false);
    assert.equal(auditLocked.secretProvider.status, 'locked');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('registration isolation guard: test environment without HARNESS_SPI_HOME never clobbers ~/.config/harness-spi/', () => {
  const realDefault = path.join(os.homedir(), '.config', 'harness-spi', 'contracts', PLUGIN_LIFECYCLE_CONTRACT, 'providers', 'plugin-forge.json');
  const existedBefore = fs.existsSync(realDefault);
  const beforeContent = existedBefore ? fs.readFileSync(realDefault, 'utf8') : null;

  const customEnv = {
    ...process.env,
    PLUGIN_FORGE_HOME: '/tmp/isolated-plugin-forge-home',
  };
  delete customEnv.HARNESS_SPI_HOME;
  delete customEnv.XDG_CONFIG_HOME;

  assert.equal(isIsolatedTestEnvironment(customEnv), true);
  const reg = registerPluginLifecycleProvider({ env: customEnv });
  assert.equal(reg.ok, true);
  assert.equal(reg.skipped, true);
  assert.equal(reg.reason, 'isolated-test-home-without-spi-home');

  const unreg = unregisterPluginLifecycleProvider({ env: customEnv });
  assert.equal(unreg.ok, true);
  assert.equal(unreg.skipped, true);

  if (existedBefore) {
    assert.equal(fs.readFileSync(realDefault, 'utf8'), beforeContent);
  } else {
    assert.equal(fs.existsSync(realDefault), false);
  }
});

test('plugin-lifecycle@0.1 provider passes all operations and harness-spi TCK in isolated HARNESS_SPI_HOME', () => {
  const root = makeTmpDir('pf-tck-');
  const spiHome = path.join(root, 'spi-home');
  const scratchRepo = path.join(root, 'scratch-plugin');
  const env = {
    ...process.env,
    HARNESS_SPI_HOME: spiHome,
    PATH: process.env.PATH || '',
    PLUGIN_FORGE_DISABLE_NPX_FALLBACK: '1',
  };

  try {
    const reg = registerPluginLifecycleProvider({ env });
    assert.equal(reg.ok, true);
    assert.equal(reg.skipped, undefined);
    assert.ok(fs.existsSync(reg.file));

    const status = getPluginLifecycleProviderStatus({ env });
    assert.equal(status.registered, true);
    assert.equal(status.descriptor.id, 'plugin-forge');

    // Direct exec handler coverage across all ops
    assert.equal(handlePluginLifecycleRequest({ op: 'spi.ping', params: {} }, { env }).result.pong, true);
    assert.equal(handlePluginLifecycleRequest({ op: 'audit', params: {} }, { env }).error.code, 'INVALID_PARAMS');
    assert.equal(handlePluginLifecycleRequest({ op: 'unknown_op', params: {} }, { env }).error.code, 'UNSUPPORTED_OP');

    const scaffolded = handlePluginLifecycleRequest(
      { op: 'scaffold', params: { name: 'tck-sample', dir: scratchRepo } },
      { env },
    );
    assert.equal(scaffolded.ok, true);
    assert.ok(scaffolded.result.createdFiles.includes('.claude-plugin/plugin.json'));

    const bumped = handlePluginLifecycleRequest(
      { op: 'bump-version', params: { repoRoot: scratchRepo, version: '0.2.0', dryRun: true } },
      { env },
    );
    assert.equal(bumped.ok, true);
    assert.equal(bumped.result.oldVersion, '0.1.0');
    assert.equal(bumped.result.newVersion, '0.2.0');

    const vendored = handlePluginLifecycleRequest(
      { op: 'vendor', params: { repoRoot: process.cwd(), checkOnly: true } },
      { env },
    );
    assert.equal(vendored.ok, true);
    assert.ok(vendored.result.vendoredCount > 0);

    // Run official harness-spi TCK against isolated HARNESS_SPI_HOME if harness-spi repo is present locally
    const harnessSpiCli = path.resolve(process.cwd(), '..', 'harness-spi', 'scripts', 'harness-spi.mts');
    if (fs.existsSync(harnessSpiCli)) {
      const tckStdout = execFileSync(
        process.execPath,
        [harnessSpiCli, 'verify', PLUGIN_LIFECYCLE_CONTRACT, 'plugin-forge', '--workspace', process.cwd(), '--json'],
        { env, encoding: 'utf8' },
      );
      const tckResult = JSON.parse(tckStdout);
      assert.equal(tckResult.ok, true, `TCK failed: ${JSON.stringify(tckResult.checks, null, 2)}`);
      assert.equal(tckResult.summary.failed, 0);
      assert.ok(tckResult.summary.passed >= 7);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
