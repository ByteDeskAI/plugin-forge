---
name: forge-develop
description: Guide everyday changes to an existing plugin, from inspecting repository ownership through local checks, documentation updates and pull request readiness.
---

# Develop an existing plugin

Use the plugin root for `repo_dir` on each MCP call. For the CLI examples, set `FORGE_CLI` to the absolute path of the installed Forge `scripts/plugin-forge.mjs` launcher and `REPO` to the target plugin directory.

## Establish the starting state

Run `forge_inspect` to identify harnesses, versions and site layout. Use `forge_status` and, for adopted repositories, `forge_diff` to distinguish existing changes from your work. An unknown baseline needs investigation. A normal edit can proceed without adopting the repository.

```sh
git -C "$REPO" status --short --branch
node "$FORGE_CLI" inspect --repo "$REPO"
node "$FORGE_CLI" status --repo "$REPO"
node "$FORGE_CLI" check --repo "$REPO" --fail-on error
```

Record existing errors before editing. The offline check reads selected files. Use repository tests for runtime behavior. Follow local branch and worktree rules, preserve existing edits and keep the scope to the requested change.

## Implement and test

- For public behavior, update the implementation, named contracts, adapters and regression tests together. Compare CLI and MCP results for equivalent requests. For SPI integrations, check each advertised contract and supported feature.
- Keep runtime content such as skills and commands in its original location. Update the matching OKF concept, dated `docs/log.md` entry and site metadata when the public surface changes. For policy changes, edit the canonical Rulebook source and regenerate projections.
- Review `.forge/policy.json` when present. Preserve site-owned content, custom workflows and excluded paths. Use `forge_site_check` for template and package drift. Avoid refreshing a baseline merely to clear findings.
- Run the project's relevant tests, type checks and build. Build any generated files listed by `vendor.json` before `forge_audit` with `run_validate` set to true. Run `forge_check_docs` for documentation and mount changes.

## Before opening a pull request

Repeat `forge_check` with the repository's threshold. Report unresolved findings by code and file. Compare the staged diff with the intended changes. The shipped pre-commit hook checks staged content, and the optional pre-push hook checks outgoing commits. Keep existing hooks active.

Include the behavior change, checks performed, remaining risks and release impact in the PR. Use `forge-release` for a requested release and `forge-doctor` to investigate a failing gate.
