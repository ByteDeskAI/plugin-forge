---
type: Guide
title: OKF 0.2 Documentation
description: Author canonical OKF 0.2 docs under docs/, mount protected runtime plugin assets read-only, and enforce the vendor.json-aware loose-doc CI gate.
status: stable
tags: [okf, documentation, hygiene, mounts, knowledge-graph]
generated:
  by: plugin-forge/0.4.0
  at: "2026-12-12T20:25:00Z"
stale_after: "2027-06-12T20:25:00Z"
---

# OKF 0.2 Documentation

All documentation across `ryanhelms/marketplace` plugins follows one canonical format: **OKF 0.2 under `docs/`**, compiled into the deployed site by `@helms-ai/docs` (`^0.2.1`) with an interactive force-directed knowledge graph (`/docs/graph`), collapsible and pinnable side rails, weighted BM25 `⌘K` search, SHA-256 content digests, and `/llms.txt` + `/llms-full.txt` agent endpoints.

## Bundle Layout Requirements

- **`docs/index.md`:** Carries **only** `okf_version: "0.2"` in YAML frontmatter and groups subfolder links under `##` headings.
- **Subfolder `index.md` files (`docs/<folder>/index.md`):** Contain **no** YAML frontmatter and group relative concept links under at least one `##` heading.
- **`docs/log.md`:** Contains **no** YAML frontmatter and records dated `## YYYY-MM-DD` entries newest-first, using each date at most once.
- **Concept files (`docs/<folder>/<slug>.md`):** Start with valid OKF 0.2 frontmatter (`type`, `title`, `description`, `status`, `tags`, `generated: { by, at }`, `stale_after`) and use relative `.md` cross-links inside `docs/` (never leading-slash `/docs/...`).

## Protected Plugin Runtime Boundary

Runtime plugin assets declared in `vendor.json` (`skills/`, `commands/`, `references/`, `knowledge/`, `agents/`, `hooks/`, `scripts/`, `templates/`, `evals/`) and standard root files (`README.md`, `CHANGELOG.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SOURCE.md`) **stay in place** and are never removed, duplicated, or relocated into `docs/`.

Instead, `site/deploy.config.json` mounts them read-only at Vite build time under `docs.mounts`:

- **`kind: "okf"`** — validates and mounts existing OKF knowledge bases (e.g. `knowledge/`).
- **`kind: "markdown-tree"`** — projects runtime reference trees (`references/`) into searchable, SHA-256-hashed concepts.
- **`kind: "plugin-components"`** — auto-discovers shipped `skills/*/SKILL.md`, `commands/*.md`, and `agents/*.md` (configured automatically by `forge_configure_deploy`).

## Loose-Documentation Hygiene Gate

When `deploy.config.json` enables `docs.strictLooseDocs: true`, `forge_check_docs` and `validate-deploy-config.mjs` reject stray `<NAME>.md` documentation files outside `docs/` (such as `DESIGN.md`, `PROTOCOL.md`, or `NOTES.md`) while automatically exempting standard root files and `vendor.json` runtime assets.

## Scaffolding & Checking

```bash
# Initialize a canonical OKF 0.2 docs/ bundle (non-destructive unless --overwrite is passed)
node scripts/plugin-forge.mjs init-docs --repo .

# Validate OKF 0.2 conformance + vendor.json-aware loose-doc hygiene
node scripts/plugin-forge.mjs check-docs --repo .
```

When `site/node_modules/@helms-ai/docs` is installed, `lib/docs.mjs` delegates directly to `@helms-ai/docs/check` (`checkDocsSite`); before `npm ci`, it runs a deterministic zero-dependency stdlib fallback checking `docs/index.md` and root loose-doc hygiene.

## Related Documentation

- Start from [Plugin Forge Overview](../getting-started/overview.md) or [Quickstart](../getting-started/quickstart.md).
- Enforce docs updates automatically on every commit via [Rulebook Hub & Pre-Commit Docs Sync](rulebook-and-precommit.md).
- See how `deploy-site.yml` verifies generated docs artifacts in [Autonomous Cloudflare Deploy](autonomous-deploy.md).
- Inspect `forge_init_docs` and `forge_check_docs` parameters in [CLI & MCP Reference](../reference/cli-and-mcp.md) and module layout in [Skills & Architecture Reference](../reference/skills-and-architecture.md).
