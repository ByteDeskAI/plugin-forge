---
name: forge-doctor
description: Diagnose failing Forge checks, adoption metadata, lifecycle provider resolution, Git hooks, site configuration or release evidence before choosing a repair.
---

# Diagnose a Forge failure

Start with the exact failed operation, target checkout and revision. Record the finding code or failing stage. Use `forge_inspect`, `forge_status` and `forge_check` with `fail_on` set to `error`. For the CLI, point `FORGE_CLI` to the installed Forge `scripts/plugin-forge.mjs` and `REPO` to the target root.

```sh
node "$FORGE_CLI" check --repo "$REPO" --fail-on error
```

Inspect the findings even when a check exits successfully. Advisory mode (`never`) keeps errors visible but does not fail the gate. Choose the smallest relevant diagnostic below.

| Symptom | Next check |
| --- | --- |
| Unknown or drifted baseline | Compare `forge_status` and `forge_diff`. Missing adoption metadata differs from a partial or invalid snapshot. Restore invalid metadata from a known good revision before considering another adoption. |
| `STALE_PLAN` or `CONFLICT` | Check the target path, intent, selected files, ownership policy and pending edits. Preview again after changes. Review conflicts before using a new digest. |
| Local check passes but commit fails | Inspect `git -C "$REPO" diff --cached` and `git -C "$REPO" config --get core.hooksPath`. Check staged docs, rule projections and versions. An unstaged fix leaves the staged snapshot unchanged. |
| Website or package drift | Run `forge_site_check` and compare the reported path with the local design, lockfile, mounts and workflow. Preserve authored components. Use `forge-site` for configuration changes. |
| Deployment access fails | On a trusted site use `forge_validate_deploy` with `check_secrets` true and `forge_setup_github`. Check names, scope and repository identity. Never display values or change grants during diagnosis. |
| Release appears incomplete | Use `forge-verify` with the merged source SHA and expected version. Keep separate results for each target. |

## Missing SPI operation

```sh
node "$FORGE_CLI" spi status
node "$FORGE_CLI" spi explain --repo "$REPO"
```

Check registration under the same SPI home as the consumer. Status exposes the 0.1 descriptor at the top level and 0.2 under `v2`. Confirm the launcher exists, the descriptor is enabled and the requested feature is advertised on the correct channel. Inspect the consumer's selected provider and binding separately. Forge's explain command shows its own Rulebook and secret-provider resolution.

Use a permanent installation for persistent registration. Use an isolated `HARNESS_SPI_HOME` in tests. The 0.1 vendor operation supports output checks with `checkOnly` true. Publication runs through the marketplace workflow.

Report the earliest confirmed cause, supporting evidence, the narrowest remediation and the result of rerunning the original check. Preserve the original severity threshold. Use `forge-repair` only within authorized repair scope.
