---
type: Overview
title: Plugin Forge Overview
description: Zero-dependency toolkit for scaffolding multi-harness marketplace plugins, versioned Cloudflare static websites, canonical OKF 0.2 docs, pre-commit docs-sync hooks, encrypted vault secrets, and synced plugin-site-rulebook-hub rules.
status: stable
tags: [overview, plugin-forge, marketplace, okf, rulebook]
generated:
  by: plugin-forge/0.6.0
  at: "2026-12-12T18:52:58Z"
stale_after: "2027-06-12T18:52:58Z"
---

# Plugin Forge Overview

**Plugin Forge** (`plugin-forge`) wraps the complete lifecycle of a `ryanhelms/marketplace` plugin into one zero-dependency Node.js (`>=22`) CLI and 12-tool JSON-RPC 2.0 stdio MCP server:

- **Cross-harness scaffolding:** Generates `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`, `vendor.json`, starter skill and lockstep SemVer tests, and local GitHub Actions workflows (`ci.yml`, `vendor.yml`, `deploy-site.yml`, `sync-ryanhelms-deps.yml`, `dependabot.yml`).
- **Shared Cloudflare website & OKF 0.2 docs:** Stamps the self-contained React + Vite template (`@ryanhelms/tokens`, `@ryanhelms/ui` `PluginSiteTemplate`, and `@ryanhelms/docs` Web 3.0 Knowledge Browser) into `site/`, initializes canonical OKF 0.2 `docs/`, and mounts protected plugin runtime assets (`skills/`, `commands/`, `references/`, `knowledge/`) read-only without relocating them.
- **Rulebook alignment & pre-commit docs-sync hooks:** Subscribes every plugin repository to `ryanhelms/plugin-site-rulebook-hub` (`packs: ["plugin-full"]` for plugin + site repos, `plugin-core` for headless plugins) with embedded `.rules/sync.mjs`, and installs a tracked `.githooks/pre-commit` hook enforcing code-to-docs parity, OKF 0.2 validity, version parity, and rulebook projection freshness before every commit.
- **Autonomous secret distribution & deployment:** Provisions GitHub Actions and Dependabot secrets from the private AES-256-GCM encrypted `ryanhelms/plugin-deploy-vault` via `forge_setup_github` and deploys version-tagged static assets (`--tag v<version>-<short-sha>`) to Cloudflare Workers Static Assets on push to `main`.
- **Release checks** keep versions aligned across the [plugin and website manifests](../reference/skills-and-architecture.md). Run `forge_bump_version` to update those manifests and `forge_audit` with validation enabled to check the marketplace copy.

## What's new in 0.6.0

New sites use the [shared Helms layout](../reference/skills-and-architecture.md) with self-hosted fonts and optional guide pages. Search guides and docs together with Ctrl+K or ⌘K. Running [`add-site`](quickstart.md) again checks the existing configuration and preserves authored content, Worker bindings, and workflows by default. Plugin Forge also [verifies template dependency updates](../workflows/autonomous-deploy.md#verify-the-bundled-site) in a temporary plugin.

## Plugin Forge website

Use [Helms-AI/plugin-forge](https://github.com/Helms-AI/plugin-forge) as the repository in both `site/plugin.site.json` and `site/deploy.config.json`. The shared packages still use the `@ryanhelms` scope.

## Continue Reading

- Follow the [Quickstart](quickstart.md) to install Plugin Forge, scaffold a plugin, or upgrade an existing repository.
- Review [OKF 0.2 Documentation](../workflows/okf-docs.md) and [Rulebook Hub & Pre-Commit Docs Sync](../workflows/rulebook-and-precommit.md).
- Explore [Autonomous Cloudflare Deploy](../workflows/autonomous-deploy.md) and [Encrypted Vault Secrets](../workflows/vault-secrets.md).
- Inspect every command, tool, and module in [CLI & MCP Reference](../reference/cli-and-mcp.md) and [Skills & Architecture Reference](../reference/skills-and-architecture.md).
