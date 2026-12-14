# Plugin Forge changelog

## 1.1.0 (2026-12-14)

- Plugins install as `<plugin>@helms-ai`. `check` reports `marketplace.legacy-name` for each file that still uses the old catalog name, and `repair --finding marketplace.legacy-name` rewrites it.

## 1.0.0 (2026-12-13)

- Add six skills for adoption, development, upgrades, repair, diagnosis and release verification. Guide all eleven skills through reviewed lifecycle changes.

## 0.14.0 (2026-12-13)

- Expose reviewed lifecycle plans and publication evidence through Harness SPI 0.2 alongside the original provider.

## 0.13.0 (2026-12-13)

- Plan, prepare and verify releases against their merged source revisions.

## 0.12.0 (2026-12-13)

- Compare site designs and dependencies offline, record matching template revisions and include a pinned check workflow for new plugins.

## 0.11.0 (2026-12-13)

- Check plugin changes in Git hooks and GitHub Actions and initialize adoption metadata for new plugins.

## 0.10.0 (2026-12-13)

- Preview and apply ownership-aware migrations, repair version drift and recover uncommitted upgrades.

## 0.9.0 (2026-12-13)

- Preview and apply repository adoption, then compare offline changes against a versioned baseline.

## 0.8.0 (2026-12-13)

- Inspect plugin capabilities offline, validate MCP arguments and roll back version writes after caught errors.

## 0.7.3 (2026-12-13)

- Distinguish vendor checks from publication, plan releases through reviewed pull requests and keep npm lockfiles aligned with package versions.

## 0.7.2 (2026-12-13)

- Use the public `plugin-full` pack from `ryanhelms/rulebook-global-hub` for Plugin Forge and new plugins. Preserve selected packs when reconfiguring a site.

## 0.7.1 (2026-12-12)

- Let new plugin site headers use the full viewport width. Keep the mobile navigation and the content frame unchanged.

## 0.7.0 (2026-12-12)

- Check GitHub deployment access without changing secrets. Retire the old setup modes and rotation flags.
- Generate a separate main-only deployment job and use native GitHub Packages access for Actions and Dependabot.

## 0.6.4 (2026-12-12)

- Publish through `Helms-AI/marketplace` with a dedicated GitHub App in Forge and newly generated plugins. Existing catalog identifiers keep the `@ryanhelms` suffix.
- Check the app key referenced by the vendor workflow. Site provisioning skips the separately managed marketplace key and keeps legacy workflows compatible.

## 0.6.3 (2026-12-12)

- Keep root npm updates enabled and use GitHub Packages only in configured directories when generating Dependabot jobs.
- Add the site job when attaching a site to a new plugin. Preserve customized Dependabot files.

## 0.6.2 (2026-12-12)

- Scaffold sites with the Helms AI package scope, organization access checks and transferred deployment vault.

## 0.6.1 (2026-12-12)

- New plugins default to the Helms-AI GitHub owner. The generated deployment workflow skips Cloudflare for the canonical site template.

## 0.6.0 — 2026-12-12

### Added

- New sites use the shared Helms layout with self-hosted fonts, light and dark themes, and optional guide pages. Press Ctrl+K or ⌘K to search guide pages and documentation together.
- Plugin Forge now tests updates to the bundled site in a temporary plugin with its own documentation and workflows.

### Fixed

- Running `add-site` again validates a configured site without replacing authored content, Worker bindings, or workflows. Use `--overwrite` only when you intend to regenerate the site.
- The dependency sync workflow stops before writing manifests if a package lookup fails. Direct updates require successful verification and a GitHub App token. Other updates go through a pull request.

See the [documentation log](docs/log.md) for earlier releases.
