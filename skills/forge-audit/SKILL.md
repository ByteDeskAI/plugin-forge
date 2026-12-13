---
name: forge-audit
description: Audit a marketplace plugin repository for cross-harness manifest parity, vendor.json hygiene, rulebook projection drift, local deployment config validity, GitHub Actions secret access, @helms-ai/* package access, and strict Claude Code validation.
---

# Audit a Plugin Repository (`forge-audit`)

Use `forge_audit`, `forge_validate_deploy`, and `forge_setup_github` before opening a PR or cutting a release.

## Checks Performed

- **Manifest parity:** Verifies `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`, `package.json`, `site/package.json`, and `site/plugin.site.json` share one SemVer version.
- **Local deployment configuration:** Validates `deploy.config.json` (`configured: true`, zero templated placeholders), `wrangler.jsonc` (matching worker name & custom domain, zero hardcoded `account_id`), `plugin.site.json`, `.npmrc`, `.github/dependabot.yml`, root `.gitignore`, and self-contained local `.github/workflows/deploy-site.yml` + `sync-ryanhelms-deps.yml`.
- **GitHub checks** with `check_secrets: true` inspect repository and organization secret names. Report missing names or duplicate scopes, explicit Dependabot secret references and separate App grants. Test native GitHub Packages reads in CI.
- **Marketplace vendoring:** Confirms `vendor.json` includes `.claude-plugin` and excludes `bin/` and `site/`, and `README.md` documents `/plugin install <name> --marketplace Helms-AI/marketplace`.
- **Rulebook alignment:** Verifies `.rules/config.json` uses Rulebook v3 (`hubs[]`) subscribed to `plugin-site-rulebook-hub` (flagging legacy v1/v2 configs for `config migrate`) and runs `.rules/sync.mjs --check`.
- **Pre-commit docs-sync hook:** Verifies tracked `.githooks/pre-commit` (`site/scripts/check-docs-precommit.mjs`) is active (`npm --prefix site run hooks:install`) to catch code-to-docs drift, OKF errors, version mismatches, and rulebook drift before commit.
- **OKF 0.2 documentation & hygiene (`forge_check_docs`):** Validates canonical `docs/` (and any mounted OKF `knowledge/` bundles) with 0 conformance errors and rejects loose `<NAME>.md` documentation files outside `docs/` while exempting `README.md`, `CHANGELOG.md`, `AGENTS.md`, `CLAUDE.md`, `LICENSE`, and `vendor.json` runtime assets.
- **Strict plugin validation:** Stages `vendor.json` output and runs `claude plugin validate --strict` when `run_validate: true`.

When configuration is missing, review the `forge_configure_deploy` preview. Use `forge_setup_github` for read-only diagnostics. Report missing grants or duplicate scopes without changing settings, logging secret values or prompting for credentials in chat.
