---
type: Architecture
title: Plugin lifecycle baseline
description: Public repository layouts, adoption order and ownership boundaries at the start of the Plugin Forge 1.0 rollout.
status: stable
tags: [architecture, adoption, compatibility, migration]
generated:
  by: process:fleet-inventory
  at: "2026-12-13T20:39:00Z"
stale_after: "2027-01-13T20:39:00Z"
---

# Plugin lifecycle baseline

On December 13, 2026, **11 public plugin repositories** shared a site deployment and marketplace workflow layout. A twelfth planned target, MCP App Developer, was visible through the [public marketplace](https://github.com/Helms-AI/marketplace/tree/08436f3a/plugins/mcp-app-developer). Its published package establishes what users can install. Source-level checks must run in its own repository.

## Compatibility and adoption order

The table records default-branch Git trees and GitHub check rollups at the linked revisions. All 11 source trees included a Claude Code manifest, an OKF 0.2 index, Rulebook configuration, a tracked pre-commit hook, site deployment configuration, a local deployment validator, `vendor.json`, and both `deploy-site.yml` and `vendor.yml`. The harness column lists additional root manifests. A tracked hook still requires local activation. Check results describe the recorded commits and do not certify adoption or live deployment.

| Wave | Source revision | Additional harness manifests | Checks | First compatibility check |
| --- | --- | --- | --- | --- |
| 0 | [plugin-forge](https://github.com/Helms-AI/plugin-forge/tree/01389427) | Codex, Antigravity | Passed | Keep Forge’s own site separate from its bundled starter. |
| 1 | [modsmith](https://github.com/Helms-AI/modsmith/tree/1f5582fe) | None | Passed | Preserve the Claude-only layout and both npm lockfiles. |
| 1 | [harness-coordinator](https://github.com/Helms-AI/harness-coordinator/tree/d3e60143) | None | Passed | Keep plugin hooks separate from Git hooks. |
| 2 | [crew](https://github.com/Helms-AI/crew/tree/5e23a9c6) | Codex, Antigravity | Passed | Preserve authored role skills. |
| 2 | [harness-detection](https://github.com/Helms-AI/harness-detection/tree/b9c96bc1) | Codex, Antigravity | Passed | Check MCP configuration across harnesses. |
| 2 | [mcp-app-developer](https://github.com/Helms-AI/marketplace/tree/08436f3a/plugins/mcp-app-developer) | Package only | Unassessed | Establish the source baseline before proposing edits. |
| 3 | [harness-spi-architect](https://github.com/Helms-AI/harness-spi-architect/tree/e2618f49) | Codex, Antigravity | Passed | Review the separate root `plugin.json` and packaged runtime. |
| 3 | [harness-spi-registry](https://github.com/Helms-AI/harness-spi-registry/tree/caeed3e6) | Codex, Antigravity | Passed | Preserve the registry layout without assuming `capabilities.json`. |
| 4 | [agent-bus](https://github.com/Helms-AI/agent-bus/tree/9a458e95) | Codex | Passed | Distinguish nested plugins from the root package. |
| 4 | [northstar](https://github.com/Helms-AI/northstar/tree/0456fa38) | Codex, Antigravity | Passed | Preserve Worker bindings during site updates. |
| 5 | [rulebook](https://github.com/Helms-AI/rulebook/tree/0f15f3af) | Codex, Antigravity, Cursor | Passed | Preserve the extra Cursor manifest and canonical rules. |
| 5 | [harness-spi](https://github.com/Helms-AI/harness-spi/tree/39099800) | Codex, Antigravity | Passed | Verify the contract catalog and existing consumers before release. |

The waves are proposed sequencing. Before each wave, refresh the source revision, inspect local changes, test the proposed migration on a copy, and verify that a second run produces no additional edits. Record the merged source revision and verify each applicable publication target separately.

## Other layouts

- [Harness Router](https://github.com/Helms-AI/harness-router/tree/d8aad2d7) has a configured site, OKF docs and local validation. Its release workflow differs from the common vendor layout. Assess site and documentation adoption separately from publishing.
- [Agentflow](https://github.com/Helms-AI/agentflow/tree/deb5296a) and [SBX](https://github.com/Helms-AI/sbx/tree/155ea5c8) have plugin manifests and nested plugins without a root `site/deploy.config.json`. Identify the release unit before considering partial adoption.
- [Helms Design](https://github.com/Helms-AI/marketplace/tree/08436f3a/plugins/helms-design) appears in the catalog. Establish the authoritative source before attempting any migration. Keep marketplace copies out of the source migration queue.

## Interface baseline at Forge 0.7.2

The [CLI and MCP reference](../reference/cli-and-mcp.md) pairs 12 operations across scaffolding, deployment, validation, synchronization, documentation and versioning. Five [agent skills](../reference/skills-and-architecture.md) guide those tasks. The [provider declaration](https://github.com/Helms-AI/plugin-forge/blob/01389427/capabilities.json) exposes six operations through `plugin-lifecycle@0.1`.

| Responsibility | CLI | SPI |
| --- | --- | --- |
| Create a plugin | `init` | `scaffold` |
| Configure and check a site | `configure-deploy`, `validate-deploy` | `configure-deploy`, `validate-deploy` |
| Audit and version | `audit`, `bump` | `audit`, `bump-version` |
| Add a site, check GitHub access and plan deployment | `add-site`, `setup-github`, `deploy-plan` | No equivalent |
| Synchronize and maintain documentation | `sync-rules`, `sync-deps`, `init-docs`, `check-docs` | No equivalent |
| Check declared marketplace files | No equivalent | `vendor` |

The [0.7.2 vendor implementation](https://github.com/Helms-AI/plugin-forge/blob/01389427/lib/sync.mjs) counts existing paths. Its result cannot establish that files were copied or a release was published. Verify the marketplace revision and [site deployment](../workflows/autonomous-deploy.md) independently.

## Ownership during migration

Shared filenames alone cannot establish who generated a file. Record source revisions and compare content before assigning ownership. Preserve unknown files, authored skills, documentation, branding, local workflows and deployment bindings. Delegate rule projections to [Rulebook](../workflows/rulebook-and-precommit.md) and shared design updates to the [site template](https://github.com/Helms-AI/plugin-site-template/tree/dd55f0b4). Review changes to shared manifests and lockfiles together. Keep each repository independently buildable and deployable.
