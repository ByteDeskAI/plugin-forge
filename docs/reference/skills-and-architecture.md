---
type: Architecture
title: Skills & Architecture Reference
description: Overview of the eleven shipped Plugin Forge skills, zero-dependency lib/ modules, bundled templates/site/ architecture, lockstep manifest list, and vendor.json boundary.
status: stable
tags: [architecture, skills, modules, versioning, vendoring]
generated:
  by: plugin-forge/1.0.0
  at: "2026-12-13T21:15:02Z"
stale_after: "2027-06-11T21:15:02Z"
---

# Skills & Architecture Reference

Plugin Forge runs with zero external npm runtime dependencies in its plugin root (`node 22.18+ or 24+` standard library only), while bundling the self-contained React + Vite website template under `templates/site/`.

## Shipped Agent Skills (`skills/`)

All eleven skills are shipped in `vendor.json` and mounted read-only into this documentation site via `site/deploy.config.json`:

| Skill | Primary MCP Tools | Responsibility |
| :--- | :--- | :--- |
| `forge-new` | `forge_init_plugin`, `forge_validate_deploy`, `forge_audit`, `forge_setup_github` | Scaffold and fully configure a new multi-harness plugin with `docs/`, `site/`, `.githooks/pre-commit`, and `rulebook-global-hub` |
| `forge-site` | `forge_add_site`, `forge_configure_deploy`, `forge_setup_github`, `forge_validate_deploy` | Attach, configure, validate or preview a plugin website and check GitHub deployment access |
| `forge-audit` | `forge_audit`, `forge_validate_deploy`, `forge_check_docs`, `forge_setup_github` | Audit manifest parity, `vendor.json` hygiene, Rulebook v3 `hubs[]` alignment, pre-commit hook wiring, OKF 0.2 docs, and strict Claude validation |
| `forge-adopt` | `forge_inspect`, `forge_adopt`, `forge_diff` | Review ownership and record a baseline for an existing plugin. |
| `forge-develop` | `forge_status`, `forge_check`, `forge_site_check` | Check local changes, hook setup and site parity before opening a pull request. |
| `forge-upgrade` | `forge_diff`, `forge_plan`, `forge_upgrade`, `forge_rollback` | Preview migrations, apply a reviewed plan and check for remaining drift. |
| `forge-repair` | `forge_inspect`, `forge_plan`, `forge_repair`, `forge_rollback` | Repair supported drift while preserving local customizations. |
| `forge-doctor` | `forge_inspect`, `forge_status`, `forge_check` | Diagnose a failing check and identify the owner of each fix. |
| `forge-verify` | `forge_release_status`, `forge_verify_release` | Confirm publication against a merged revision and retry pending targets. |
| `forge-rules` | `forge_sync_rules`, `forge_sync_deps`, `forge_validate_deploy` | Keep canonical `.rules/` synced across 1-to-many Rulebook v3 hubs (with v1/v2 migration & strict `locked: true` awareness) and update `@helms-ai/*` dependencies |
| `forge-release` | `forge_validate_deploy`, `forge_configure_deploy`, `forge_setup_github`, `forge_release_plan`, `forge_prepare_release`, `forge_audit`, `forge_verify_release` | Execute the autonomous pre-deploy gate, lockstep version bump, build verification, and squash merge after required checks and reviews |

## Runtime Module Map (`lib/` & `scripts/`)

- **`scripts/plugin-forge.mjs`:** Unified CLI argument parser (`status`, `diff`, `adopt`, `inspect`, `init`, `add-site`, `configure-deploy`, `validate-deploy`, `setup-github`, `bump`, `audit`, `sync-rules`, `sync-deps`, `init-docs`, `check-docs`, `deploy-plan`, `spi`, `mcp`).
- **`scripts/spi-lifecycle-v2.mts`** accepts the [0.2 lifecycle operations](cli-and-mcp.md#harness-spi-lifecycle-operations). Existing callers can continue to use the 0.1 channel.
- **`scripts/spi-plugin-lifecycle.mjs`:** Harness SPI v0.2 `exec` wire handler providing `plugin-lifecycle@0.1` (`audit`, `validate-deploy`, `scaffold`, `configure-deploy`, `bump-version`, `vendor`, `spi.ping`).
- **`scripts/verify-site-template.mjs`** checks the bundled site in a disposable plugin using the dependencies installed in `templates/site/`. See [template verification](../workflows/autonomous-deploy.md#verify-the-bundled-site).
- **`lib/spi-port.mjs` & `lib/spi-port.d.mts`:** Zero-dependency Harness SPI v0.2 IoC consumer (`rulebook-engine@0.1`, `secret-provider@0.1`) and guarded registration of both lifecycle versions.
- **`lib/mcp.mjs`:** Zero-dependency JSON-RPC 2.0 stdio server implementing `initialize`, `ping`, `tools/list`, and `tools/call` across all 26 tools.
- **`lib/scaffold.mjs`:** `initPlugin`, `addSite`, `wireRulebook` (via `rulebook-engine@0.1` SPI with `PATH`/`npx` and portable v3 fallback). Defaults to `DEFAULT_RULEBOOK_HUB = "rulebook-global-hub"`, copies `templates/site/` into `site/`, seeds native deployment rules from `templates/rules/` without replacing local rules, installs executable `.githooks/pre-commit` at the repo root (and activates `core.hooksPath` inside Git repos), and wires root `.gitignore`, `package.json` scripts, and workflows.
- **`lib/deploy.mjs`** delegates to the template’s local scripts. Both standalone sites and nested sites use the same read-only GitHub access checks.
- **`lib/docs.mjs`:** `initDocs` (scaffolds OKF 0.2 `docs/`) and `checkDocs` (delegates to `@helms-ai/docs/check` when installed, with a deterministic stdlib fallback).
- **`lib/version.mjs`:** Lockstep SemVer reader/bumper across `MANIFEST_PATHS`:
  1. `.claude-plugin/plugin.json`
  2. `.codex-plugin/plugin.json`
  3. `.antigravity-plugin/plugin.json`
  4. `capabilities.json`
  5. `package.json`
  6. `site/package.json`
  7. `site/plugin.site.json`

  Forge also checks and updates the package version in existing `package-lock.json` and `npm-shrinkwrap.json` files in the repository root and `site/`. Site configuration aligns the generated lockfile name and version with the site package.

- **`lib/audit.mjs`:** `auditPlugin` and `deployPlan` combining version parity, `vendor.json` checks, README install checks, `rulebook-engine@0.1` SPI diagnostics and optional explicit provider diagnostics, deploy validation, and optional staged `claude plugin validate --strict`.
- **`lib/sync.mjs`:** `syncRules` (via `rulebook-engine@0.1` SPI, `PATH`/`npx` fallback, or embedded `.rules/sync.mjs`), `syncDeps` (using the local npm token or built-in GitHub token for GitHub Packages), and `vendorPlugin`. Build any generated outputs before the audit. The SPI `vendor` operation requires `checkOnly: true` to validate declared outputs. It reports zero copied assets. Requests to publish through this operation return `UNSUPPORTED_OP`. Use the [marketplace workflow](../workflows/autonomous-deploy.md) for publication.

## Typed lifecycle services

Node runs erasable TypeScript from `lib/lifecycle/` directly. The inspection command and MCP tool share a handler. The version and vendor services also serve the existing SPI operations through ESM adapters. Version changes verify original contents, stage replacements beside each file and restore completed writes after caught failures. Interrupted processes require a fresh inspection.

Run `npm run typecheck` after installing the site development dependencies. The site build workflow checks the lifecycle services with the same pinned compiler. The packaged plugin uses only Node built-ins.

## Bundled Template & `vendor.json` Boundary

Plugin Forge's own site and the bundled template use the same `GuideSite` component. By default it renders `PluginSiteTemplate` with the plugin's `plugin.site.json` and the OKF documentation browser. For custom pages, pass a `GuideExtension` to `App` through its `extension` prop with navigation links, search entries, and a page renderer. `Shell` keeps navigation and theme settings consistent across guide and documentation pages. Press ⌘K or Ctrl+K to search both sets of pages.

In a new plugin, the sticky header spans the full viewport. The main content keeps its centered reading width. Check navigation and the theme button on a narrow screen and a wide desktop.

Both sites use `@helms-ai/tokens` for the Helms themes and `@helms-ai/ui` for shared controls and self-hosted fonts. The dependency sync workflow checks both `site/` and `templates/site/` so new scaffolds inherit the same packages. See the [Quickstart](../getting-started/quickstart.md) for how `add-site` handles existing sites.

`vendor.json` defines the exact runtime subset vendored into `Helms-AI/marketplace` (`plugins/plugin-forge/`): `.claude-plugin`, `.codex-plugin`, `.antigravity-plugin`, `.mcp.json`, `mcp_config.json`, `capabilities.json`, `lib`, `scripts`, `schemas`, `skills`, `templates`, `package.json`, `README.md`, and `LICENSE`. Development-only directories (`test/`, `site/`, `docs/`, `.rules/`, `.githooks/`) stay in the source repo and are excluded from the marketplace copy.

## Related Documentation

- Return to [Plugin Forge Overview](../getting-started/overview.md).
- Inspect all 26 commands and flags in [CLI & MCP Reference](cli-and-mcp.md).
- Review operational workflows: [OKF 0.2 Documentation](../workflows/okf-docs.md), [Rulebook Hub & Pre-Commit Docs Sync](../workflows/rulebook-and-precommit.md), and [Autonomous Cloudflare Deploy](../workflows/autonomous-deploy.md).
