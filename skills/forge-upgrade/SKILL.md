---
name: forge-upgrade
description: Preview and apply supported migrations in an adopted plugin, review template and ownership conflicts, and recover an interrupted or uncommitted upgrade.
---

# Upgrade an adopted plugin

Use `forge_status`, `forge_diff` and `forge_check` with the target plugin root as `repo_dir`. Use `forge-adopt` first if the plugin has no baseline. To target a single finding, use `forge-repair`.

## Plan the upgrade

1. Check the plugin identity, baseline and policy. In Git, all four adoption documents and affected files must be committed and match the index and working tree. Preserve unrelated edits. Finish or roll back a prior uncommitted migration before starting another.
2. Call `forge_plan` or preview `forge_upgrade`. Both produce the upgrade proposal. Review each file, finding and conflict alongside local customizations. Skip writes if `changes` is empty and report any remaining advisory work.
3. Preserve excluded paths and plugin-owned content. Resolve ambiguous workflows and edits with their owners. Use `forge-rules` for upstream rules and dependency work and `forge-site` for template checks. Review delegated work separately. For a `marketplace.legacy-name` warning on an edited or unrecorded file, use `forge-repair` with that finding. A clean migration plan can still include recommendations.

## Apply and verify

When authorized, apply a successful preview by calling `forge_upgrade` with the same `repo_dir`, `apply` set to true and `plan_digest` equal to its `planDigest`. If the plan is stale, preview again and review the differences. Keep each repository's plan separate.

CLI equivalent from the Plugin Forge package directory, with `repo` set to the absolute plugin root and `digest` set after reviewing the preview.

```sh
node scripts/plugin-forge.mjs plan --repo "$repo"
```

```sh
node scripts/plugin-forge.mjs upgrade --repo "$repo" --apply --plan-digest "$digest"
node scripts/plugin-forge.mjs upgrade --repo "$repo" --dry-run
node scripts/plugin-forge.mjs check --repo "$repo"
```

Check `changedFiles`, the Git diff, updated baseline hashes and recorded migrations. Verify the second preview proposes no repeat edits. Run the target's tests and applicable deployment and site checks before staging. Preserve local release workflows.

## Recover before staging

After an interrupted or unwanted upgrade, preview `forge_rollback` in the same Git worktree. Review the restoration paths and use the rollback preview's own digest for authorized recovery.

```sh
node scripts/plugin-forge.mjs rollback --repo "$repo" --dry-run
```

Set `rollback_digest` to this preview's `planDigest`.

```sh
node scripts/plugin-forge.mjs rollback --repo "$repo" --apply --plan-digest "$rollback_digest"
```

Rollback uses the last migration receipt and original Git blobs. Changed HEAD, staged files, newer edits or a different identity can block restoration. Preserve those changes and inspect conflicts individually. Verify the restored diff and run the checks again. Outside Git, caught write failures have transaction recovery only. Persistent rollback applies to uncommitted upgrades and repairs.
