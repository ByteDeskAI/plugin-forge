# plugin-forge

End-to-end plugin development, self-contained Cloudflare website templating, OKF 0.2 documentation tooling, shared rulebook sync, and autonomous pre-deploy validation toolkit for **`Helms-AI/marketplace`** (Claude Code, OpenAI Codex, and Google Antigravity).

**Documentation:** [plugin-forge.helms.ai/docs](https://plugin-forge.helms.ai/docs) · [Knowledge Graph](https://plugin-forge.helms.ai/docs/graph) · [`/llms.txt`](https://plugin-forge.helms.ai/llms.txt)

## Install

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

Then enable `plugin-forge@helms-ai` via `/plugins`.

### Google Antigravity

Copy `plugins/plugin-forge` from `Helms-AI/marketplace` into `~/.gemini/config/plugins/plugin-forge`. Native `.antigravity-plugin/plugin.json` and `mcp_config.json` are included.

## What it wraps into one workflow

1. **Multi-harness scaffolding (`forge_init_plugin`):** Generates Claude Code, Codex, and Antigravity manifests, `vendor.json`, canonical OKF 0.2 `docs/`, tracked `.githooks/pre-commit` docs-sync hook, CI, local `vendor.yml`, and self-contained local site workflows.
2. **Self-contained Cloudflare plugin websites (`forge_add_site`):** Stamps `site/` from the React + Vite + `@helms-ai/tokens` + `@helms-ai/ui` + `@helms-ai/docs` template (`Helms-AI/plugin-site-template`), with all GitHub deployment workflows (`deploy-site.yml`, `sync-ryanhelms-deps.yml`), `deploy.config.json`, pre-commit scripts, and validation scripts living directly inside the repo.
3. **Canonical OKF 0.2 documentation & pre-commit parity (`forge_init_docs`, `forge_check_docs`):** Initializes canonical OKF 0.2 `docs/` bundles, mounts protected runtime plugin assets (`skills/`, `commands/`, `references/`, `knowledge/`) read-only, enforces loose-doc hygiene, and guards commits via `.githooks/pre-commit` (`site/scripts/check-docs-precommit.mjs`).
4. **Autonomous pre-first-deploy configuration (`forge_configure_deploy`):** Automatically converts every templated placeholder across `deploy.config.json`, `wrangler.jsonc`, `plugin.site.json`, `package.json`, `index.html`, and local `.github/workflows/*.yml` to exact repo-specific values before first deployment.
5. **GitHub deployment checks** (`forge_validate_deploy`, `forge_setup_github`) verify site configuration, documentation, rule projections and access to Cloudflare secrets. The checks report missing or conflicting names without changing grants or displaying credentials.
6. **Shared Rulebook v3 multi-hub & `@helms-ai/*` package sync (`forge_sync_rules`, `forge_sync_deps`):** Subscribes `.rules/` (config v3 `hubs[]`) to the public `plugin-full` pack from [`ryanhelms/rulebook-global-hub`](https://github.com/ryanhelms/rulebook-global-hub), supports migrating legacy v1/v2 repos (`--migrate`), and tracks latest `@helms-ai/tokens`, `@helms-ai/ui`, `@helms-ai/docs`, `@helms-ai/okf`, and `@helms-ai/mcp-kit` packages.
7. **Lockstep versioning & pre-release audit (`forge_bump_version`, `forge_audit`, `forge_deploy_plan`):** Keeps all plugin + site manifests version-aligned and runs staged `claude plugin validate --strict`.

## Skills

| Skill | Purpose |
| :--- | :--- |
| `forge-new` | Scaffold a new multi-harness plugin with self-contained Cloudflare site + synced rulebook hub |
| `forge-site` | Add, auto-configure, validate, or preview a self-contained React+Vite Cloudflare website |
| `forge-release` | Auto-configure/validate deploy config, bump versions in lockstep, and ship to marketplace + Cloudflare |
| `forge-rules` | Sync shared Rulebook v3 hubs (`rulebook-global-hub` + layered/inherited hubs), migrate legacy configs, and update `@helms-ai/*` dependencies |
| `forge-audit` | Run full cross-harness, local deploy config, vendoring, and strict Claude validation checks |
| `forge-adopt` | Review ownership and record a baseline for an existing plugin. |
| `forge-develop` | Check local changes, hook setup and site parity before opening a pull request. |
| `forge-upgrade` | Preview migrations, apply a reviewed plan and check for remaining drift. |
| `forge-repair` | Repair supported drift while preserving local customizations. |
| `forge-doctor` | Diagnose a failing check and identify the owner of each fix. |
| `forge-verify` | Confirm publication against a merged revision and retry pending targets. |

## Marketplace name

Plugins install from `Helms-AI/marketplace` as `<plugin>@helms-ai`. `check` warns with `marketplace.legacy-name` for each file that still uses the old name `ryanhelms`. Preview the fix with `repair --finding marketplace.legacy-name --dry-run`, then apply the reviewed plan. See the [CLI reference](docs/reference/cli-and-mcp.md#fix-a-legacy-marketplace-name).

## MCP Tools & CLI

Run via MCP (`plugin-forge` stdio server) or CLI (`node scripts/plugin-forge.mjs <cmd>`):

- `forge_status` / `status`
- `forge_diff` / `diff`
- `forge_adopt` / `adopt`
- `forge_plan` / `plan`
- `forge_upgrade` / `upgrade`
- `forge_repair` / `repair`
- `forge_rollback` / `rollback`
- `forge_check` / `check`
- `forge_site_check` / `site-check`
- `forge_release_plan` / `release-plan`
- `forge_prepare_release` / `prepare-release`
- `forge_verify_release` / `verify-release`
- `forge_release_status` / `release-status`
- `forge_inspect` / `inspect`
- `forge_init_plugin` / `init`
- `forge_add_site` / `add-site`
- `forge_configure_deploy` / `configure-deploy`
- `forge_validate_deploy` / `validate-deploy`
- `forge_setup_github` / `setup-github`
- `forge_bump_version` / `bump`
- `forge_audit` / `audit`
- `forge_sync_rules` / `sync-rules`
- `forge_sync_deps` / `sync-deps`
- `forge_init_docs` / `init-docs`
- `forge_check_docs` / `check-docs`
- `forge_deploy_plan` / `deploy-plan`

## Harness SPI

Run `node scripts/plugin-forge.mjs spi register` from a permanent installation. The original lifecycle provider remains available alongside the experimental [0.2 operations](https://plugin-forge.helms.ai/docs/reference/cli-and-mcp) for inspection, reviewed changes and publication verification.

## Development

```bash
npm test
npm run validate
npm run check:rules
npm run validate:deploy
npm run hooks:install
NODE_AUTH_TOKEN=$(gh auth token) npm --prefix site install && npm run site:test
```
