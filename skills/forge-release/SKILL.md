---
name: forge-release
description: Autonomously configure local deployment settings, verify GitHub Actions secret access, validate silently on every deploy, bump plugin and website versions in lockstep, run strict validation, and ship to Helms-AI/marketplace and Cloudflare after a reviewed merge to main.
---

# Release and Deploy a Plugin (`forge-release`)

Start with `forge_release_plan` to inspect committed changes and compatibility. Use `forge_validate_deploy`, `forge_configure_deploy`, `forge_setup_github`, `forge_bump_version`, `forge_audit`, and `forge_deploy_plan` for hands-off, repeatable deployments.

## Autonomous Pre-Deploy Gate (Do Not Prompt Unless Broken)

1. **Validate local deployment config + GitHub secrets + package access:** Call `forge_validate_deploy(check_secrets: true)`.
   - If `needsConfiguration: true` (first deployment or templated placeholders remain), **automatically call `forge_configure_deploy`** to update `deploy.config.json`, `wrangler.jsonc`, `plugin.site.json`, `package.json`, `index.html`, `.github/dependabot.yml`, and local `.github/workflows/*.yml` to the exact repo-specific values, then re-run `forge_validate_deploy(check_secrets: true)`.
   - When checks fail, use `forge_setup_github` to identify missing or shadowed deployment secrets. Resolve access for the verified repository ID within the approved scope. Treat GitHub App keys and any custom registry secrets separately.
   - If `ok: true` (`needsUserAction: false`), **proceed silently without asking the user to re-verify deployment settings**.
   - Proceed with local checks while blocked. Release only after access and workflow checks pass.
2. **Audit, OKF docs & dependency check:** Run `forge_audit(run_validate: true)`, `forge_check_docs`, and `forge_sync_deps(dry_run: true)`.
3. **Prepare the release** with `forge_prepare_release`, a newer `version` and a single-line `note`. Review the preview and repeat with the same inputs, `apply` set to true and `plan_digest` set to the returned digest. Check the changelog, site release notes and documentation log. Preserve repository-specific release tooling.
4. **Build & verify:** Run `npm test`, `node .rules/sync.mjs --check`, `npm --prefix site run typecheck && npm --prefix site test && npm --prefix site run check:rules && npm --prefix site run validate:deploy && npm --prefix site run build`, and re-run `forge_validate_deploy(check_secrets: true)`.
5. **Ship:** Commit using Conventional Commits through the active `.githooks/pre-commit` hook (never bypass with `--no-verify`; update affected `docs/` and `docs/log.md` in the same commit) and merge the reviewed PR into `main`. The repo's local `.github/workflows/deploy-site.yml` validates config, verifies Cloudflare secrets, and deploys version-tagged static assets (`--tag v<version>-<short-sha>`), while `.github/workflows/vendor.yml` opens the versioned PR in `Helms-AI/marketplace`.

6. Verify the marketplace copy against the merged source revision. The SPI vendor check only validates declared files. For plugins with a site, verify the deployment run, HTTPS assets and live version against that revision.

7. For public Helms AI releases run `forge_verify_release` with the merged full SHA and expected version. Use `forge_release_status` to retry outstanding targets without publishing again. Check marketplace release completion and required reviews independently. Only report a complete release when each applicable target is confirmed.
