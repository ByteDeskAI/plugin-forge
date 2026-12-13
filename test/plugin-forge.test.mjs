import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { addSite, initPlugin } from '../lib/scaffold.mjs';
import { bumpVersion, computeNextVersion, readVersionState } from '../lib/version.mjs';
import { auditPlugin, deployPlan } from '../lib/audit.mjs';
import { syncRules } from '../lib/sync.mjs';
import { configureRepoDeploy, renderDependabotConfig, renderLocalSyncDepsWorkflow, setupRepoGithub, validateRepoDeploy } from '../lib/deploy.mjs';
import { handleJsonRpcMessage } from '../lib/mcp.mjs';

const publicHub = 'rulebook-global-hub';
const publicRemote = 'https://github.com/ryanhelms/rulebook-global-hub.git';
const publicPacks = ['plugin-full'];
const publicSubscription = {
  enabled: true, name: publicHub, remote: publicRemote, packs: publicPacks, include: [], exclude: [],
};
const publicSite = { hub: publicHub, remote: publicRemote, packs: publicPacks, checkInCi: true };

test('Forge and its bundled site use only the locked public plugin-full subscription', () => {
  const config = JSON.parse(fs.readFileSync('.rules/config.json', 'utf8'));
  const lock = JSON.parse(fs.readFileSync('.rules/hub-lock.json', 'utf8'));
  assert.deepEqual(config.hubs, [publicSubscription]);
  assert.equal(config.claudeShim, 'rules');
  assert.ok(fs.existsSync('.claude/rules/rulebook-agent-instructions.md'));
  assert.equal(fs.existsSync('CLAUDE.md'), false);
  for (const site of ['site', 'templates/site']) {
    const deploy = JSON.parse(fs.readFileSync(path.join(site, 'deploy.config.json'), 'utf8'));
    assert.deepEqual(deploy.rulebook, publicSite);
  }
  assert.deepEqual(Object.keys(lock.hubs), [publicHub]);
  assert.deepEqual(lock.resolvedOrder, [publicHub]);
  assert.equal(lock.hubs[publicHub].remote, publicRemote);
  assert.deepEqual(lock.hubs[publicHub].packs, publicPacks);
  assert.deepEqual(lock.hubs[publicHub].parents, []);
  assert.match(lock.hubs[publicHub].commit, /^[a-f0-9]{40}$/);
  const files = fs.readdirSync('.rules/hub', { recursive: true, withFileTypes: true })
    .filter((file) => !file.isDirectory())
    .map((file) => path.relative('.rules', path.join(file.parentPath, file.name)).split(path.sep).join('/'));
  assert.ok(files.length > 0);
  assert.deepEqual(files.sort(), Object.keys(lock.files).sort());
  for (const [rel, file] of Object.entries(lock.files)) {
    assert.equal(file.hub, publicHub);
    assert.deepEqual(file.viaHubs, []);
    assert.match(file.source, /^(rules\/(global|stacks|workflows)\/[\w-]+\.md|policies\/git-guardrails\.json)$/);
    assert.equal(rel, `hub/${publicHub}/${file.source.replace(/^rules\//, '')}`);
    const bytes = fs.readFileSync(path.join('.rules', rel));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256, rel);
  }
});

test('new headless plugins use the same portable subscription as the site starter', () => {
  const dir = makeTmpDir('plugin-forge-headless-');
  try {
    const env = { HOME: dir, HARNESS_SPI_HOME: path.join(dir, 'empty'), PATH: '', PLUGIN_FORGE_DISABLE_NPX_FALLBACK: '1' };
    const result = initPlugin({ targetDir: dir, name: 'headless', withSite: false, env });
    assert.equal(result.rulebook.mode, 'portable-fallback');
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.rules', 'config.json'), 'utf8'));
    assert.deepEqual(cfg.hubs, [publicSubscription]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('computeNextVersion handles patch, minor, major, and explicit semver', () => {
  assert.equal(computeNextVersion('0.1.0', 'patch'), '0.1.1');
  assert.equal(computeNextVersion('0.1.0', 'minor'), '0.2.0');
  assert.equal(computeNextVersion('0.1.0', 'major'), '1.0.0');
  assert.equal(computeNextVersion('0.1.0', '2.5.3'), '2.5.3');
});

test('initPlugin scaffolds multi-harness manifests, self-contained local deploy workflows, site/, and rulebook config', () => {
  const dir = makeTmpDir('plugin-forge-init-');
  try {
    const res = initPlugin({
      targetDir: dir,
      name: 'demo-tool',
      description: 'Demo plugin for automated tests.',
      customDomain: 'demo-tool.helms.ai',
      withSite: true,
      withRulebook: true,
    });
    assert.equal(res.ok, true);
    assert.equal(res.name, 'demo-tool');
    assert.ok(fs.existsSync(path.join(dir, '.claude-plugin', 'plugin.json')));
    assert.ok(fs.existsSync(path.join(dir, '.codex-plugin', 'plugin.json')));
    assert.ok(fs.existsSync(path.join(dir, '.antigravity-plugin', 'plugin.json')));
    assert.ok(fs.existsSync(path.join(dir, 'vendor.json')));
    assert.ok(fs.existsSync(path.join(dir, 'site', 'deploy.config.json')));
    assert.ok(fs.existsSync(path.join(dir, 'site', 'plugin.site.json')));
    assert.ok(fs.existsSync(path.join(dir, 'site', 'wrangler.jsonc')));
    assert.ok(fs.existsSync(path.join(dir, 'site', '.npmrc')));
    assert.ok(fs.existsSync(path.join(dir, '.github', 'workflows', 'deploy-site.yml')));
    assert.ok(fs.existsSync(path.join(dir, '.github', 'workflows', 'sync-ryanhelms-deps.yml')));
    assert.ok(fs.existsSync(path.join(dir, '.github', 'workflows', 'vendor.yml')));
    assert.ok(fs.existsSync(path.join(dir, '.rules', 'config.json')));
    assert.ok(fs.existsSync(path.join(dir, '.githooks', 'pre-commit')));
    assert.ok((fs.statSync(path.join(dir, '.githooks', 'pre-commit')).mode & 0o111) !== 0);
    assert.ok(!fs.existsSync(path.join(dir, 'site', '.githooks')));
    assert.ok(fs.existsSync(path.join(dir, 'site', 'scripts', 'check-rules.mjs')));
    assert.ok(fs.existsSync(path.join(dir, 'site', 'scripts', 'check-docs-precommit.mjs')));
    assert.ok(fs.existsSync(path.join(dir, 'site', 'scripts', 'install-hooks.mjs')));
    assert.ok(fs.existsSync(path.join(dir, 'site', 'src', 'precommit.spec.ts')));
    assert.ok(fs.existsSync(path.join(dir, 'docs', 'index.md')));
    assert.ok(fs.existsSync(path.join(dir, 'docs', 'log.md')));
    assert.ok(fs.existsSync(path.join(dir, 'docs', 'getting-started', 'overview.md')));

    const rulesCfg = JSON.parse(fs.readFileSync(path.join(dir, '.rules', 'config.json'), 'utf8'));
    assert.equal(rulesCfg.version, 3);
    assert.deepEqual(rulesCfg.hubs, [publicSubscription]);
    const deployCfg = JSON.parse(fs.readFileSync(path.join(dir, 'site', 'deploy.config.json'), 'utf8'));
    assert.deepEqual(deployCfg.rulebook, publicSite);
    for (const rel of ['global/security-no-secrets.md', 'workflows/cloudflare-static-deploy.md']) {
      const override = fs.readFileSync(path.join(dir, '.rules', rel), 'utf8');
      assert.ok(override.includes(`overrides: "hub/${publicHub}/${rel}"`));
    }
    assert.equal(deployCfg.repository, 'https://github.com/Helms-AI/demo-tool');
    assert.equal(deployCfg.marketplace, 'Helms-AI/marketplace');
    assert.equal(deployCfg.marketplaceAlias, 'ryanhelms');

    const vendorWf = fs.readFileSync(path.join(dir, '.github', 'workflows', 'vendor.yml'), 'utf8');
    assert.ok(vendorWf.includes('uses: Helms-AI/marketplace/.github/workflows/vendor.yml@main'));
    assert.ok(vendorWf.includes('app-private-key: ${{ secrets.HELMS_MARKETPLACE_APP_PRIVATE_KEY }}'));
    assert.ok(!vendorWf.includes('secrets.APP_PRIVATE_KEY'));
    const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
    const install = fs.readFileSync(path.join(dir, 'docs', 'getting-started', 'installation.md'), 'utf8');
    for (const guide of [readme, install]) {
      assert.ok(guide.includes('claude plugin marketplace add Helms-AI/marketplace'));
      assert.ok(guide.includes('claude plugin install demo-tool@ryanhelms'));
    }
    assert.ok(install.includes('codex plugin marketplace add https://github.com/Helms-AI/marketplace'));
    assert.ok(install.includes('codex plugin add demo-tool@ryanhelms'));

    const deployWf = fs.readFileSync(path.join(dir, '.github', 'workflows', 'deploy-site.yml'), 'utf8');
    assert.ok(!deployWf.includes('/marketplace/.github/workflows/deploy-site.yml'));
    assert.ok(deployWf.includes('validate-deploy-config.mjs'));
    const [build, deploy] = deployWf.split('\n  deploy:\n');
    assert.ok(deploy);
    assert.doesNotMatch(build, /secrets\.CLOUDFLARE_/);
    assert.match(build, /NODE_AUTH_TOKEN: \$\{\{ github.token \}\}/);
    assert.ok(deploy.includes("github.ref == 'refs/heads/main'"));
    assert.ok(deploy.includes("github.repository != 'Helms-AI/plugin-site-template'"));
    assert.ok(deploy.includes("github.event_name != 'pull_request'"));
    assert.ok(deploy.includes('secrets.CLOUDFLARE_API_TOKEN'));
    assert.ok(deploy.includes('secrets.CLOUDFLARE_ACCOUNT_ID'));
    assert.ok(!fs.existsSync(path.join(dir, 'site/scripts/vault-crypto.mjs')));
    assert.doesNotMatch(JSON.stringify(res.requiredSecrets), /PACKAGES_READ_TOKEN|vault/);

    const wrangler = fs.readFileSync(path.join(dir, 'site', 'wrangler.jsonc'), 'utf8');
    assert.ok(wrangler.includes('demo-tool.helms.ai'));
    assert.ok(!/"account_id"\s*:/.test(wrangler));

    const val = validateRepoDeploy({ repoDir: dir, skipRulebook: false });
    assert.equal(val.ok, true, `Unexpected deploy validation errors: ${val.errors.join('; ')}`);
    assert.equal(val.needsUserAction, false);

    const audit = auditPlugin({ repoDir: dir, runValidate: false });
    assert.equal(audit.ok, true, `Unexpected audit errors: ${audit.errors.join('; ')}`);
    assert.equal(audit.hasSite, true);
    assert.ok(audit.requiredSecrets.some(({ name }) => name === 'HELMS_MARKETPLACE_APP_PRIVATE_KEY'));
    assert.ok(!audit.requiredSecrets.some(({ name }) => name === 'APP_PRIVATE_KEY'));

    const plan = setupRepoGithub({ repoDir: dir, dryRun: true });
    assert.equal(plan.mode, 'github');
    assert.equal(plan.repoSlug, 'Helms-AI/demo-tool');
    assert.equal(plan.settingsUrl, 'https://github.com/Helms-AI/demo-tool/settings/secrets/actions');
    assert.doesNotMatch(JSON.stringify(audit.requiredSecrets), /PACKAGES_READ_TOKEN/);
    assert.ok(!('vault' in plan));
    const legacy = vendorWf.replace('secrets.HELMS_MARKETPLACE_APP_PRIVATE_KEY', 'secrets.APP_PRIVATE_KEY');
    fs.writeFileSync(path.join(dir, '.github', 'workflows', 'vendor.yml'), legacy);
    const legacyAudit = auditPlugin({ repoDir: dir });
    assert.ok(legacyAudit.requiredSecrets.some(({ name }) => name === 'APP_PRIVATE_KEY'));
    assert.ok(!legacyAudit.requiredSecrets.some(({ name }) => name === 'HELMS_MARKETPLACE_APP_PRIVATE_KEY'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateRepoDeploy rejects unconfigured templated site until configureRepoDeploy runs', () => {
  const dir = makeTmpDir('plugin-forge-cfg-');
  try {
    // Simulate a fresh clone of plugin-site-template with templated placeholders
    fs.cpSync(path.resolve('templates/site'), dir, {
      recursive: true,
      filter: source => !['node_modules', 'dist', '.wrangler'].includes(path.basename(source)),
    });

    const before = validateRepoDeploy({ repoDir: dir, skipRulebook: true });
    assert.equal(before.ok, false);
    assert.equal(before.needsConfiguration, true);
    assert.equal(before.needsUserAction, true);

    const configured = configureRepoDeploy({
      repoDir: dir,
      pluginName: 'fresh-site',
      repository: 'https://github.com/ryanhelms/fresh-site',
      customDomain: 'fresh-site.helms.ai',
    });
    assert.equal(configured.ok, true);
    assert.equal(configured.config.configured, true);

    const after = validateRepoDeploy({ repoDir: dir, skipRulebook: true });
    assert.equal(after.ok, true, `Errors after configure: ${after.errors.join('; ')}`);
    assert.equal(after.needsConfiguration, false);
    assert.equal(after.needsUserAction, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bumpVersion updates all plugin and site manifests in lockstep and records release note', () => {
  const dir = makeTmpDir('plugin-forge-bump-');
  try {
    initPlugin({ targetDir: dir, name: 'bump-demo', withSite: true, withRulebook: false });
    const lockPath = path.join(dir, 'site', 'package-lock.json');
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    assert.equal(lock.name, 'bump-demo-site');
    assert.equal(lock.packages[''].name, lock.name);
    assert.equal(readVersionState(dir).inSync, true);
    const bumped = bumpVersion({
      repoDir: dir,
      bump: 'minor',
      releaseNote: 'Add Cloudflare versioned site support.',
    });
    assert.equal(bumped.ok, true);
    assert.equal(bumped.from, '0.1.0');
    assert.equal(bumped.to, '0.2.0');
    assert.equal(bumped.updated.length, 7);
    assert.ok(bumped.updated.some(({ file }) => file === 'site/package-lock.json'));

    const state = readVersionState(dir);
    assert.equal(state.inSync, true);
    assert.equal(state.primaryVersion, '0.2.0');

    const siteCfg = JSON.parse(fs.readFileSync(path.join(dir, 'site', 'plugin.site.json'), 'utf8'));
    assert.equal(siteCfg.releases[0].version, '0.2.0');
    assert.equal(siteCfg.releases[0].summary, 'Add Cloudflare versioned site support.');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auditPlugin flags version drift and hardcoded Cloudflare account_id', () => {
  const dir = makeTmpDir('plugin-forge-audit-');
  try {
    initPlugin({ targetDir: dir, name: 'bad-demo', withSite: true, withRulebook: false });
    const pkgPath = path.join(dir, 'site', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.version = '9.9.9';
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

    const wranglerPath = path.join(dir, 'site', 'wrangler.jsonc');
    fs.writeFileSync(wranglerPath, '{"name":"bad","account_id":"12345","assets":{"directory":"./dist"}}\n');

    const audit = auditPlugin({ repoDir: dir, runValidate: false });
    assert.equal(audit.ok, false);
    assert.ok(audit.errors.some((e) => e.includes('Manifest versions disagree')));
    assert.ok(audit.errors.some((e) => e.includes('hardcode account_id')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('addSite discovers existing skills and MCP server into plugin.site.json and validates cleanly', () => {
  const dir = makeTmpDir('plugin-forge-site-');
  try {
    initPlugin({ targetDir: dir, name: 'existing-demo', withSite: false, withRulebook: false });
    const rootUpdates = fs.readFileSync(path.join(dir, '.github/dependabot.yml'), 'utf8');
    assert.ok(rootUpdates.includes('directory: /\n    schedule:'));
    assert.ok(!rootUpdates.includes('registries:'));
    fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { 'existing-demo': {} } }));
    const res = addSite({ repoDir: dir, withRulebook: false });
    assert.equal(res.ok, true);
    const updates = fs.readFileSync(path.join(dir, '.github/dependabot.yml'), 'utf8');
    assert.ok(updates.includes('directory: /\n    schedule:'));
    assert.ok(updates.includes('directory: /site\n    schedule:'));
    const siteCfg = JSON.parse(fs.readFileSync(path.join(dir, 'site', 'plugin.site.json'), 'utf8'));
    assert.ok(siteCfg.capabilities.some((c) => c.kind === 'skill' && c.name === 'existing-demo'));
    assert.ok(siteCfg.capabilities.some((c) => c.kind === 'mcp' && c.name === 'existing-demo'));

    const val = validateRepoDeploy({ repoDir: dir, skipRulebook: true });
    assert.equal(val.ok, true);

    const gi = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
    assert.ok(gi.includes('site/node_modules/'));
    assert.ok(gi.includes('site/.hallmark/'));

    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.ok(pkg.scripts['setup:github']);
    assert.ok(pkg.scripts['validate:deploy']);
    assert.ok(pkg.scripts['hooks:install']);
    assert.ok(pkg.scripts['check:precommit']);
    assert.ok(fs.existsSync(path.join(dir, '.githooks', 'pre-commit')));

    const ghPlan = setupRepoGithub({ repoDir: dir, dryRun: true });
    assert.equal(ghPlan.ok, true);
    assert.equal(ghPlan.mode, 'github');
    assert.deepEqual(ghPlan.validation.missingDependabotSecrets, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('addSite preserves a configured site and reports no writes on repeat runs', () => {
  const dir = makeTmpDir('plugin-forge-repeat-');
  try {
    initPlugin({ targetDir: dir, name: 'repeat-demo', displayName: 'Repeat Demo', withSite: false, withRulebook: false });
    const options = { repoDir: dir, withRulebook: false, workerName: 'custom-worker', customDomain: 'demo.example.org' };
    const first = addSite(options);
    assert.equal(first.ok, true);
    assert.ok('config' in first.deployConfig);
    assert.equal(first.deployConfig.config.configured, true);
    assert.equal(first.deployConfig.config.sitePath, 'site');
    assert.equal(first.deployConfig.config.cloudflare.workerName, options.workerName);
    assert.equal(first.deployConfig.config.cloudflare.customDomain, options.customDomain);
    assert.equal(first.createdFiles.filter((file) => file === 'site/plugin.site.json').length, 1);
    const sync = fs.readFileSync(path.join(dir, '.github/workflows/sync-ryanhelms-deps.yml'), 'utf8');
    assert.equal(sync, renderLocalSyncDepsWorkflow({ sitePath: 'site', dirs: ['.', 'site'], commitMode: 'pr' }));
    assert.match(sync, /SYNC_DIRS: "\.,site"/);
    assert.match(sync, /site\/scripts\/sync-ryanhelms-deps\.mjs/);
    for (const file of ['src/templates/GuideSite.tsx', 'src/organisms/GuideSearch.tsx', 'src/DesignSystem.spec.ts']) {
      assert.deepEqual(fs.readFileSync(path.join(dir, 'site', file)), fs.readFileSync(path.join('site', file)), file);
    }

    const config = path.join(dir, 'site/plugin.site.json');
    /** @type {unknown} */
    const generated = JSON.parse(fs.readFileSync(config, 'utf8'));
    assert.ok(generated && typeof generated === 'object' && 'name' in generated && generated.name === first.plugin);
    const authored = {
      ...generated,
      headline: 'Handwritten headline',
      guide: { navigation: [{ label: 'Examples', href: '/examples' }] },
      commands: [{ name: '/demo', description: 'Run a demo' }],
      releases: [{ version: first.version, date: '2026-12-01', summary: 'Handwritten notes' }],
    };
    fs.writeFileSync(config, JSON.stringify(authored));
    const worker = path.join(dir, 'site/wrangler.jsonc');
    fs.writeFileSync(worker, fs.readFileSync(worker, 'utf8').replace('{', `{
  // Keep this binding and comment.
  "kv_namespaces": [{ "binding": "CONTENT", "id": "fixture" }],`));
    const deploy = path.join(dir, 'site/deploy.config.json');
    fs.writeFileSync(deploy, fs.readFileSync(deploy, 'utf8').replace('{', '{"customSetting":true,'));
    for (const file of [
      '.github/workflows/ci.yml', '.github/workflows/deploy-site.yml',
      '.github/workflows/sync-ryanhelms-deps.yml', '.github/dependabot.yml', '.githooks/pre-commit',
    ]) {
      fs.appendFileSync(path.join(dir, file), '# locally maintained\n');
    }
    fs.writeFileSync(path.join(dir, 'site/index.html'), '<title>Custom heading</title>');
    fs.appendFileSync(path.join(dir, 'site/package.json'), '\n');
    fs.appendFileSync(path.join(dir, 'site/src/App.tsx'), '// local edit\n');
    assert.equal(validateRepoDeploy({ repoDir: dir, skipRulebook: true }).ok, true);

    const snapshot = () => fs.readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .sort()
      .filter((file) => fs.statSync(path.join(dir, file)).isFile())
      .map((file) => [file, fs.readFileSync(path.join(dir, file), 'utf8')]);
    const before = snapshot();
    for (const dryRun of [true, false]) {
      const result = addSite({ repoDir: dir, overwrite: false, dryRun, env: { PATH: '', HARNESS_SPI_HOME: dir } });
      assert.equal(result.ok, true);
      assert.deepEqual(snapshot(), before);
      assert.equal(result.filesWritten, 0);
      assert.deepEqual(result.createdFiles, []);
      assert.ok('skipped' in result.deployConfig && result.deployConfig.skipped);
      assert.deepEqual(result.deployConfig.filesUpdated, []);
      assert.equal(result.workerName, options.workerName);
      assert.equal(result.customDomain, options.customDomain);
    }

    const replaced = addSite({ repoDir: dir, overwrite: true, withRulebook: false });
    assert.equal(replaced.ok, true);
    assert.doesNotMatch(fs.readFileSync(config, 'utf8'), /Handwritten/);
    assert.doesNotMatch(fs.readFileSync(worker, 'utf8'), /kv_namespaces/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('addSite keeps existing workflows and site edits when attaching a site for the first time', () => {
  const dir = makeTmpDir('plugin-forge-attach-');
  try {
    initPlugin({ targetDir: dir, name: 'attach-demo', displayName: 'Attach Demo', withSite: false, withRulebook: false });
    fs.mkdirSync(path.join(dir, 'site'));
    const originals = new Map([
      ['.github/workflows/deploy-site.yml', 'name: custom-deployment\n'],
      ['.github/workflows/sync-ryanhelms-deps.yml', 'name: custom-sync\n'],
      ['.github/dependabot.yml', 'version: 2\nupdates: []\n'],
      ['site/index.html', '<title>My own title</title>'],
    ]);
    for (const [file, content] of originals) fs.writeFileSync(path.join(dir, file), content);
    for (const dryRun of [true, false]) {
      const result = addSite({ repoDir: dir, withRulebook: false, dryRun });
      assert.equal(result.ok, true);
      assert.ok('filesUpdated' in result.deployConfig);
      for (const [file, content] of originals) {
        assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), content, file);
        assert.ok(!result.createdFiles.includes(file));
        assert.ok(!result.deployConfig.filesUpdated.includes(file));
      }
      assert.equal(fs.existsSync(path.join(dir, 'site/deploy.config.json')), !dryRun);
    }
    assert.equal(validateRepoDeploy({ repoDir: dir, skipRulebook: true }).ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP JSON-RPC handler supports initialize, the lifecycle tools, and forge_deploy_plan', () => {
  const initRes = handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(initRes.result.serverInfo.name, 'plugin-forge');

  const listRes = handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, 21);
  const names = new Set(listRes.result.tools.map((t) => t.name));
  assert.ok(names.has('forge_configure_deploy'));
  assert.ok(names.has('forge_validate_deploy'));
  const setup = listRes.result.tools.find(tool => tool.name === 'forge_setup_github');
  assert.deepEqual(Object.keys(setup.inputSchema.properties), ['repo_dir', 'dry_run']);
  assert.equal(setup.inputSchema.additionalProperties, false);
  const invalid = handleJsonRpcMessage({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'forge_setup_github', arguments: { force: true } },
  });
  assert.equal(invalid.result.isError, true);
  for (const args of [['--mode', 'dispatch'], ['--force'], ['--include-vendor'], ['--mode', 'env']]) {
    const cli = spawnSync(process.execPath, ['scripts/plugin-forge.mjs', 'setup-github', ...args], { encoding: 'utf8' });
    assert.equal(cli.status, 1);
    assert.match(JSON.parse(cli.stdout).error, /read-only/);
  }
  assert.ok(names.has('forge_init_docs'));
  assert.ok(names.has('forge_check_docs'));

  const plan = deployPlan({ repoDir: process.cwd() });
  assert.equal(plan.plugin, 'plugin-forge');
  assert.match(plan.nextSteps.join(' '), /pull request.*required checks and reviews/);
  assert.doesNotMatch(plan.nextSteps.join(' '), /push to origin main/i);
});

test('release planning on main starts a branch and skips site publication for headless plugins', () => {
  const dir = makeTmpDir('forge-release-');
  try {
    initPlugin({ targetDir: dir, name: 'headless', withSite: false, withRulebook: false });
    assert.equal(spawnSync('git', ['init', '-b', 'main'], { cwd: dir }).status, 0);
    const plan = deployPlan({ repoDir: dir });
    assert.equal(plan.branch, 'main');
    assert.match(plan.nextSteps.join(' '), /Create a short-lived release branch.*pull request/);
    assert.doesNotMatch(plan.nextSteps.join(' '), /push to origin main|Verify the site deployment/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auditPlugin accepts multi-hub Rulebook v3 config cleanly and warns on legacy v2 config', () => {
  const dir = makeTmpDir('plugin-forge-v3-audit-');
  try {
    initPlugin({ targetDir: dir, name: 'multi-hub-demo', withSite: true, withRulebook: false });
    fs.mkdirSync(path.join(dir, '.rules'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.rules', 'config.json'),
      JSON.stringify(
        {
          version: 3,
          initialized: true,
          scope: 'project',
          harnesses: ['claude', 'codex', 'antigravity'],
          hubs: [
            { enabled: true, name: 'org-base-hub', packs: ['base'], include: [], exclude: [] },
            { enabled: true, name: 'rulebook-global-hub', packs: ['plugin-full'], include: [], exclude: [] },
          ],
        },
        null,
        2,
      ),
    );

    const v3Audit = auditPlugin({ repoDir: dir, runValidate: false });
    assert.equal(v3Audit.ok, true, `Unexpected errors: ${v3Audit.errors.join('; ')}`);
    assert.ok(!v3Audit.warnings.some((w) => /not subscribed|legacy Rulebook/i.test(w)));

    // Downgrade to legacy v2 singular hub format and verify clear migration warning
    fs.writeFileSync(
      path.join(dir, '.rules', 'config.json'),
      JSON.stringify(
        {
          version: 2,
          initialized: true,
          scope: 'project',
          harnesses: ['claude', 'codex', 'antigravity'],
          hub: { enabled: true, name: 'rulebook-global-hub', packs: ['plugin-full'] },
        },
        null,
        2,
      ),
    );
    const v2Audit = auditPlugin({ repoDir: dir, runValidate: false });
    assert.equal(v2Audit.ok, true);
    assert.ok(v2Audit.warnings.some((w) => /legacy Rulebook v1\/v2/i.test(w)));

    // Test syncRules with migrate: true upgrades v2 -> v3 cleanly when local rulebook CLI is available
    const migrated = syncRules({ repoDir: dir, migrate: true, check: false, fetch: false });
    if (migrated.migration) {
      assert.equal(migrated.migration.ok, true);
      const afterCfg = JSON.parse(fs.readFileSync(path.join(dir, '.rules', 'config.json'), 'utf8'));
      assert.equal(afterCfg.version, 3);
      assert.ok(Array.isArray(afterCfg.hubs));
      assert.equal(afterCfg.hubs[0].name, 'rulebook-global-hub');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('renderLocalSyncDepsWorkflow defaults to direct commitMode with App token minting and verify PR fallback', () => {
  const wf = renderLocalSyncDepsWorkflow({ sitePath: 'site', dirs: ['site'] });
  assert.ok(wf.includes('COMMIT_MODE: "direct"'));
  assert.ok(wf.includes("HAS_APP_KEY: ${{ (github.repository_owner == 'Helms-AI' && secrets.HELMS_SITE_APP_PRIVATE_KEY != '') || (github.repository_owner == 'ryanhelms' && secrets.APP_PRIVATE_KEY != '') }}"));
  assert.ok(wf.includes("if: steps.check.outputs.updated == 'true' && env.HAS_APP_KEY == 'true' && github.event.repository.name != ''"));
  assert.ok(wf.includes('uses: actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3'));
  assert.ok(wf.includes("client-id: ${{ github.repository_owner == 'Helms-AI' && 'Iv23likTK8TV55XKzwy1' || 'Iv23li2Mun2CoUeFOX45' }}"));
  assert.ok(wf.includes("private-key: ${{ (github.repository_owner == 'Helms-AI' && secrets.HELMS_SITE_APP_PRIVATE_KEY) || (github.repository_owner == 'ryanhelms' && secrets.APP_PRIVATE_KEY) || '' }}"));
  assert.ok(wf.includes('owner: ${{ github.repository_owner }}'));
  assert.ok(wf.includes('repositories: ${{ github.event.repository.name }}'));
  assert.ok(wf.includes('permission-contents: write'));
  assert.ok(wf.includes('permission-pull-requests: write'));
  assert.ok(wf.includes('continue-on-error: true'));
  assert.ok(wf.includes("env.COMMIT_MODE == 'direct' && steps.verify.outcome == 'success' && steps.app.outcome == 'success' && steps.app.outputs.token != ''"));
  assert.match(wf, /if \[ "\$DIRECT" = "true" \]; then\s+git push origin HEAD:main\s+exit 0\s+fi/);
  assert.ok(wf.includes('gh pr create') && wf.includes('gh pr edit'));
  assert.ok(!wf.includes('ryanhelms/marketplace-source'));
  for (const line of wf.split('\n').filter((l) => /^\s*if:/.test(l))) {
    assert.ok(!/secrets\./.test(line), `Unexpected secrets.* reference in if: ${line}`);
  }
});

test('renderDependabotConfig uses weekly schedule, PR limit 3, grouped dev-toolchain, and ignores noisy major bumps', () => {
  const cfg = renderDependabotConfig({ sitePath: 'site', hasRootPackageJson: true });
  assert.ok(cfg.includes('directory: /\n    schedule:'));
  assert.ok(cfg.includes('directory: /site\n    schedule:'));
  assert.doesNotMatch(cfg, /registries:|PACKAGES_READ_TOKEN/);
  assert.ok(cfg.includes('interval: weekly'));
  assert.ok(cfg.includes('open-pull-requests-limit: 3'));
  assert.ok(cfg.includes('helms-ai-packages:'));
  assert.ok(cfg.includes('dev-toolchain:'));
  assert.ok(cfg.includes('dependency-type: "development"'));
  assert.ok(cfg.includes('- "minor"'));
  assert.ok(cfg.includes('- "patch"'));
  for (const dep of [
    'vite',
    '@vitejs/plugin-react',
    'vitest',
    'typescript',
    'jsdom',
    '@testing-library/jest-dom',
    '@types/node',
  ]) {
    assert.ok(cfg.includes(`- dependency-name: "${dep}"`), `Missing ignore rule for ${dep}`);
  }
  assert.ok(cfg.includes('- "version-update:semver-major"'));
  assert.ok(!cfg.includes('interval: daily'));
});
