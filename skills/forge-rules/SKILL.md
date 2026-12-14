---
name: forge-rules
description: Check or synchronize Rulebook v3 hubs, migrate legacy subscriptions and update shared Helms AI packages. Use for rule projection drift or dependency findings in managed plugins.
---

# Maintain Rulebook and shared packages

Start with `forge_status` and `forge_check` on the target `repo_dir`. For managed plugins, inspect `forge_diff` and the ownership policy before changing shared inputs. Keep edits scoped to the requested rules or dependency updates.

## Rulebook

1. Inspect `.rules/config.json` and any site `deploy.config.json`. The public default is the `plugin-full` pack from `ryanhelms/rulebook-global-hub`. Preserve selected packs, hub order, inherited rules and intentional local overlays.
2. Use `forge_sync_rules` with `check` set to true for a projection check. Review finding `001-rulebook-config` separately. If a legacy v1/v2 subscription needs an authorized migration, run `forge_sync_rules` with `migrate` and `fetch` set to true. Migration writes configuration even when combined with check mode. For a routine upstream refresh, use `fetch` alone.
3. Maintain project rules in `.rules/` and shared policies in the canonical hub. Respect locked rules. Do not hand-edit downloaded hub files, `AGENTS.md`, `CLAUDE.md` or generated rules. Review configuration, hub-lock and projection diffs. Verify with `node .rules/sync.mjs --check` when the embedded sync script is present.

## Shared packages

1. Preview `forge_sync_deps` with `dry_run` set to true. Pass `dirs` as an array of selected package directories, such as `[".", "site"]`. Include `templates/site` separately when updating the Forge starter. Review package lookup failures before writing.
2. For finding `002-package-scope`, coordinate package names, registry configuration, imports and lockfiles. The version sync does not migrate legacy package names. The marketplace suffix `@helms-ai` is not a package scope. Use `forge-repair` with finding `marketplace.legacy-name` for an old marketplace name.
3. For an authorized update, repeat the reviewed dependency sync with `dry_run` set to false. Refresh the matching lockfiles using the project’s package manager. Use the configured GitHub Packages access without printing credentials. Examine changed dependency versions and run affected tests and builds.
4. For sites, run `forge_site_check` and `forge_validate_deploy`. Finish with `forge_check` and report unresolved differences. Never reset the adoption baseline merely to hide drift.
