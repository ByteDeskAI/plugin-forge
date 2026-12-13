---
type: Reference
title: CLI & MCP Reference
description: Complete matrix of all 16 Plugin Forge CLI subcommands, flags, and corresponding JSON-RPC 2.0 stdio MCP server tools.
status: stable
tags: [reference, cli, mcp, tools, flags]
generated:
  by: plugin-forge/0.9.0
  at: "2026-12-13T20:50:22Z"
stale_after: "2027-06-11T20:50:22Z"
---

# CLI & MCP Reference

Plugin Forge exposes identical capabilities through its zero-dependency Node.js CLI (`node scripts/plugin-forge.mjs <cmd>`) and JSON-RPC 2.0 stdio MCP server (`node scripts/plugin-forge.mjs mcp`, protocol version `2025-06-18`, server name `plugin-forge`).

New websites open command examples on **Ask your harness**. Set `harnessPrompt` beside each installer and quickstart `command`. Use `command-examples.json` for the corresponding requests in published documentation. Include the exact CLI syntax and verified MCP equivalents. For independent commands in one block, provide `steps` with a request and exact command for each operation. Readers can then select one step or copy the whole sequence.

## Complete 16-Tool Matrix

| MCP Tool | CLI Command & Key Flags | Purpose |
| :--- | :--- | :--- |
| `forge_status` | `status [--repo <dir>]` | Show adoption status, capabilities and a summary of changes in this repository. |
| `forge_diff` | `diff [--repo <dir>]` | Compare selected local files to the adopted baseline without network access. |
| `forge_adopt` | `adopt [--repo <dir>] [--dry-run] [--apply --plan-digest <sha256>]` | Preview the four adoption files and flag conflicts without writing anything. |
| `forge_inspect` | `inspect [--repo <dir>]` | Read identity, harness and workflow files, ownership suggestions, SHA-256 hashes and structured findings offline. |
| `forge_init_plugin` | `init <dir> --name <slug> [--display-name <title>] [--description <text>] [--author <owner>] [--custom-domain <host>] [--no-site] [--no-rulebook] [--dry-run]` | Scaffold a complete multi-harness plugin with `docs/`, `site/`, `.githooks/pre-commit`, `.rules/` subscribed to `rulebook-global-hub`, and local workflows |
| `forge_add_site` | `add-site [--repo <dir>] [--custom-domain <host>] [--worker-name <name>] [--overwrite] [--no-rulebook] [--dirs ".,site"] [--commit-mode pr\|direct] [--dry-run]` | Attach and configure a new site while keeping existing site files and workflows. If `site/deploy.config.json` exists, report validation results and zero writes unless `--overwrite` or MCP `overwrite: true` is set. |
| `forge_configure_deploy` | `configure-deploy [--repo <dir>] [--name <slug>] [--display-name <title>] [--repository <url>] [--domain <host>] [--worker <name>] [--dirs ".,site"] [--commit-mode pr\|direct] [--dry-run]` | Replace all templated placeholders across `deploy.config.json`, `wrangler.jsonc`, `plugin.site.json`, `package.json`, `index.html`, `.github/dependabot.yml`, and local workflows; auto-detect read-only `docs.mounts` |
| `forge_validate_deploy` | `validate-deploy [--repo <dir>] [--check-secrets] [--allow-template] [--skip-rulebook]` | Validate local deploy config, OKF 0.2 docs conformance, loose-doc hygiene, rulebook projection sync, and optional repository and organization Actions secret names |
| `forge_setup_github` | `setup-github [--repo <dir>] [--dry-run]` | Check [GitHub deployment access](../workflows/github-access.md) without changing credentials. A dry run checks local configuration only. |
| `forge_bump_version` | `bump <patch\|minor\|major\|X.Y.Z> [--repo <dir>] [--note <text>] [--dry-run]` | Update the [plugin and site manifests](skills-and-architecture.md), including `capabilities.json` when present, and optionally prepend a site release note. The bump also updates existing npm lockfiles and shrinkwraps at the root and in `site/`, preserving dependency versions. |
| `forge_audit` | `audit [--repo <dir>] [--validate] [--check-secrets]` | Audit manifest parity, `vendor.json` hygiene, `README.md` install line, Rulebook v3 `hubs[]` alignment (and legacy v1/v2 detection), local deploy config, and optional staged `claude plugin validate --strict` |
| `forge_sync_rules` | `sync-rules [--repo <dir>] [--check] [--fetch] [--migrate]` | Check drift (`--check`), migrate legacy v1/v2 `.rules/` configs to v3 `hubs[]` and refresh `.rules/sync.mjs` (`--migrate`), or synchronize `.rules/` projections across subscribed/inherited hubs (`--fetch`) |
| `forge_sync_deps` | `sync-deps [--repo <dir>] [--dirs ".,site"] [--dry-run]` | Check or update `@helms-ai/*` packages (`@helms-ai/tokens`, `@helms-ai/ui`, `@helms-ai/docs`, `@helms-ai/okf`, `@helms-ai/mcp-kit`) across specified directories |
| `forge_init_docs` | `init-docs [--repo <dir>] [--name <slug>] [--display-name <title>] [--description <text>] [--domain <host>] [--docs-root <path>] [--overwrite] [--dry-run]` | Initialize a canonical OKF 0.2 `docs/` bundle (`index.md`, `log.md`, `getting-started/`) without modifying protected plugin runtime files |
| `forge_check_docs` | `check-docs [--repo <dir>] [--docs-root <path>]` | Run `@helms-ai/docs/check` OKF 0.2 conformance and `vendor.json`-aware loose-doc hygiene checks (with zero-dependency fallback before `npm install`) |
| `forge_deploy_plan` | `deploy-plan [--repo <dir>] [--check-secrets]` | Inspect git branch/working-tree status, audit/validation results, and required secrets to produce an ordered release checklist with a reviewed pull request and post-merge verification |
| — | `spi <register\|unregister\|status\|explain> [--repo <dir>]` | Register, unregister, inspect, or explain `plugin-lifecycle@0.1` provider registration and `rulebook-engine@0.1` / `secret-provider@0.1` SPI resolution |

## Bundled Site Scripts (`site/scripts/`)

Every scaffolded or upgraded site includes standalone scripts wired into `site/package.json`:

| npm Script (in `site/`) | Script Path | Purpose |
| :--- | :--- | :--- |
| `npm run check:rules` | `scripts/check-rules.mjs` | Portable upward-searching `.rules/sync.mjs --check` runner |
| `npm run check:precommit` | `scripts/check-docs-precommit.mjs` | Staged rulebook drift, OKF 0.2, version parity, and code-to-docs parity gate |
| `npm run hooks:install` | `scripts/install-hooks.mjs` | Sets `git config core.hooksPath .githooks` and ensures `.githooks/pre-commit` is executable |
| `npm run validate:deploy` | `scripts/validate-deploy-config.mjs` | Validates local deploy config, OKF docs, loose-doc hygiene, and rulebook sync |
| `npm run validate:deploy:secrets` | `scripts/validate-deploy-config.mjs --check-secrets` | Checks GitHub Actions secret names and any explicit Dependabot secret references |
| `npm run configure:deploy` | `scripts/configure-deploy.mjs` | Configures repo-specific deploy config, Wrangler config, Dependabot, and local workflows |
| `npm run setup:github` | `scripts/setup-github-deploy.mjs` | Reports missing or conflicting secret names without writing them |
| `npm run sync:deps` | `scripts/sync-ryanhelms-deps.mjs` | Checks and updates `@helms-ai/*` dependencies from GitHub Packages |

## Related Documentation

- Start with [Plugin Forge Overview](../getting-started/overview.md) and [Quickstart](../getting-started/quickstart.md).
- Explore shipped skills and internal modules in [Skills & Architecture Reference](skills-and-architecture.md).
- Deep-dive into [OKF 0.2 Documentation](../workflows/okf-docs.md), [Rulebook Hub & Pre-Commit Docs Sync](../workflows/rulebook-and-precommit.md), [GitHub deployment access](../workflows/github-access.md), and [Autonomous Cloudflare Deploy](../workflows/autonomous-deploy.md).

## Inspect an unfamiliar repository

Run `node scripts/plugin-forge.mjs inspect --repo .` or ask your harness to inspect this plugin with `forge_inspect`. The report distinguishes errors from warnings and includes a suggested remedy and path for each finding. Capability flags report file presence only. No repository code runs. Unknown layouts need review before adoption.

MCP calls must use the declared property names and types. Unknown arguments, missing required values and incorrectly typed flags fail before execution.

## Adopt an existing plugin

1. Inspect the plugin, then run the adoption preview in the table above. Check the plugin identity, ownership suggestions, findings and four proposed destinations. Resolve errors before applying.
2. Repeat the command with `--apply` and `--plan-digest` followed by the returned `planDigest`. In MCP, set `apply` to true and `plan_digest` to the same digest. A moved checkout, changed input or stale digest requires a new preview.
3. Commit the four metadata files together. Review drift with the status and diff commands. An unadopted repository reports unknown drift. Repeat adoption preserves existing changes.

The version 1 schemas live in `schemas/forge/`. The manifest records identity, detected capabilities and the Forge version taking the snapshot. The template revision stays null when provenance is unknown. The baseline records SHA-256 hashes of selected files. The migrations ledger starts empty.

For partial adoption, edit `.forge/policy.json`. Add exact selected paths to `excluded` or set a path in `owners` to `plugin`, `shared`, `rulebook`, `template` or `forge`. Keep overrides and exclusions disjoint. Other paths remain outside management. Invalid or partial metadata requires review. See the [fleet baseline](../architecture/fleet-baseline.md) for ownership guidance.
