# Documentation Log

## 2026-12-14

- Renamed the marketplace to `helms-ai` in [installation commands](getting-started/quickstart.md) and documented the [`marketplace.legacy-name` finding and repair](reference/cli-and-mcp.md#fix-a-legacy-marketplace-name).

- Added canonical `operations.spec.json` (`OperationSpec v1`) declaring all 26 `forge_*` tools, added `PLUGIN_FORGE_READ_ONLY` read-only gating in [CLI and MCP Reference](reference/cli-and-mcp.md), and added the 5-layer MCP conformance and `.mcp.json` launcher test gate.

## 2026-12-13

- Aligned the website scaffold and its design checks with the shared template for quoted harness requests.

- Synced the shared Rulebook guidance with the current Helms AI package names and GitHub organization.

- [Version 1.0.0](index.md) — Add six skills for adoption, development, upgrades, repair, diagnosis and release verification. Guide all eleven skills through reviewed lifecycle changes.

- [Version 0.14.0](index.md) — Expose reviewed lifecycle plans and publication evidence through Harness SPI 0.2 alongside the original provider.

- [Version 0.13.0](reference/cli-and-mcp.md#prepare-a-release-and-check-publication) — Plan, prepare and verify releases against their merged source revisions.

- Version 0.12.0 adds [site compatibility checks](reference/cli-and-mcp.md) and workflow integration for new scaffolds.

- Version 0.11.0 adds [lifecycle reports](reference/cli-and-mcp.md) and [staged and optional pre-push checks](workflows/rulebook-and-precommit.md).

- Version 0.10.0 adds [reviewed migrations, repairs and rollback](reference/cli-and-mcp.md).

- Version 0.9.0 adds [guarded adoption and drift reports](reference/cli-and-mcp.md). The SPI launcher also supports linked paths.

- Version 0.8.0 adds [read-only inspection](reference/cli-and-mcp.md) and [typed lifecycle services](reference/skills-and-architecture.md).

- Refreshed the [public plugin pack](workflows/rulebook-and-precommit.md). Recorded the [fleet baseline](architecture/fleet-baseline.md). Version 0.7.3 separates [vendor checks](reference/skills-and-architecture.md) from publication, aligns npm lockfiles and plans [reviewed releases](reference/cli-and-mcp.md).

- Version 0.7.2 uses the public [Rulebook hub](workflows/rulebook-and-precommit.md) and its `plugin-full` pack for Plugin Forge and newly generated plugins. The bundled website preserves the selected packs when reconfigured.

## 2026-12-12

- Version 0.7.1 gives the [bundled starter](reference/skills-and-architecture.md) a full-width navigation header and keeps mobile spacing intact.

- Version 0.7.0 adds [read-only GitHub access checks](workflows/github-access.md), built-in package authentication and separate [build and deployment jobs](workflows/autonomous-deploy.md).

- Added paired harness prompts for generated site installers, quickstarts and [command references](reference/cli-and-mcp.md). Readers can copy individual verification steps.

- Version 0.6.4 uses a [dedicated marketplace app](workflows/autonomous-deploy.md). The [site provisioning command](reference/cli-and-mcp.md) preserves [legacy vendor setup](workflows/github-access.md) and leaves the new marketplace key under separate management.
- Updated [installation commands](getting-started/quickstart.md) and generated [vendor workflows](workflows/autonomous-deploy.md) to use `Helms-AI/marketplace`. Existing plugin identifiers keep the `@ryanhelms` suffix.
- Version 0.6.3 ships [Dependabot setup](workflows/autonomous-deploy.md) for plugins created with or without a site.
- Scoped [Dependabot registry access](workflows/autonomous-deploy.md) to npm directories configured for GitHub Packages.
- Updated [package sync](workflows/autonomous-deploy.md) and the generated workflow to use the repository owner’s GitHub App and scope its token to one repository.
- Version 0.6.2 updates [package setup](getting-started/overview.md) to use the `@helms-ai` scope on GitHub Packages. Other dependencies continue to install from npm. Website provisioning now uses `Helms-AI/plugin-deploy-vault`.
- [Version 0.6.1](getting-started/overview.md) — New plugins default to the Helms-AI GitHub owner. The generated deployment workflow skips Cloudflare for the canonical site template.
- Updated the [website configuration](getting-started/overview.md) to point to `Helms-AI/plugin-forge` after the GitHub transfer.
- Changed the default owner of [new plugins](getting-started/quickstart.md) to `Helms-AI`. An explicit `--author` still takes precedence.
- Prepared [Plugin Forge 0.6.0](getting-started/overview.md) with the shared Helms site template, safer repeat runs of `add-site`, and verification of bundled site updates in a temporary plugin.
- Updated the [Quickstart](getting-started/quickstart.md) and [CLI & MCP Reference](reference/cli-and-mcp.md) to explain how `add-site` preserves authored site content, Worker bindings, and workflows during initial setup and repeat runs.
- Documented the [shared guide and documentation layout](reference/skills-and-architecture.md) and the Helms theme and font packages used by Plugin Forge and newly scaffolded sites.
- Aligned [dependency sync](workflows/autonomous-deploy.md) with Plugin Forge's `site` and `templates/site` directories in `direct` mode. Failed package lookups stop before manifest writes. Only verified changes with a GitHub App token can go straight to `main`. Other updates go through a pull request.
- Added `node scripts/verify-site-template.mjs templates/site` to validate, typecheck, test, and build a temporary plugin with the template's installed packages.

## 2026-12-11

- Released `plugin-forge@0.5.0` with Harness SPI v0.2 decoupling:
  - Replaced the 4 hardcoded `rulebook.mjs` paths and direct spawns in `lib/scaffold.mjs` and `lib/sync.mjs` with a zero-dependency `rulebook-engine@0.1` SPI consumer (`status`, `sync`, `effective-rules`, `subscribe`) and clean `PATH`/`npx --no-install` fallback when zero providers exist.
  - Added `secret-provider@0.1` SPI consumption (`health`, `provision`, `resolve-env`) in `lib/deploy.mjs`, `lib/audit.mjs`, and `lib/sync.mjs` (fail-closed when a provider is unhealthy, falling back to local vault defaults when zero providers exist).
  - Registered `plugin-forge` as a `plugin-lifecycle@0.1` provider via `capabilities.json`, `scripts/spi-plugin-lifecycle.mjs`, and guarded registration in `lib/spi-port.mjs` (supporting `audit`, `scaffold`, `validate-deploy`, `configure-deploy`, `bump-version`, `vendor`, and `spi.ping`) plus `plugin-forge spi <register|unregister|status|explain>` CLI subcommands.
  - Added unit tests in `test/spi-port.test.mjs` covering zero-provider fallback, swapped mock providers, isolation guards, and the `plugin-lifecycle@0.1` TCK.

## 2026-12-10

- Released `plugin-forge@0.4.1` for Rulebook `0.3.0` (config v3 `hubs[]` / lockfile v2): updated `forge-rules` and `forge-audit` skills, `lib/scaffold.mjs` fallback config (v3 `hubs[]`), `lib/audit.mjs` multi-hub & legacy v1/v2 detection, `lib/sync.mjs` / `forge_sync_rules` (`--migrate` / `migrate: true` upgrade helper), mirrored `validate-deploy-config.mjs` into `templates/site/` and `site/`, updated OKF docs, and migrated `plugin-forge`'s own `.rules/` to v3.
- Migrated the shared Rulebook subscription to the site hub (`packs: ["plugin-full"]`), mirrored `plugin-site-template` pre-commit and rulebook scripts into both `templates/site/` and `site/`, wired `.githooks/pre-commit` into `forge_init_plugin` / `forge_add_site`, added [Rulebook Hub & Pre-Commit Docs Sync](workflows/rulebook-and-precommit.md) and [Skills & Architecture Reference](reference/skills-and-architecture.md), and refreshed `site/plugin.site.json` to match HEAD.
- Upgraded site knowledge browser dependency to `@ryanhelms/docs@^0.2.1` with collapsible/pinnable side rails and interactive force graph.
- Released `plugin-forge@0.4.0` with canonical OKF 0.2 documentation scaffolding (`forge_init_docs`, `forge_check_docs`), `@ryanhelms/ui@0.16.0` `PluginSiteTemplate`, and `@ryanhelms/docs` Web 3.0 Knowledge Browser integration.
- Mounted shipped `skills/` read-only into `plugin-forge.helms.ai/docs`.
