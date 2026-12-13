---
name: forge-verify
description: Verify a public Helms AI plugin release against its merged source commit, diagnose incomplete marketplace or website publication, and recheck outstanding targets without republishing.
---

# Verify a published release

Identify the expected plugin, version and **merged source commit** from the source PR. For squash merges use the squash commit on main. Use the full lowercase 40-character SHA and an X.Y.Z version without a leading v. Keep the same pair throughout verification, even if main advances.

Run `forge_verify_release` with `repo_dir`, `version` and `revision`. Omit `targets` initially to check applicable targets inferred from local files. Compare the inferred list with the intended release destinations. The CLI equivalent uses the installed Forge launcher, target checkout, expected version and merged revision.

```sh
node "$FORGE_CLI" verify-release --repo "$REPO" --version "$VERSION" --revision "$MERGED_SHA"
```

The verifier uses `gh` and `curl` to read public artifacts. It checks the source manifest at the requested revision in `Helms-AI/<plugin>`. The site check supports a configured `<plugin>.helms.ai` domain. For private repositories or custom destinations, use the repository's approved verification process and report which evidence is unavailable.

## Read each result

| Target | Evidence to check |
| --- | --- |
| `workflows` | Successful main push runs for the recognized source CI, site deployment and vendor workflows at the merged SHA |
| `site` | Live `version.json` with matching plugin, version and commit |
| `docs` | Matching site identity and a matching, nonempty `docs.json` |
| `marketplace` | Catalog path, plugin manifest and `.vendored-from` provenance at the same marketplace revision |

Check the marketplace PR and its release workflow separately when required. A successful source workflow alone cannot confirm the public package.

For `pending`, follow the relevant run or PR. For `failed`, inspect the reported mismatch or failed job. For `unknown`, check source identity, tool availability and access. Keep successful results for the same version and revision. Recheck outstanding targets with `forge_release_status` and a comma-separated `targets` string, for example when only site and docs remain.

```sh
node "$FORGE_CLI" release-status --repo "$REPO" --version "$VERSION" --revision "$MERGED_SHA" --targets site,docs
```

Omitting version or revision from status uses the local version or HEAD. Avoid these defaults on a topic branch. Report each applicable target, status and evidence. Only mark a release complete when all expected targets and required release workflows are confirmed. A verification request authorizes reads only.
