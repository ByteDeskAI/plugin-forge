---
name: forge-new
description: Create a new Claude Code, Codex and Antigravity plugin with OKF documentation, local CI, tracked hooks, Rulebook and an optional Cloudflare site. Use forge-adopt for existing plugins.
---

# Create a marketplace plugin

## Preview the target

1. Establish the lowercase kebab-case name, target directory, description and GitHub owner. Use the supplied domain when a site is requested. The default owner is `Helms-AI`.
2. Check the target before writing. A fresh directory may contain only `.git`. If it already contains implementation files, inspect it with `forge_inspect` and use the `forge-adopt` skill. Initializing over existing files can replace authored content.
3. Preview `forge_init_plugin` with `target_dir`, `name`, `description` and `dry_run` set to true. Add `custom_domain` for the site or set `with_site` to false for a headless plugin. The default Rulebook subscription uses the public `plugin-full` pack from `ryanhelms/rulebook-global-hub`.
4. Review the proposed paths and repeat the authorized initialization with the same settings and `dry_run` set to false. This operation writes local files. Repository provisioning and GitHub access grants are separate tasks.

## Verify the scaffold

- Check all three harness manifests, `vendor.json`, the starter skill and test, OKF 0.2 `docs/`, and the workflows for CI, lifecycle checks and marketplace publication. Inspect the deployment and package workflows when a site is present.
- Successful fresh scaffolds record four files under `.forge/`. Run `forge_status`, `forge_diff` and `forge_check` with `repo_dir` pointing to the new repository. Review any drift before editing. If metadata is incomplete, diagnose it with `forge-doctor` before proceeding.
- Check `git config --get core.hooksPath` after Git initialization. Preserve an existing hook chain. When the generated hooks have no active path, set `git config --local core.hooksPath .githooks`. Pre-push checks are opt-in.
- Confirm rule projections with `forge_sync_rules` and `check` set to true when Rulebook is enabled. A portable configuration alone does not establish that projections were generated.
- Run `npm test`, `forge_check_docs` and `forge_audit` with `run_validate` set to true for the audit. For a website, use `forge-site` to check configuration, the shared design and deployment readiness. Report the scaffold location, adoption state, test results and remaining access requirements.
