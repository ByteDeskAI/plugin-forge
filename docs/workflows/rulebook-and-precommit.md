---
type: Playbook
title: Rulebook Hub & Pre-Commit Docs Sync
description: Synchronize shared rules from ryanhelms/plugin-site-rulebook-hub and enforce staged docs-code parity, OKF 0.2 validity, version parity, and rulebook freshness via .githooks/pre-commit.
status: stable
tags: [rulebook, pre-commit, hooks, docs-parity, governance]
generated:
  by: plugin-forge/0.4.1
  at: "2026-12-12T20:25:00Z"
stale_after: "2027-06-12T20:25:00Z"
---

# Rulebook Hub & Pre-Commit Docs Sync

Every plugin repository scaffolded or upgraded by Plugin Forge aligns its multi-harness rules with **`ryanhelms/plugin-site-rulebook-hub`** and protects code-to-docs accuracy locally with a tracked Git pre-commit hook.

## Canonical Rulebook Hub (`ryanhelms/plugin-site-rulebook-hub`)

`forge_init_plugin` and `forge_add_site` initialize `.rules/` with **Rulebook v3** (`version: 3`, ordered `hubs: [...]` array), an embedded `.rules/sync.mjs` compiler, and a subscription to `https://github.com/ryanhelms/plugin-site-rulebook-hub.git`:

- **Plugin + site repositories:** subscribe to `packs: ["plugin-full"]` (14 rules covering core engineering, security, OKF 0.2 documentation standard, code-to-docs parity, pre-commit docs-sync, git branching, release/versioning, plugin authoring, marketplace vendoring, Helms UI, React+Vite sites, Cloudflare static deploy, and rulebook CI sync).
- **Headless plugin repositories (`--no-site`):** subscribe to `packs: ["plugin-core"]`.
- **1-to-many hubs, inheritance, and policy locks:** Repositories can layer additional hubs in `.rules/config.json` `hubs[]` (via `rulebook hub subscribe --hub <name> --packs <packs>`), inherit parent hubs transitively through `rulebook-hub.json` v2 `extends` and `requiredPacks`, and inspect effective provenance and `budgetByOrigin` with `rulebook explain`. Hub rules marked `locked: true` enforce strict policy locks (blocking downstream exclusion, override, or local edits).

Never hand-edit compiled projections (`AGENTS.md`, `CLAUDE.md`, `.claude/rules/`, `.claude/skills/`, `.agents/rules/`) or `.rules/hub/<origin-hub>/` directly. Instead:

```bash
# Check projection drift from repo root or from inside site/
node scripts/plugin-forge.mjs sync-rules --repo . --check
npm --prefix site run check:rules

# Pull upstream updates across all subscribed/inherited hubs and recompile projections
node scripts/plugin-forge.mjs sync-rules --repo . --fetch

# Upgrade a legacy Rulebook v1/v2 repo (singular "hub") to v3 ("hubs[]"), refresh .rules/sync.mjs, and sync
node scripts/plugin-forge.mjs sync-rules --repo . --migrate --fetch
```

Inside `site/`, `npm run check:rules` runs `site/scripts/check-rules.mjs`, which walks upward from `.`, `site/`, or `sites/<name>/` to find the nearest `.rules/sync.mjs` and executes `node .rules/sync.mjs --check` from the repo root. For repo-specific exceptions to non-locked hub rules, author a local file under `.rules/` declaring `overrides: "hub/<origin-hub>/<relPath>"`.

## Tracked Pre-Commit Hook (`.githooks/pre-commit`)

`forge_init_plugin` and `forge_add_site` install an executable `.githooks/pre-commit` script at the repository root from `templates/site/.githooks/pre-commit` (and automatically set `git config core.hooksPath .githooks` if `.git/` is already present). On a fresh clone or after running `git init`, activate the hook once:

```bash
npm --prefix site run hooks:install
# Equivalent root convenience script:
npm run hooks:install
```

The hook locates `scripts/check-docs-precommit.mjs` (at repo root, `site/scripts/`, or `sites/*/scripts/`) and enforces **four fast staged-aware gates** before any commit lands:

1. **Rulebook projection drift:** Whenever `.rules/`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.claude/rules/`, or `.agents/rules/` are staged, runs `node .rules/sync.mjs --check`.
2. **OKF 0.2 & loose-doc hygiene:** Whenever `docs/`, any `*.md`, `deploy.config.json`, `plugin.site.json`, or `vendor.json` are staged, runs `validate-deploy-config.mjs` (including `@helms-ai/docs/check` OKF validation and loose-doc checks).
3. **Version parity (`checkVersionParity`):** Whenever `.claude-plugin/plugin.json` or `site/plugin.site.json` is staged, verifies their `version` fields match in lockstep.
4. **Staged code-to-docs parity (`evaluateStagedDocsParity`):** Whenever public plugin surfaces (`lib/`, `src/`, `cmd/`, `internal/`, `mcp/`, `server/`, `bin/`, `skills/`, `commands/`, `agents/`, `hooks/`, `.claude-plugin/plugin.json`, `vendor.json`, root `package.json`, `go.mod`, `pyproject.toml`, `Cargo.toml`) are staged without any staged change under `docs/` or `plugin.site.json`, the commit is blocked with a concrete remediation checklist. Test-only (`test/`, `tests/`, `*.test.*`, `*.spec.*`, `*_test.go`) and `site/` UI commits do not trigger the plugin-surface gate.

## Handling Commits Safely

- **Never bypass the hook with `git commit --no-verify`.**
- Update the matching OKF concept(s) under `docs/`, add a bullet to `docs/log.md` (and update `site/plugin.site.json` when capabilities, quickstart, or version change), stage those files, and commit normally.
- For pure internal refactors that genuinely have zero user or architecture documentation impact, explicitly acknowledge the gate via:

```bash
DOCS_SYNC_OK=1 git commit -m "refactor: internal helper cleanup"
```

## Verifying the Hook Deterministically

You can exercise `check-docs-precommit.mjs` without mutating the Git index using `--staged-files`, plus Vitest unit tests in `site/src/precommit.spec.ts`:

```bash
# Fails (exit 1): public plugin file staged without docs/
node site/scripts/check-docs-precommit.mjs --staged-files "lib/docs.mjs"

# Passes (exit 0): public plugin file paired with docs/ update
node site/scripts/check-docs-precommit.mjs --staged-files "lib/docs.mjs,docs/index.md"
```

## Related Documentation

- Return to [Plugin Forge Overview](../getting-started/overview.md) or [Quickstart](../getting-started/quickstart.md).
- Review OKF bundle layout and frontmatter requirements in [OKF 0.2 Documentation](okf-docs.md).
- See CI parity enforcement in [Autonomous Cloudflare Deploy](autonomous-deploy.md).
- Check `forge_sync_rules` and `forge_audit` flags in [CLI & MCP Reference](../reference/cli-and-mcp.md) and skill responsibilities in [Skills & Architecture Reference](../reference/skills-and-architecture.md).
