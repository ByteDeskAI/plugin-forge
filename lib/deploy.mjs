// Repo-local deployment configurator, GitHub access check, and pre-deploy validator
// wrappers for plugin-forge. Uses the template's canonical scripts so standalone website repos
// and plugin repos with site/ share one exact read-only validation contract.
import fs from 'node:fs';
import path from 'node:path';
import {
  configureDeploy,
  renderDependabotConfig,
  renderLocalDeployWorkflow,
  renderLocalSyncDepsWorkflow,
} from '../templates/site/scripts/configure-deploy.mjs';
import { setupGithubDeploy } from '../templates/site/scripts/setup-github-deploy.mjs';
import { validateDeployConfig } from '../templates/site/scripts/validate-deploy-config.mjs';

export { renderDependabotConfig, renderLocalDeployWorkflow, renderLocalSyncDepsWorkflow };

export function resolveSiteDir(repoDir) {
  const absRepo = path.resolve(repoDir);
  const subSite = path.join(absRepo, 'site');
  if (fs.existsSync(path.join(subSite, 'package.json')) || fs.existsSync(path.join(subSite, 'deploy.config.json'))) {
    return subSite;
  }
  if (fs.existsSync(path.join(absRepo, 'deploy.config.json')) || fs.existsSync(path.join(absRepo, 'plugin.site.json'))) {
    return absRepo;
  }
  return null;
}

/**
 * @typedef {Omit<import('../templates/site/scripts/configure-deploy.mjs').ConfigureDeployOptions, 'siteDir' | 'repoRoot' | 'pluginPath'> & {repoDir: string}} ConfigureRepoDeployOptions
 * @typedef {{ok: false, error: string, siteDir?: string}} DeployConfigError
 * @typedef {import('../templates/site/scripts/configure-deploy.mjs').ConfigureDeployResult | DeployConfigError} ConfigureRepoDeployResult
 * @param {ConfigureRepoDeployOptions} options
 * @returns {ConfigureRepoDeployResult}
 */
export function configureRepoDeploy({
  repoDir,
  pluginName,
  displayName,
  repository,
  marketplace,
  marketplaceAlias,
  workerName,
  customDomain,
  orgDepDirs,
  commitMode,
  dryRun = false,
  canWrite,
}) {
  const siteDir = resolveSiteDir(repoDir);
  if (!siteDir) {
    return {
      ok: false,
      error: `No plugin website found in ${path.resolve(repoDir)} (expected site/ or standalone deploy.config.json). Run forge_add_site first.`,
    };
  }
  try {
    return configureDeploy({
      siteDir,
      pluginName,
      displayName,
      repository,
      marketplace,
      marketplaceAlias,
      workerName,
      customDomain,
      orgDepDirs,
      commitMode,
      dryRun,
      canWrite,
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      siteDir,
    };
  }
}

export function validateRepoDeploy({
  repoDir,
  siteDir: requestedSiteDir = null,
  allowTemplate = false,
  checkSecrets = false,
  skipRulebook = false,
}) {
  const absRepo = path.resolve(repoDir);
  const siteDir = requestedSiteDir ? path.resolve(absRepo, requestedSiteDir) : resolveSiteDir(absRepo);
  if (!siteDir || !fs.existsSync(siteDir)) {
    return {
      ok: false,
      needsConfiguration: true,
      needsUserAction: true,
      error: `No plugin website found in ${absRepo} (expected site/ or standalone deploy.config.json).`,
      errors: ['No plugin website directory found'],
      warnings: [],
      checks: [],
    };
  }
  return validateDeployConfig({
    siteDir,
    allowTemplate,
    checkSecrets,
    skipRulebook,
  });
}

/**
 * @typedef {{repoDir: string, dryRun?: boolean}} GitHubAccessRequest
 * @typedef {ReturnType<typeof setupGithubDeploy> | DeployConfigError} GitHubAccessResult
 * @param {GitHubAccessRequest} options
 * @returns {GitHubAccessResult}
 */
export function setupRepoGithub({ repoDir, dryRun = false }) {
  const siteDir = resolveSiteDir(repoDir);
  if (!siteDir) {
    return { ok: false, error: 'No plugin website found. Run forge_add_site first.' };
  }
  try {
    return setupGithubDeploy({ siteDir, dryRun });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), siteDir };
  }
}
