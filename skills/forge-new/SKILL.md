---
name: forge-new
description: Scaffold a new multi-harness marketplace plugin repository (Claude Code, Codex, Antigravity) with self-contained local GitHub deploy workflows, tracked .githooks/pre-commit docs-sync hook, a versioned React+Vite Cloudflare static website on @helms-ai/tokens, @helms-ai/ui, and @helms-ai/docs, repo-specific deploy.config.json, GitHub deployment access checks, and synced rulebook-global-hub rules.
---

# Create a New Marketplace Plugin (`forge-new`)

Use `forge_init_plugin` when creating a new plugin destined for `Helms-AI/marketplace`.

## Configure the site and verify access

1. Confirm only the essentials not already provided: lowercase kebab-case `name`, target directory (e.g. `~/GitHub/helms-ai/<name>`), concise description, and optional `<name>.helms.ai` `custom_domain`.
2. Call `forge_init_plugin` — automatically scaffolds AND configures all repo-specific deployment files with zero remaining placeholders:
   - `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`, `vendor.json`, `package.json`, `README.md`, `LICENSE`, starter skill & test.
   - `docs/` canonical OKF 0.2 documentation bundle (`index.md`, `log.md`, `getting-started/`), with protected plugin runtime assets (`skills/`, `commands/`, `references/`, `knowledge/`) mounted read-only via `site/deploy.config.json` `docs.mounts`.
   - `site/` React + Vite + TypeScript Cloudflare Workers Static Assets website using `@helms-ai/tokens`, `@helms-ai/ui` (`PluginSiteTemplate`), and `@helms-ai/docs` (`/docs`, `/docs/graph`, `⌘K` BM25 search, `/llms.txt`), with `site/deploy.config.json`, `site/wrangler.jsonc`, `site/plugin.site.json`, and local `site/scripts/{check-rules,check-docs-precommit,install-hooks,configure-deploy,validate-deploy-config,setup-github-deploy,resolve-version,sync-ryanhelms-deps}.mjs`.
   - Tracked `.githooks/pre-commit` hook enforcing staged code-to-docs parity, OKF 0.2 hygiene, version parity, and rulebook projection freshness (activated via `npm run hooks:install`).
   - Self-contained local `.github/workflows/deploy-site.yml`, `sync-ryanhelms-deps.yml`, `ci.yml`, `vendor.yml`, and `.github/dependabot.yml`.
   - Local GitHub deployment rules under `.rules/` and the public `plugin-full` pack from `ryanhelms/rulebook-global-hub`. Confirm the Rulebook status. If only the portable configuration is available, complete projection sync before claiming the rules are active.
3. Immediately run `forge_validate_deploy` and `forge_audit(run_validate: true)`. If `needsConfiguration` is ever `true`, automatically invoke `forge_configure_deploy` before finishing — never leave templated placeholders behind.
4. Confirm the remote, owner, numeric repository ID, visibility and deployment target. Use the read-only `forge_setup_github` check. For an approved public Helms-AI site, grant the verified repository access to the two selected Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` through authorized organization administration. Private sites on GitHub Free and personal repositories use their own Actions secrets. Never grant access based on topics alone. Recheck with `forge_validate_deploy(check_secrets: true)`.
5. Verify the marketplace and package sync GitHub App grants separately. Keep deployment credentials out of templates. Actions and Dependabot use GitHub Packages access directly.
