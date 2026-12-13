---
name: forge-adopt
description: Bring an existing plugin under Forge management, review file ownership and exclusions, and record a local baseline while preserving authored content.
---

# Adopt an existing plugin

Use this skill for an existing checkout, including a plugin without a website. For a new plugin use `forge-new`. Fresh scaffolds already include a baseline.

## Inspect the checkout

Pass the physical plugin root as `repo_dir` to `forge_inspect` and `forge_status`. Check its name, harnesses, version and capabilities. Compare the selected paths with local changes before capturing a baseline. Preserve unrelated edits and resolve invalid manifests or linked paths first.

- An unmanaged checkout reports unknown drift. Preview adoption with `forge_adopt`.
- An adopted checkout retains its original baseline on repeat adoption. Use `forge_diff` to investigate changes.
- For invalid or partial metadata, review all four documents together and recover the correct snapshot from version control. Avoid deleting metadata or accepting drift by regenerating hashes.

## Review and record

Review `ok`, `findings`, `conflicts` and `changes`. The initial proposal creates only these files.

| File | What to check |
| --- | --- |
| `.forge/manifest.json` | Plugin identity, capabilities and Forge version at capture. A null template revision means the source revision is unknown. |
| `.forge/baseline.json` | Selected paths, suggested owners and SHA-256 hashes of the local bytes. |
| `.forge/policy.json` | Unknown files stay preserved. Use exact selected paths in `excluded` or assign an owner in `owners`. Keep those sets disjoint. |
| `.forge/migrations.json` | The initial list of applied migrations is empty. |

For an authorized change with a successful preview, repeat `forge_adopt` with the same `repo_dir`, `apply` set to true and `plan_digest` set to the returned `planDigest`. Preview again if the checkout or inputs change.

For the CLI, run from the Plugin Forge package directory with `repo` set to the absolute plugin root.

```sh
node scripts/plugin-forge.mjs inspect --repo "$repo"
node scripts/plugin-forge.mjs status --repo "$repo"
node scripts/plugin-forge.mjs adopt --repo "$repo" --dry-run
```

Set `digest` to the reviewed adoption digest before applying.

```sh
node scripts/plugin-forge.mjs adopt --repo "$repo" --apply --plan-digest "$digest"
node scripts/plugin-forge.mjs diff --repo "$repo"
```

Review any policy overrides with the repository owner. Use `plugin` for authored files, `shared` for jointly maintained configuration, `rulebook` and `template` for their respective upstreams, and `forge` for confirmed generated assets. Verify `forge_check` and the Git diff. Include untracked adoption files in the review and commit all four together before upgrading. Report any remaining findings. Adoption does not install hooks or publish a release.
