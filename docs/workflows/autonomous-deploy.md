---
type: Architecture
title: Autonomous Cloudflare Deploy
description: Self-contained local GitHub Actions workflows that validate config, check OKF docs and rulebook projections, build static assets, sync @helms-ai/* packages, and deploy version-tagged Cloudflare Workers on push to main.
status: stable
tags: [deploy, cloudflare, ci, dependencies, workflows]
generated:
  by: plugin-forge/0.7.0
  at: "2026-12-13T01:35:00Z"
stale_after: "2027-06-13T01:35:00Z"
---

# Autonomous Cloudflare Deploy

Every plugin repository owns self-contained local GitHub Actions workflows under `.github/workflows/` generated and maintained by `forge_configure_deploy` (`site/scripts/configure-deploy.mjs`) and validated before every release by `forge_validate_deploy` (`site/scripts/validate-deploy-config.mjs`).

## Local Workflows Owned by Each Repo

- **`deploy-site.yml`:** Runs on pull requests (dry-run validation & build), pushes to `main` (live deploy), and `workflow_dispatch`:
  1. Installs website dependencies from GitHub Packages (`npm ci` using `github.token` with `packages: read`).
  2. Runs `validate-deploy-config.mjs --site-dir site` to check zero templated placeholders, `deploy.config.json` / `wrangler.jsonc` / `plugin.site.json` alignment, no hardcoded `account_id`, `@helms-ai/docs/check` OKF 0.2 conformance, and loose-doc hygiene.
  3. Runs `node .rules/sync.mjs --check` to verify canonical `ryanhelms/plugin-site-rulebook-hub` projections are in sync.
  4. Resolves plugin name and version (`site/scripts/resolve-version.mjs`), runs `npm run typecheck`, `npm test`, and `npm run build`, and verifies generated `dist/version.json`, `dist/docs.json`, `dist/docs-index.json`, `dist/llms.txt`, and `dist/llms-full.txt`.
  5. A separate job on `main` checks the build artifact against the release version and commit. Only the Wrangler deployment step receives Cloudflare credentials. Pull requests and the starter template skip publishing.
- **`sync-ryanhelms-deps.yml`** checks for newer `@helms-ai/*` packages on the `ryanhelms-package-published` dispatch, daily at 07:00 UTC, or on manual dispatch.
- **`ci.yml`:** Verifies 6-file manifest version parity (`.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`, `package.json`, `site/package.json`, `site/plugin.site.json`), `.rules/sync.mjs --check`, `validate-deploy-config.mjs`, `npm test`, and staged `claude plugin validate --strict`.
- **`vendor.yml`** calls `Helms-AI/marketplace/.github/workflows/vendor.yml@main` when the plugin version changes. The shared workflow copies the runtime files listed in `vendor.json` into a marketplace pull request.

Starting in 0.6.4, new public plugins use the dedicated marketplace GitHub App. Its installation is limited to `Helms-AI/marketplace`. Configure `HELMS_MARKETPLACE_APP_PRIVATE_KEY` separately as an Actions secret for the calling repository. Existing projects can update their vendor job with the following settings.

```yaml
jobs:
  vendor:
    uses: Helms-AI/marketplace/.github/workflows/vendor.yml@main
    with:
      plugin-path: .
    secrets:
      app-private-key: ${{ secrets.HELMS_MARKETPLACE_APP_PRIVATE_KEY }}
```

## How dependency updates reach the repository

Plugin Forge sets `orgDeps.dirs` to `["site", "templates/site"]` and `orgDeps.commitMode` to `"direct"` in `site/deploy.config.json`. These settings cover the live site and the template used for new plugins. Reconfiguring the same site preserves its package directories and review policy unless you supply overrides. A newly scaffolded plugin with a root package defaults to `[".", "site"]` and `"pr"`.

`site/scripts/sync-ryanhelms-deps.mjs` looks up every requested package version before writing any package manifest. If a lookup fails, the workflow stops and leaves all manifests unchanged. Check registry access and retry the run.

For available updates, the workflow refreshes lockfiles and runs the affected packages' type checks, tests, and builds. It can push directly to `main` only in `direct` mode after successful verification and with a GitHub App token. Otherwise it opens or updates the `chore/sync-ryanhelms-deps` pull request for review.

For a new `Helms-AI` site, grant the private Helms AI Site Sync app access to the repository and provision `HELMS_SITE_APP_PRIVATE_KEY` separately as an Actions secret. The sync workflow requests Contents and Pull requests write access only for the current repository. Only sites owned by `ryanhelms` use `APP_PRIVATE_KEY` for package sync. Without a matching app key, the workflow uses the repository token to request review.

Starting in 0.6.3, Forge adds a site job when you attach a site to a plugin that still uses the original npm-only scaffold. It preserves custom Dependabot files.

Dependabot uses GitHub Packages access directly. A nested site and its root package each keep their own npm update job. Custom third-party registry credentials stay separate.

### Verify the bundled site

The template receives its OKF docs and repository workflows during scaffolding. From the Plugin Forge root, install the template's dependencies once and run the checks in a temporary plugin.

```bash
npm --prefix templates/site ci --ignore-scripts --no-fund --no-audit
node scripts/verify-site-template.mjs templates/site
```

After a dependency update has already refreshed the template install, run only the second command. It links the template's installed packages into a temporary site, validates deployment settings and docs, runs the typecheck, tests, and build, then removes the temporary plugin. It needs no root install, registry lookup, or deployment credentials.

## Autonomous Pre-Deploy Gate

Before shipping, agents run `forge_validate_deploy(check_secrets: true)`:

- If `needsConfiguration: true`, invoke `forge_configure_deploy` immediately to replace templated placeholders across `deploy.config.json`, `wrangler.jsonc`, `plugin.site.json`, `package.json`, `index.html`, `.github/dependabot.yml`, and local workflows.
- If access is missing, run `forge_setup_github` for a read-only diagnosis. Follow [GitHub deployment access](github-access.md) and rerun validation before releasing.
- When `ok: true` (`needsUserAction: false`), proceed directly to `forge_bump_version`, local test/build verification, and push without prompting the user.

## SPA Routing & Static Endpoints on Cloudflare Workers Static Assets

Every site sets `assets.not_found_handling: "single-page-application"` in `site/wrangler.jsonc` (without hardcoding `account_id`, which comes from `CLOUDFLARE_ACCOUNT_ID` in CI). Deep links like `/docs`, `/docs/graph`, and `/docs/workflows/autonomous-deploy` render directly in the React SPA while build-time artifacts (`/version.json`, `/docs.json`, `/docs-index.json`, `/docs-data/*.json`, `/llms.txt`, `/llms-full.txt`) serve straight from edge cache.

## Related Documentation

- Return to [Plugin Forge Overview](../getting-started/overview.md).
- Configure secrets via [GitHub deployment access](github-access.md).
- Review docs validation in [OKF 0.2 Documentation](okf-docs.md) and pre-commit enforcement in [Rulebook Hub & Pre-Commit Docs Sync](rulebook-and-precommit.md).
- Inspect deployment commands and skills in [CLI & MCP Reference](../reference/cli-and-mcp.md) and [Skills & Architecture Reference](../reference/skills-and-architecture.md).
