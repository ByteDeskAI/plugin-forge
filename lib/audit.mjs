// Pre-release audit and deployment planning for marketplace plugins and their local Cloudflare websites.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectVendorManifest } from './sync.mjs';
import { readVersionState } from './version.mjs';
import { DEFAULT_MARKETPLACE, DEFAULT_RULEBOOK_HUB } from './scaffold.mjs';
import { resolveSiteDir, validateRepoDeploy } from './deploy.mjs';
import { resolveVendorSecret } from '../templates/site/scripts/validate-deploy-config.mjs';
import { RulebookEnginePort, SecretProviderPort } from './spi-port.mjs';

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function auditPlugin({
  repoDir,
  runValidate = false,
  checkSecrets = false,
  env = process.env,
  rulebookProvider = null,
  secretProvider = null,
}) {
  const absRepo = path.resolve(repoDir);
  const errors = [];
  const warnings = [];
  const checks = [];

  const versionState = readVersionState(absRepo);
  const claudeManifest = readJsonSafe(path.join(absRepo, '.claude-plugin', 'plugin.json'));

  if (!claudeManifest) {
    errors.push('Missing .claude-plugin/plugin.json');
  } else {
    checks.push({ check: 'claude-manifest', ok: true, name: claudeManifest.name, version: claudeManifest.version });
    for (const field of ['name', 'version', 'description', 'repository', 'license']) {
      if (!claudeManifest[field]) {
        warnings.push(`.claude-plugin/plugin.json is missing recommended field "${field}"`);
      }
    }
  }

  if (!versionState.inSync) {
    errors.push(`Manifest versions disagree: ${JSON.stringify(versionState.manifests)}`);
  } else {
    checks.push({ check: 'version-parity', ok: true, version: versionState.primaryVersion });
  }

  // vendor.json checks
  const hasVendor = fs.existsSync(path.join(absRepo, 'vendor.json'));
  const vendor = inspectVendorManifest(absRepo);
  if (!hasVendor) {
    warnings.push('Missing vendor.json (required for automated marketplace vendoring)');
  } else if (!vendor.ok) {
    errors.push(vendor.error);
    checks.push({ check: 'vendor-json', ok: false });
  } else {
    const out = vendor.manifest.output;
    if (out.some((p) => p === 'site' || p.startsWith('site/'))) {
      warnings.push('vendor.json output includes "site/" — plugin websites should deploy to Cloudflare rather than vendoring into the marketplace');
    }
    checks.push({ check: 'vendor-json', ok: true, outputCount: out.length });
  }

  // README install command check
  const readmePath = path.join(absRepo, 'README.md');
  if (fs.existsSync(readmePath) && claudeManifest?.name) {
    const readme = fs.readFileSync(readmePath, 'utf8');
    if (!readme.includes(`/plugin install ${claudeManifest.name}`)) {
      warnings.push(`README.md lacks one-step install line: /plugin install ${claudeManifest.name} --marketplace ${DEFAULT_MARKETPLACE}`);
    }
  }

  // Rulebook checks (consult rulebook-engine@0.1 SPI if present + local .rules/config.json / .rules/sync.mjs)
  const rbPort = new RulebookEnginePort({ env, workspaceRoot: absRepo, provider: rulebookProvider });
  if (rbPort.hasProvider()) {
    const rbStatus = rbPort.status({ repoRoot: absRepo });
    if (rbStatus.ok && rbStatus.result) {
      checks.push({
        check: 'rulebook-engine-spi',
        ok: Boolean(rbStatus.result.initialized && rbStatus.result.inSync),
        provider: rbStatus.provider,
        transport: rbStatus.transport,
        initialized: rbStatus.result.initialized,
        inSync: rbStatus.result.inSync,
        ruleCount: rbStatus.result.ruleCount,
      });
    }
  }
  const rulesConfig = readJsonSafe(path.join(absRepo, '.rules', 'config.json'));
  if (!rulesConfig) {
    warnings.push(`Rulebook is not initialized (.rules/config.json missing). Subscribe to ${DEFAULT_RULEBOOK_HUB}.`);
  } else {
    const isLegacyConfig =
      (rulesConfig.version ?? 1) < 3 || Object.prototype.hasOwnProperty.call(rulesConfig, 'hub');
    const configuredHubs = Array.isArray(rulesConfig.hubs)
      ? rulesConfig.hubs.filter((h) => h && h.enabled !== false && h.name).map((h) => h.name)
      : (rulesConfig.hub?.enabled !== false && rulesConfig.hub?.name ? [rulesConfig.hub.name] : []);

    if (isLegacyConfig) {
      warnings.push(
        '.rules/config.json uses legacy Rulebook v1/v2 format — run `rulebook config migrate --repo . --apply && rulebook init --repo . --embed-sync` (or `forge_sync_rules(migrate: true, fetch: true)`) to upgrade to v3 (hubs[]).',
      );
    }
    if (!configuredHubs.includes(DEFAULT_RULEBOOK_HUB)) {
      warnings.push(`.rules/config.json is not subscribed to ${DEFAULT_RULEBOOK_HUB}`);
    }
    const embeddedSync = path.join(absRepo, '.rules', 'sync.mjs');
    if (fs.existsSync(embeddedSync)) {
      try {
        execFileSync(process.execPath, [embeddedSync, '--check'], {
          cwd: absRepo,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        checks.push({
          check: 'rulebook-sync',
          ok: true,
          hub: configuredHubs[0] ?? null,
          hubs: configuredHubs,
        });
      } catch {
        errors.push('Rulebook projections are out of sync (run: node .rules/sync.mjs)');
      }
    }
  }

  // Website & local deployment config checks (when site/ or standalone deploy.config.json exists)
  const siteDir = resolveSiteDir(absRepo);
  const hasSite = Boolean(siteDir);
  let deployValidation = null;
  if (hasSite) {
    deployValidation = validateRepoDeploy({
      repoDir: absRepo,
      allowTemplate: false,
      checkSecrets,
      skipRulebook: true, // already checked above
    });
    for (const e of deployValidation.errors ?? []) errors.push(e);
    for (const w of deployValidation.warnings ?? []) warnings.push(w);
    if (deployValidation.ok) {
      checks.push({
        check: 'local-deploy-config',
        ok: true,
        workerName: deployValidation.workerName,
        customDomain: deployValidation.customDomain,
      });
    }
  }

  // Marketplace vendor workflow check
  const vendorSecret = resolveVendorSecret(absRepo);
  const wfDir = path.join(absRepo, '.github', 'workflows');
  const wfFiles = fs.existsSync(wfDir)
    ? fs.readdirSync(wfDir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
    : [];
  const wfContents = wfFiles.map((f) => fs.readFileSync(path.join(wfDir, f), 'utf8')).join('\n');
  if (!wfContents.includes('vendor.yml') && !wfContents.includes('release-plugin.yml')) {
    warnings.push(`No GitHub workflow calls ${DEFAULT_MARKETPLACE} vendor.yml`);
  }

  let claudeValidate = null;
  if (runValidate && (!hasVendor || vendor.ok)) {
    let targetToValidate = absRepo;
    let stageRoot = null;
    try {
      if (vendor.ok) {
        stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-forge-validate-'));
        const stageDir = path.join(stageRoot, 'plugin');
        fs.mkdirSync(stageDir, { recursive: true });
        for (const rel of vendor.manifest.output) {
          fs.cpSync(path.join(absRepo, rel), path.join(stageDir, rel), { recursive: true });
        }
        targetToValidate = stageDir;
      }
      const stdout = execFileSync('claude', ['plugin', 'validate', '--strict', targetToValidate], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      claudeValidate = { ok: true, staged: Boolean(stageRoot), output: stdout.trim() };
      checks.push({ check: 'claude-plugin-validate', ok: true, staged: Boolean(stageRoot) });
    } catch (err) {
      const out = `${err.stdout || ''}\n${err.stderr || ''}`.trim();
      claudeValidate = { ok: false, staged: Boolean(stageRoot), output: out };
      errors.push('claude plugin validate --strict failed');
    } finally {
      if (stageRoot) fs.rmSync(stageRoot, { recursive: true, force: true });
    }
  }

  // GitHub is authoritative. Check a custom provider only on an explicit diagnostic request.
  let secretProviderInfo = { available: false, fallback: 'github' };
  if (secretProvider) {
    const secretPort = new SecretProviderPort({ env, workspaceRoot: absRepo, provider: secretProvider });
    const healthRes = secretPort.health({ namespace: 'plugin-deploy' });
    const healthy = Boolean(healthRes.ok && healthRes.result?.ok);
    secretProviderInfo = {
      available: true,
      provider: healthRes.provider || secretPort.resolvedProviderId(),
      transport: healthRes.transport,
      ok: healthy,
      status: healthRes.result?.status || (healthRes.ok ? 'healthy' : 'unreachable'),
      backend: healthRes.result?.backend || null,
    };
    checks.push({
      check: 'secret-provider-spi',
      ok: healthy,
      provider: secretProviderInfo.provider,
      backend: secretProviderInfo.backend,
      status: secretProviderInfo.status,
    });
    if (!healthy && checkSecrets) {
      errors.push(
        `Secret provider "${secretProviderInfo.provider}" is ${secretProviderInfo.status} (fail-closed): ${healthRes.error?.message || healthRes.result?.detail || 'unavailable'}`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    needsUserAction: errors.length > 0,
    needsConfiguration: Boolean(deployValidation?.needsConfiguration),
    repoDir: absRepo,
    plugin: claudeManifest?.name ?? null,
    version: versionState.primaryVersion,
    hasSite,
    errors,
    warnings,
    checks,
    deployValidation,
    claudeValidate,
    secretProvider: secretProviderInfo,
    requiredSecrets: [
      ...(vendorSecret ? [{ name: vendorSecret, scope: 'actions', purpose: 'Open marketplace pull requests through the vendor workflow' }] : []),
      ...(hasSite
        ? [
            { name: 'CLOUDFLARE_API_TOKEN', scope: 'actions', purpose: 'Deploys local site/ to Cloudflare Workers Static Assets on push to main' },
            { name: 'CLOUDFLARE_ACCOUNT_ID', scope: 'actions', purpose: 'Cloudflare Account ID (kept out of public wrangler.jsonc)' },
          ]
        : []),
    ],
  };
}

export function deployPlan({ repoDir, checkSecrets = false, env = process.env, rulebookProvider = null, secretProvider = null }) {
  const absRepo = path.resolve(repoDir);
  const audit = auditPlugin({ repoDir: absRepo, runValidate: false, checkSecrets, env, rulebookProvider, secretProvider });
  let branch = null;
  let dirty = false;
  try {
    branch = execFileSync('git', ['branch', '--show-current'], { cwd: absRepo, encoding: 'utf8' }).trim() || null;
    dirty = execFileSync('git', ['status', '--porcelain'], { cwd: absRepo, encoding: 'utf8' }).trim().length > 0;
  } catch {
    // not a git repo yet
  }

  const steps = [];
  if (audit.needsConfiguration) {
    steps.push('Run forge_configure_deploy to replace all templated deployment values with repo-specific configuration.');
  }
  const missingActions = audit.deployValidation?.missingActionsSecrets ?? [];
  if (missingActions.length > 0) {
    steps.push(
      'Check Actions secret access with forge_setup_github. Verify ownership and repository ID before granting access in GitHub. Re-run validation before deployment.',
    );
  }
  if (audit.errors.length > 0) {
    steps.push('Fix all audit/deploy validation errors before releasing.');
  }
  const topic = branch && branch !== 'main' && branch !== 'HEAD' ? branch : null;
  if (!topic) steps.push('Create a short-lived release branch from the intended revision before committing changes.');
  if (dirty) steps.push('Review pending changes and commit only the release files using Conventional Commits.');
  steps.push(
    `Open a pull request from ${topic ?? 'the release branch'} to main. Squash-merge after required checks and reviews pass.`,
    'Verify marketplace publication against the merged revision.',
  );
  if (audit.hasSite) steps.push('Verify the site deployment and live version against the merged revision.');

  return {
    ok: audit.ok,
    needsConfiguration: audit.needsConfiguration,
    needsUserAction: audit.needsUserAction,
    repoDir: absRepo,
    plugin: audit.plugin,
    version: audit.version,
    branch,
    dirty,
    hasSite: audit.hasSite,
    errors: audit.errors,
    warnings: audit.warnings,
    nextSteps: steps,
    requiredSecrets: audit.requiredSecrets,
  };
}
