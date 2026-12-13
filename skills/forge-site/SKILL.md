---
name: forge-site
description: Attach, configure or verify a React and Vite plugin site on Cloudflare Workers Static Assets. Compare shared design, dependency ranges, lockfiles and OKF mounts while preserving local customizations.
---

# Manage a plugin site

## Identify the layout

Start with `forge_inspect` and the repository’s deployment files. Pass the repository root as `repo_dir`. A nested site uses `site/deploy.config.json`. A standalone site keeps that file at its root.

- **New site on an existing plugin.** Preview `forge_add_site` with `dry_run` set to true. Review `custom_domain`, `worker_name`, read-only documentation mounts, hooks, Rulebook and local workflows before running the authorized write. A configured site is validated without regeneration by default. Reserve `overwrite` for explicit regeneration.
- **First deployment.** If `forge_validate_deploy` reports `needsConfiguration`, preview `forge_configure_deploy` with `dry_run` set to true. Verify the repository URL, site path, Worker, domain, selected packs and dependency directories. Protect authored pages, local bindings and customized workflows. Apply the requested configuration and validate again.
- **Existing site.** Run `forge_site_check` for an offline comparison. Inspect the six shared files, CSS and font-license import order, exact shared package ranges, locks and documentation mounts. A difference may be intentional. Review the report before changing the site.

## Resolve drift and verify

1. For design drift, use the canonical `Helms-AI/plugin-site-template` checkout and run `npm run sync:design -- --check --json <site-directory>` with the absolute target path. Route selected multi-site changes through Helms CTL. Preserve entry code, extension pages, product styles and branding. Use `forge-rules` for package updates.
2. With dependencies installed, run the site’s typecheck, tests, Rulebook check, deployment validation and build. For a nested site, use `npm --prefix site run typecheck`, `npm --prefix site test`, `npm --prefix site run check:rules`, `npm --prefix site run validate:deploy` and `npm --prefix site run build`. For a standalone site run the same scripts at its root. Compare `dist/version.json` in the site directory with the intended release. Check navigation with the keyboard and inspect narrow and wide layouts.
3. For deployment access, confirm the remote owner, repository ID, visibility and target. Use the read-only `forge_setup_github` and recheck `forge_validate_deploy` with `check_secrets` set to true. Report missing or shadowed names only. Keep package access, marketplace publishing and deployment grants separate.
4. Run `forge_site_check` again. On managed plugins review `forge_diff` and `forge_check`. After release, use `forge-verify` for live site and documentation evidence.
