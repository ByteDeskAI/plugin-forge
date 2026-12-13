---
name: forge-release
description: Plan and prepare a plugin release, validate coordinated version and documentation changes, follow protected source and marketplace merges, and verify publication.
---

# Release a plugin

Match actions to the requested scope. A release plan is read-only. Preparation updates local files. Publication uses the repository's reviewed release process. Pass the plugin root as `repo_dir`. CLI examples use `FORGE_CLI` for the installed Forge `scripts/plugin-forge.mjs` and `REPO` for the target checkout.

## Select the version

Run `forge_release_plan`. Review `base`, `revision`, `breakingChanges`, `recommendedVersion`, blockers and warnings. The default range starts at the latest committed manifest version change. An explicit `base` must be an ancestor with the same release version. Inspect staged and unstaged changes separately.

```sh
node "$FORGE_CLI" release-plan --repo "$REPO"
```

Resolve blockers first. When the recommendation is null, check whether a release was explicitly requested and which changes warrant it. Preserve custom release tooling. For repositories with a site, run `forge_validate_deploy` with `check_secrets` true. If configuration is incomplete, preview `forge_configure_deploy` with `dry_run` true and review proposed workflow and routing changes before applying authorized fixes. Use `forge_setup_github` for access diagnostics by secret name only.

## Prepare one reviewed change

On the release branch, call `forge_prepare_release` with a newer `version` or `patch`, `minor` or `major`, plus a single-line `note`. Review every proposed path, finding and conflict. The CLI defaults to preview.

```sh
node "$FORGE_CLI" prepare-release --repo "$REPO" --version "$VERSION" --note "$NOTE"
```

For an authorized, conflict-free change, use the preview's `planDigest` as `plan_digest` with `apply` true. Keep all other inputs identical. With the CLI, set `DIGEST` to the reviewed value.

```sh
node "$FORGE_CLI" prepare-release --repo "$REPO" --version "$VERSION" --note "$NOTE" --apply --plan-digest "$DIGEST"
```

Preview again if the digest becomes stale. Inspect the actual diff for manifest and lockfile parity, site release notes, changelog, adoption metadata and the documentation log where present. Update affected OKF concepts and examples. Avoid a second version bump.

## Validate and publish

1. Review dependency drift using `forge_sync_deps` with `dry_run` true. Run the repository tests, Rulebook check and `forge_check_docs` where configured. Build any generated vendor outputs before running `forge_audit` with `run_validate` true.
2. For a site, run type checks, tests, deployment validation and build. Confirm the built `dist/version.json` matches the target release. Resolve access or configuration failures before publishing.
3. Commit through the configured hooks using Conventional Commits. Open the source PR, follow required reviews and checks, and squash-merge when authorized. Record the merged full SHA and actual X.Y.Z version.
4. Follow the source deployment and vendor workflows that apply. For `Helms-AI/marketplace`, check the generated PR's provenance and wait for guard checks and reviews before merging. Verify the marketplace release workflow. An already-vendored version may produce no new PR.
5. Use `forge-verify` for the merged revision and version. Report the source PR, release version and evidence per target. Continue checking pending results and surface any unresolved blocker without claiming publication.
