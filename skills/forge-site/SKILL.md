---
name: forge-site
description: Add, auto-configure, check GitHub access for, validate, or preview a self-contained, versioned React+Vite Cloudflare Workers Static Assets website (site/ or standalone) built on @helms-ai/tokens and @helms-ai/ui.
---

# Manage a Plugin Cloudflare Website (`forge-site`)

Use `forge_add_site`, `forge_configure_deploy`, `forge_setup_github`, and `forge_validate_deploy` to attach and maintain a self-contained Cloudflare static website.

## Set up and verify the site

1. **Adding a site (`forge_add_site`):** Stamps the self-contained React + Vite template (`@helms-ai/ui` `PluginSiteTemplate` + `@helms-ai/docs` OKF 0.2 Knowledge Browser) into `site/`, installs tracked `.githooks/pre-commit` at the repo root (and activates `core.hooksPath` if inside Git), initializes canonical OKF 0.2 `docs/` if absent (`forge_init_docs`), auto-detects read-only mounts for `knowledge/`, `references/`, `skills/`, and `commands/` without moving any plugin files, auto-populates `site/plugin.site.json`, wires root `.gitignore` and `package.json` scripts, writes local `.github/workflows/deploy-site.yml`, `sync-ryanhelms-deps.yml`, and `.github/dependabot.yml`, subscribes `.rules/` to the public `plugin-full` pack from `ryanhelms/rulebook-global-hub`, and runs `forge_configure_deploy` automatically.
2. **Updating templated values automatically before first deploy:** Whenever entering a repository cloned from `Helms-AI/plugin-site-template` (or where `forge_validate_deploy` reports `needsConfiguration: true`), call `forge_configure_deploy` immediately to replace every templated placeholder across `deploy.config.json`, `wrangler.jsonc`, `plugin.site.json`, `package.json`, `index.html`, `.github/dependabot.yml`, and local `.github/workflows/*.yml` with repo-specific values.
3. Confirm the remote, owner, numeric repository ID, visibility and deployment target. Use the read-only `forge_setup_github` check. For an approved public Helms-AI site, grant the verified repository access to the two selected Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` through authorized organization administration. Private sites on GitHub Free and personal repositories use their own Actions secrets. Never grant access based on topics alone. Recheck with `forge_validate_deploy(check_secrets: true)`.
   - If secret names are missing or shadowed, resolve their scope before deploying. Verify Cloudflare access only in the deploy step on main. Use the GitHub token with package read permission for builds.
4. Verify locally before pushing:
   - `NODE_AUTH_TOKEN=$(gh auth token) npm --prefix site install`
   - `npm --prefix site run hooks:install`
   - `npm --prefix site run typecheck && npm --prefix site test && npm --prefix site run check:rules && npm --prefix site run validate:deploy && npm --prefix site run build`
   - Confirm `site/dist/version.json` matches `.claude-plugin/plugin.json`'s `version`.
