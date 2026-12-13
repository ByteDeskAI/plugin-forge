---
description: "Multi-harness plugin structure, manifest parity, and strict validation rules"
mode: glob
paths:
  - ".claude-plugin/**"
  - ".codex-plugin/**"
  - ".antigravity-plugin/**"
  - "skills/**"
  - "vendor.json"
  - "scripts/**"
---

# Multi-Harness Plugin Authoring

- Keep `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, and `.antigravity-plugin/plugin.json` versions and descriptions in sync; verify parity in CI.
- Include `name`, `version`, `description`, `author`, `repository`, `homepage`, `license`, and `keywords` in `.claude-plugin/plugin.json`.
- Prefix MCP server names with the plugin name to avoid global collisions across harnesses.
- Keep `vendor.json` explicit: list only runtime paths in `output`, never include `bin/` (rejected by claude.ai), tests, or `site/`.
- In CI, run `claude plugin validate --strict` against the staged runtime output. Document `/plugin install <name> --marketplace Helms-AI/marketplace` in the README. Keep the catalog alias in CLI installs such as `claude plugin install <name>@ryanhelms`.
- For plugins managed by Plugin Forge, use `forge-new` for scaffolding, `forge-site` for site setup, `forge-rules` for Rulebook and dependency sync, `forge-audit` for preflight checks and `forge-release` for releases. Preserve repository-specific workflows for other plugins.
