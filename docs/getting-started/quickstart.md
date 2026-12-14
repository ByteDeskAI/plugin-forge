---
type: Guide
title: Quickstart
description: Install Plugin Forge across Claude Code, Codex, and Antigravity, scaffold or upgrade a plugin repository, activate pre-commit hooks, and run full local validation.
status: stable
tags: [quickstart, install, scaffold, pre-commit]
generated:
  by: plugin-forge/0.7.2
  at: "2026-12-13T05:52:00Z"
stale_after: "2027-06-13T05:52:00Z"
---

# Quickstart

## Install Plugin Forge

The repository is `Helms-AI/marketplace` and the marketplace name is `helms-ai`. Plugins install as `<plugin>@helms-ai`. The old name `ryanhelms` no longer installs. See [the marketplace name repair](../reference/cli-and-mcp.md#fix-a-legacy-marketplace-name).

### Claude Code

```bash
/plugin install plugin-forge --marketplace Helms-AI/marketplace
```

Or via the CLI:

```bash
claude plugin marketplace add Helms-AI/marketplace
claude plugin install plugin-forge@helms-ai
```

### OpenAI Codex

```bash
codex plugin marketplace add https://github.com/Helms-AI/marketplace
```

Then enable `plugin-forge@helms-ai` in `/plugins`.

### Google Antigravity

Copy `plugins/plugin-forge` from `Helms-AI/marketplace` into `~/.gemini/config/plugins/plugin-forge`. Native `.antigravity-plugin/plugin.json` and `mcp_config.json` are bundled.

## Scaffold a Brand-New Plugin

New plugins use `Helms-AI` as the GitHub owner and author by default. Pass `--author <owner>` to generate manifests and site links for a different account.

```bash
node scripts/plugin-forge.mjs init ~/GitHub/helms-ai/my-plugin \
  --name my-plugin \
  --custom-domain my-plugin.helms.ai
```

This generates multi-harness manifests, `vendor.json`, canonical OKF 0.2 `docs/`, `site/`, tracked `.githooks/pre-commit`, `.rules/` subscribed to the public `plugin-full` pack from `ryanhelms/rulebook-global-hub`, and self-contained `.github/workflows/`. Pass `--no-site` for a headless plugin with the same pack or `--dry-run` to preview files without writing.

## Add a Site, OKF Docs & Pre-Commit Hook to an Existing Plugin

```bash
node scripts/plugin-forge.mjs add-site \
  --repo ~/GitHub/helms-ai/existing-plugin \
  --custom-domain existing-plugin.helms.ai
```

On first setup, `add-site` copies the bundled template into `site/`, installs `.githooks/pre-commit` at the repo root, initializes missing `docs/` files, and detects read-only mounts for `skills/`, `commands/`, `references/`, and `knowledge/`. It also adds missing ignore entries and root package scripts, subscribes to `rulebook-global-hub`, and configures the new site. Existing site files, workflows, and Dependabot settings stay in place.

If `site/deploy.config.json` already exists, `add-site` checks the current deployment settings and leaves the repository unchanged. The same rule applies to `--dry-run`. Your site guide, commands, release history, and custom Worker bindings stay intact. Review any validation errors before making changes. Use `--overwrite` only when you intend to replace the site and regenerate deployment files.

## Activate hooks, check access and validate locally

```bash
# Activate .githooks/pre-commit (if git init ran after scaffolding)
npm --prefix site run hooks:install

# Check deployment access without changing GitHub secrets
node scripts/plugin-forge.mjs setup-github --repo .

# Validate local deployment config, OKF 0.2 docs, rulebook sync, and GitHub secrets
node scripts/plugin-forge.mjs validate-deploy --repo . --check-secrets
node scripts/plugin-forge.mjs check-docs --repo .
node scripts/plugin-forge.mjs audit --repo . --validate

# Install site dependencies from GitHub Packages and verify the site build
NODE_AUTH_TOKEN=$(gh auth token) npm --prefix site ci --no-audit --no-fund
npm --prefix site run typecheck && npm --prefix site test && npm --prefix site run check:rules && npm --prefix site run build
```

## Continue Reading

- Return to [Plugin Forge Overview](overview.md).
- Dive into [OKF 0.2 Documentation](../workflows/okf-docs.md), [Rulebook Hub & Pre-Commit Docs Sync](../workflows/rulebook-and-precommit.md), and [GitHub deployment access](../workflows/github-access.md).
- Look up every flag and MCP schema in [CLI & MCP Reference](../reference/cli-and-mcp.md).
