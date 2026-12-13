---
name: forge-audit
description: Assess plugin readiness before a PR or release. Check lifecycle drift, manifest and lockfile parity, OKF documentation, Rulebook projections, site deployment and the staged marketplace package.
---

# Audit a plugin

## Inspect without changing the target

1. Run `forge_inspect` and `forge_status` against the selected `repo_dir`. Separate file presence from actual activation. For an adopted plugin, run `forge_diff` to identify additions, changes and removals by owner. An unmanaged plugin has no comparison baseline.
2. Run `forge_check`. The default `fail_on` value is `error`. Use `warn` for a stricter gate or `never` for an advisory report. Review the counts and findings even if the advisory command succeeds.
3. Review the release identity across supported harness manifests, `capabilities.json`, package manifests, site metadata and npm lockfile roots where present. Preserve extra harnesses and custom package layouts. Confirm `vendor.json` includes the intended runtime files, excludes development output and matches the README installation instructions.

## Run repository checks

On a trusted checkout, run the repository’s validation and test commands. These checks may execute local scripts.

- Run `forge_check_docs` for OKF 0.2 and loose-document hygiene. Record whether the installed checker or a fallback ran. Keep runtime assets in place and review read-only mounts.
- For subscribed repositories, use `forge_sync_rules` with `check` set to true. Check `git config --get core.hooksPath` separately from the tracked hook files. Preserve existing hook chains.
- With a site, run `forge_site_check` and `forge_validate_deploy`, then run the site tests and build. If checking deployment access, use `forge_setup_github` and report only missing or conflicting names.
- Run `forge_audit` with `run_validate` set to true. Confirm that strict Claude validation succeeded against the staged vendor output. Report a missing validator or absent vendor manifest explicitly. Build required runtime artifacts first if the repository generates them.

## Report the result

List each blocker with its finding code when available, affected path, evidence and suggested remedy. Distinguish advisory findings from failed checks. Use `forge-repair` for targeted fixes or `forge-upgrade` for coordinated migrations. After fixes repeat the affected checks. Leave publication verification to `forge-verify`.
