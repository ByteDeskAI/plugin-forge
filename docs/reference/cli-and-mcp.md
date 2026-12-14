---
type: Reference
title: CLI & MCP Reference
description: Complete matrix of all 26 Plugin Forge CLI subcommands, flags, and corresponding JSON-RPC 2.0 stdio MCP server tools.
status: stable
tags: [reference, cli, mcp, tools, flags]
generated:
  by: plugin-forge/1.0.0
  at: "2026-12-13T21:15:02Z"
stale_after: "2027-06-11T21:15:02Z"
---

# CLI & MCP Reference

Plugin Forge exposes identical capabilities through its zero-dependency Node.js CLI (`node scripts/plugin-forge.mjs <cmd>`) and JSON-RPC 2.0 stdio MCP server (`node scripts/plugin-forge.mjs mcp`, protocol version `2025-06-18`, server name `plugin-forge`).

New websites open command examples on **Ask your harness**. Set `harnessPrompt` beside each installer and quickstart `command`. Use `command-examples.json` for the corresponding requests in published documentation. Include the exact CLI syntax and verified MCP equivalents. For independent commands in one block, provide `steps` with a request and exact command for each operation. Readers can then select one step or copy the whole sequence.

## Complete 26-Tool Matrix

| MCP Tool | CLI Command & Key Flags | Purpose |
| :--- | :--- | :--- |
| `forge_status` | `status [--repo <dir>]` | Show adoption status, capabilities and a summary of changes in this repository. |
| `forge_diff` | `diff [--repo <dir>]` | Compare selected local files to the adopted baseline without network access. |
| `forge_adopt` | `adopt [--repo <dir>] [--dry-run] [--apply --plan-digest <sha256>]` | Preview the four adoption files and flag conflicts without writing anything. |
| `forge_plan` | `plan [--repo <dir>]` | Show the proposed upgrade and any conflicts without writing files. |
| `forge_upgrade` | `upgrade [--repo <dir>] [--dry-run] [--apply --plan-digest <sha256>]` | Preview supported migrations for this adopted plugin. |
| `forge_repair` | `repair [--repo <dir>] [--finding <code>] [--dry-run] [--apply --plan-digest <sha256>]` | Show available repairs and identify changes requiring manual review. |
| `forge_rollback` | `rollback [--repo <dir>] [--dry-run] [--apply --plan-digest <sha256>]` | Preview restoration of the last uncommitted migration without changing the index. |
| `forge_check` | `check [--repo <dir>] [--fail-on <level>]` | Check lifecycle findings and show a Markdown summary without running the plugin. |
| `forge_site_check` | `site-check [--repo <dir>]` | Compare this site with the reviewed template and report package, documentation and deployment issues. |
| `forge_release_plan` | `release-plan [--repo <dir>] [--base <revision>]` | Review local commits and recommend a release version with readiness findings. |
| `forge_prepare_release` | `prepare-release --version <version> [--repo <dir>] [--note <text>] [--dry-run] [--apply --plan-digest <sha256>]` | Preview the next patch release and show metadata changes without publishing. |
| `forge_verify_release` | `verify-release --version <version> --revision <sha> [--repo <dir>] [--targets <list>]` | Verify the public Forge 0.12.0 release against its merged source commit. |
| `forge_release_status` | `release-status [--repo <dir>] [--version <version>] [--revision <sha>] [--targets <list>]` | Check publication for this checkout and show individual target evidence. |
| `forge_inspect` | `inspect [--repo <dir>]` | Read identity, harness and workflow files, ownership suggestions, SHA-256 hashes and structured findings offline. |
| `forge_init_plugin` | `init <dir> --name <slug> [--display-name <title>] [--description <text>] [--author <owner>] [--custom-domain <host>] [--no-site] [--no-rulebook] [--dry-run]` | Scaffold a complete multi-harness plugin with `docs/`, `site/`, `.githooks/pre-commit`, `.rules/` subscribed to `rulebook-global-hub`, and local workflows |
| `forge_add_site` | `add-site [--repo <dir>] [--custom-domain <host>] [--worker-name <name>] [--overwrite] [--no-rulebook] [--dirs ".,site"] [--commit-mode pr\|direct] [--dry-run]` | Attach and configure a new site while keeping existing site files and workflows. If `site/deploy.config.json` exists, report validation results and zero writes unless `--overwrite` or MCP `overwrite: true` is set. |
| `forge_configure_deploy` | `configure-deploy [--repo <dir>] [--name <slug>] [--display-name <title>] [--repository <url>] [--domain <host>] [--worker <name>] [--dirs ".,site"] [--commit-mode pr\|direct] [--dry-run]` | Replace all templated placeholders across `deploy.config.json`, `wrangler.jsonc`, `plugin.site.json`, `package.json`, `index.html`, `.github/dependabot.yml`, and local workflows; auto-detect read-only `docs.mounts` |
| `forge_validate_deploy` | `validate-deploy [--repo <dir>] [--check-secrets] [--allow-template] [--skip-rulebook]` | Validate local deploy config, OKF 0.2 docs conformance, loose-doc hygiene, rulebook projection sync, and optional repository and organization Actions secret names |
| `forge_setup_github` | `setup-github [--repo <dir>] [--dry-run]` | Check [GitHub deployment access](../workflows/github-access.md) without changing credentials. A dry run checks local configuration only. |
| `forge_bump_version` | `bump <patch\|minor\|major\|X.Y.Z> [--repo <dir>] [--note <text>] [--dry-run]` | Update the [plugin and site manifests](skills-and-architecture.md), including `capabilities.json` when present, and optionally prepend a site release note. The bump also updates existing npm lockfiles and shrinkwraps at the root and in `site/`, preserving dependency versions. |
| `forge_audit` | `audit [--repo <dir>] [--validate] [--check-secrets]` | Audit manifest parity, `vendor.json` hygiene, `README.md` install line, Rulebook v3 `hubs[]` alignment (and legacy v1/v2 detection), local deploy config, and optional staged `claude plugin validate --strict` |
| `forge_sync_rules` | `sync-rules [--repo <dir>] [--check] [--fetch] [--migrate]` | Check drift (`--check`), migrate legacy v1/v2 `.rules/` configs to v3 `hubs[]` and refresh `.rules/sync.mjs` (`--migrate`), or synchronize `.rules/` projections across subscribed/inherited hubs (`--fetch`) |
| `forge_sync_deps` | `sync-deps [--repo <dir>] [--dirs ".,site"] [--dry-run]` | Check or update `@helms-ai/*` packages (`@helms-ai/tokens`, `@helms-ai/ui`, `@helms-ai/docs`, `@helms-ai/okf`, `@helms-ai/mcp-kit`) across specified directories |
| `forge_init_docs` | `init-docs [--repo <dir>] [--name <slug>] [--display-name <title>] [--description <text>] [--domain <host>] [--docs-root <path>] [--overwrite] [--dry-run]` | Initialize a canonical OKF 0.2 `docs/` bundle (`index.md`, `log.md`, `getting-started/`) without modifying protected plugin runtime files |
| `forge_check_docs` | `check-docs [--repo <dir>] [--docs-root <path>]` | Run `@helms-ai/docs/check` OKF 0.2 conformance and `vendor.json`-aware loose-doc hygiene checks (with zero-dependency fallback before `npm install`) |
| `forge_deploy_plan` | `deploy-plan [--repo <dir>] [--check-secrets]` | Inspect git branch/working-tree status, audit/validation results, and required secrets to produce an ordered release checklist with a reviewed pull request and post-merge verification |
| — | `spi <register\|unregister\|status\|explain> [--repo <dir>]` | Register, unregister, inspect, or explain `plugin-lifecycle@0.1` and `plugin-lifecycle@0.2` provider registration and `rulebook-engine@0.1` / `secret-provider@0.1` SPI resolution |

## Bundled Site Scripts (`site/scripts/`)

Every scaffolded or upgraded site includes standalone scripts wired into `site/package.json`:

| npm Script (in `site/`) | Script Path | Purpose |
| :--- | :--- | :--- |
| `npm run check:rules` | `scripts/check-rules.mjs` | Portable upward-searching `.rules/sync.mjs --check` runner |
| `npm run check:precommit` | `scripts/check-docs-precommit.mjs` | Staged rulebook drift, OKF 0.2, version parity, and code-to-docs parity gate |
| `npm run hooks:install` | `scripts/install-hooks.mjs` | Sets `git config core.hooksPath .githooks` and ensures `.githooks/pre-commit` is executable |
| `npm run validate:deploy` | `scripts/validate-deploy-config.mjs` | Validates local deploy config, OKF docs, loose-doc hygiene, and rulebook sync |
| `npm run validate:deploy:secrets` | `scripts/validate-deploy-config.mjs --check-secrets` | Checks GitHub Actions secret names and any explicit Dependabot secret references |
| `npm run configure:deploy` | `scripts/configure-deploy.mjs` | Configures repo-specific deploy config, Wrangler config, Dependabot, and local workflows |
| `npm run setup:github` | `scripts/setup-github-deploy.mjs` | Reports missing or conflicting secret names without writing them |
| `npm run sync:deps` | `scripts/sync-ryanhelms-deps.mjs` | Checks and updates `@helms-ai/*` dependencies from GitHub Packages |

## Related Documentation

- Start with [Plugin Forge Overview](../getting-started/overview.md) and [Quickstart](../getting-started/quickstart.md).
- Explore shipped skills and internal modules in [Skills & Architecture Reference](skills-and-architecture.md).
- Deep-dive into [OKF 0.2 Documentation](../workflows/okf-docs.md), [Rulebook Hub & Pre-Commit Docs Sync](../workflows/rulebook-and-precommit.md), [GitHub deployment access](../workflows/github-access.md), and [Autonomous Cloudflare Deploy](../workflows/autonomous-deploy.md).

## Inspect an unfamiliar repository

Run `node scripts/plugin-forge.mjs inspect --repo .` or ask your harness to inspect this plugin with `forge_inspect`. The report distinguishes errors from warnings and includes a suggested remedy and path for each finding. Capability flags report file presence only. No repository code runs. Unknown layouts need review before adoption.

MCP calls must use the declared property names and types. Unknown arguments, missing required values and incorrectly typed flags fail before execution.

## Adopt an existing plugin

1. Inspect the plugin, then run the adoption preview in the table above. Check the plugin identity, ownership suggestions, findings and four proposed destinations. Resolve errors before applying.
2. Repeat the command with `--apply` and `--plan-digest` followed by the returned `planDigest`. In MCP, set `apply` to true and `plan_digest` to the same digest. A moved checkout, changed input or stale digest requires a new preview.
3. Commit the four metadata files together. Review drift with the status and diff commands. An unadopted repository reports unknown drift. Repeat adoption preserves existing changes.

The version 1 schemas live in `schemas/forge/`. The manifest records identity, detected capabilities and the Forge version taking the snapshot. The template revision stays null when provenance is unknown. The baseline records SHA-256 hashes of selected files. The migrations ledger starts empty.

For partial adoption, edit `.forge/policy.json`. Add exact selected paths to `excluded` or set a path in `owners` to `plugin`, `shared`, `rulebook`, `template` or `forge`. Keep overrides and exclusions disjoint. Other paths remain outside management. Invalid or partial metadata requires review. See the [fleet baseline](../architecture/fleet-baseline.md) for ownership guidance.

## Review migrations and repairs

Commit the adoption metadata and affected paths before an upgrade. The plan command previews the same changes as upgrade. Repair can filter by one finding with `--finding` or the MCP `finding` argument. Preview each operation first. To apply it, supply its own reviewed digest using the same flags as adoption. Changing the repository, selected inputs or proposal invalidates that digest.

| Area | Handling |
| --- | --- |
| 001 Rulebook and 002 packages | Report legacy subscriptions or dependencies for the owning tools. Review imports and regenerate dependency locks together. |
| 003 Marketplace | Rewrite recognized default catalog references. Preserve custom installer text. |
| `marketplace.legacy-name` | Replace the old marketplace name `ryanhelms` with `helms-ai` in install suffixes. See below. |
| 004 Workflows, 005 Dependabot and 006 hooks | Compare against known generated files. Preserve recognized local preambles and schedules. Ambiguous custom files need review. |
| 007 Site config | Normalize recognized registry and OKF configuration. |
| 008 Version parity | Use the adopted primary version when it is unchanged. Select `version.mismatch` for this repair alone. |
| 009 Template | Delegate shared design updates to the canonical template. |
| 010 SPI | Normalize recognized contract declarations. Review unknown provider details separately. |

Validate the resulting diff before committing. The ledger records applied migrations and refreshes only the affected baseline entries. In a Git worktree, rollback uses the original committed files and a local receipt of paths and hashes. It can recover an interrupted migration when each affected file still matches a known state. Preview rollback again to get its own digest. A changed commit, index or later edits can prevent restoration. Rollback leaves Git history intact. Outside Git, caught write errors use transaction recovery only.

## Fix a legacy marketplace name

The marketplace name is `helms-ai`. Plugins install as `<plugin>@helms-ai`. The check command warns with `marketplace.legacy-name` for each file that still uses the old name `ryanhelms` as an install suffix, as the `marketplaceAlias` value or in "the … catalog" text. The finding gives the file, the count and the line numbers.

Forge scans `README.md`, the harness manifests, the site descriptors and command examples, and text files under `docs/`, `skills/`, `commands/` and `agents/`. It never matches `@ryanhelms/<package>` npm scopes, GitHub owners such as `ryanhelms/rulebook-global-hub`, file names, `CHANGELOG.md`, `docs/log.md` or Rulebook projections.

| Command | What it rewrites |
| --- | --- |
| `upgrade` | Shared files that still match the adopted baseline. It reports every other file. |
| `repair --finding marketplace.legacy-name` | The files above, plus locally edited files and files without a recorded owner. |

Both replace only the name and leave every other byte unchanged. Neither rewrites a path excluded in `.forge/policy.json` or owned by `plugin`, `rulebook` or `template`. Fix those by hand. From the Plugin Forge directory, with `repo` set to the plugin root:

```sh
node scripts/plugin-forge.mjs check --repo "$repo"
node scripts/plugin-forge.mjs repair --repo "$repo" --finding marketplace.legacy-name --dry-run
```

Review the listed files and lines. Set `digest` to the preview's `planDigest`, then apply. A second preview proposes no changes.

```sh
node scripts/plugin-forge.mjs repair --repo "$repo" --finding marketplace.legacy-name --apply --plan-digest "$digest"
```

Adopt the plugin first if it has no baseline. In Git, commit the affected files before applying. A site script copied from an older template can write the old name again when it reconfigures the site, so update the site template too.

## Development checks

The check command and `forge_check` return structured findings, counts, capabilities and a Markdown summary. Choose `error` (default), `warn` or `never` with `--fail-on` or MCP `fail_on`. Advisory mode keeps the original findings visible. This offline check inspects selected files without invoking the target plugin. Keep build, test and strict validation jobs alongside it.

The composite action at the repository root accepts the same threshold through `fail-on`. In consumer workflows, pin the Forge action to the reviewed release commit. Check out the target without persisted credentials and grant read-only contents access. Forge runs its own workflow on pull requests, manual dispatch and Mondays at 08:17 UTC. Review the job summary before applying suggested changes.

On a fresh scaffold, Forge creates the four adoption files after generating the plugin. For an existing project use the reviewed [adoption procedure](cli-and-mcp.md#adopt-an-existing-plugin). See the [local hook guide](../workflows/rulebook-and-precommit.md).

## Check site compatibility

Use the site check on a plugin root or standalone site. It compares six shared design files, the ordered style and font imports, and package ranges against [the reviewed template](https://github.com/Helms-AI/plugin-site-template/tree/fb5de895375088f24d277d773b0b3f0740bb2d18). It also checks npm lock data, documentation mounts and local deployment files. A changed file may be an intentional customization. Review the template’s design sync preview before updating it. No site files are overwritten.

Adoption records this template revision when the design matches. It identifies a matching design baseline without asserting who generated the original repository. The normal check includes results for nested plugin sites. Forge also compares its bundled design and the upstream default branch during scheduled and manual checks.

New repositories receive a read-only workflow pinned to [Forge 0.14.0](https://github.com/Helms-AI/plugin-forge/commit/5e2386306f3ebb3aa7769f4b42803f0b9eb6d650). That version includes offline design and package checks. Update the pin to a reviewed later commit to include new checks.

## Prepare a release and check publication

Start with the release plan. It inspects committed changes since the last manifest version change, including Conventional Commits and declared capabilities. No recommendation means the range contains no release trigger. An explicit base must identify an ancestor in the same release. Review uncommitted edits separately.

Choose a newer version or a patch, minor or major bump. Preview release preparation with a single-line note and inspect the proposed files. Repeat with the same inputs and the reviewed digest, as for adoption. The transaction coordinates version manifests, npm locks, release notes, changelog and an existing documentation bundle. Review the diff and run the [release checks](skills-and-architecture.md) before merging through a pull request. Preparation creates no remote release.

Use verification with the expected version and full 40-character merged source SHA. Release status defaults to the local version and HEAD. From a topic branch, supply the merge revision explicitly. Both commands use GitHub CLI and curl to read evidence for supported public Helms AI releases. The applicable targets are `site`, `docs`, `marketplace` and `workflows`. To check only outstanding targets, pass a comma-separated list to `--targets` or the MCP `targets` argument. This repeats the reads without republishing. Missing, failed or pending evidence prevents a successful verification. A successful subset does not establish the other targets.

## Harness SPI lifecycle operations

Register from a permanent installation using the SPI command in the matrix. Status reports the original provider at the top level and the separate 0.2 descriptor under `v2`. The [published experimental contract](https://harness-spi.helms.ai/v0.1/contracts/plugin-lifecycle@0.2/0.2.0/contract.json) defines the wire fields.

- Use `inspect` to discover identity, adoption and operations. Compare managed files with `diff`.
- Use `plan` with an intent of `adopt`, `upgrade`, `repair` or `prepare-release`. The dedicated adoption, repair and release preparation operations also return previews.
- Submit `apply` with the original options, the reviewed `planDigest` and `approval` set to the literal string `apply`. Recompute a stale plan. Resolve ownership conflicts before retrying.
- For `verify-release`, specify a unique set of publication targets, the expected version and the full merged revision. Check each target status even when the request succeeded.

To run the optional conformance suite from a linked worktree, set `PLUGIN_FORGE_TCK_ROOT` to a trusted Harness SPI checkout before running the test suite. The conformance test uses an isolated provider home. For local development, always use an isolated `HARNESS_SPI_HOME` when testing registration.
