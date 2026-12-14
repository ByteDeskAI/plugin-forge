---
name: forge-repair
description: Diagnose a Forge finding and preview a narrowly scoped repair such as version parity, then verify the result or restore the last uncommitted migration.
---

# Repair a lifecycle finding

Use this skill when a plugin has a specific actionable finding. For a coordinated version increase, use `forge-release`. For all supported migrations together, use `forge-upgrade`.

## Identify the repair

1. Run `forge_check` and `forge_diff` with `repo_dir` set to the physical plugin root. Confirm adoption, the affected paths and the original finding code. For unmanaged plugins start with `forge-adopt`.
2. Preview `forge_repair` with **one** `finding` code. Omitting the filter considers all supported repairs. An empty proposal can mean that a finding needs manual work, the path is excluded or the code has no automatic repair.
3. Review `changes`, `findings` and `conflicts`. Where multiple migrations touch one file, review a combined upgrade separately. Preserve local edits, ownership restrictions and custom workflows. Never widen a requested repair silently.

For example, `version.mismatch` can align secondary metadata and npm lockfile roots to the primary version when it still matches the adopted version. A changed primary version or incomplete parity repair needs release review.

`marketplace.legacy-name` replaces the old marketplace name `ryanhelms` with `helms-ai` in install suffixes such as `<plugin>@helms-ai`, in `marketplaceAlias` and in catalog text. With this `finding`, the repair also covers locally edited files and scanned files without a recorded owner, such as `README.md`, `docs/` and `skills/`. It changes only the name. It reports paths owned by `plugin`, `rulebook` or `template` for manual work and never touches npm scopes, GitHub owners, changelogs or Rulebook projections.

## Apply the reviewed scope

In Git, verify that the four adoption files and affected inputs are committed and unchanged in both the index and working tree. When the repair is authorized and the proposal succeeds, repeat `forge_repair` with the same `repo_dir` and `finding`. Pass `apply` as true and the reviewed `planDigest` as `plan_digest`. Refresh and review any stale proposal.

From the Plugin Forge package directory, set `repo` to the absolute target path and preview the parity repair.

```sh
node scripts/plugin-forge.mjs repair --repo "$repo" --finding version.mismatch --dry-run
```

Set `digest` to the reviewed repair digest, then apply and check the same scope.

```sh
node scripts/plugin-forge.mjs repair --repo "$repo" --finding version.mismatch --apply --plan-digest "$digest"
node scripts/plugin-forge.mjs repair --repo "$repo" --finding version.mismatch --dry-run
node scripts/plugin-forge.mjs check --repo "$repo"
```

Verify the original finding cleared, inspect the file diff and run relevant tests. Report any unrelated findings separately. If a repair was interrupted or needs reversal, preview `forge_rollback` before staging. Review its paths, then use its own digest with `apply` set to true and `plan_digest` for authorized restoration. A newer edit, changed index or changed commit can prevent rollback. Preserve those changes. Persistent recovery requires the original Git worktree.
