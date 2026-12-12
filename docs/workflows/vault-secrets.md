---
type: Playbook
title: Encrypted Vault Secrets
description: Provision Cloudflare and GitHub Packages secrets and identify the separate GitHub App key used by the Helms AI marketplace.
status: stable
tags: [vault, secrets, security, github-actions, dependabot]
generated:
  by: plugin-forge/0.4.0
  at: "2026-12-12T21:33:00Z"
stale_after: "2027-06-12T21:33:00Z"
---

# Encrypted Vault Secrets

Instead of re-entering API tokens on every new plugin repository, Plugin Forge reads from the private encrypted **`Helms-AI/plugin-deploy-vault`** (`vault/deploy-secrets.enc.json`, format `plugin-forge-vault-v1`, encrypted with `aes-256-gcm` + `scrypt` key derivation and AAD `ryanhelms/plugin-deploy-vault:v1` via `site/scripts/vault-crypto.mjs`). No plaintext secret files ever live on disk, so provisioning survives local machine loss cleanly.

## Provisioning Modes

`setup-github` (`forge_setup_github` / `site/scripts/setup-github-deploy.mjs`) supports four `--mode` settings (`auto` selects between `dispatch` and `local`):

1. **`dispatch` (default under `auto` when `FORGE_VAULT_KEY` is not set locally):** Triggers `provision-repo.yml` in `Helms-AI/plugin-deploy-vault` for the target repository via `gh workflow run`, waits for completion (unless `--no-wait` is set), and re-validates secrets — zero local master keys required.
2. **`local`:** Fetches `vault/deploy-secrets.enc.json` via `gh api` (or a local `--vault-file`), decrypts strictly in memory using `FORGE_VAULT_KEY`, and pushes encrypted secrets via `gh secret set`.
3. **`env`:** Reads explicit environment variables (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `PACKAGES_READ_TOKEN`, optional `APP_PRIVATE_KEY`) when bootstrapping outside the vault.

## Secrets Distributed

- Site deployments use `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `PACKAGES_READ_TOKEN` as Actions secrets.
- [Public marketplace publishing](autonomous-deploy.md) uses a separately managed Actions secret named `HELMS_MARKETPLACE_APP_PRIVATE_KEY`. Forge leaves that key out of site provisioning, including when `--include-vendor` is set.
- Legacy workflows referencing `secrets.APP_PRIVATE_KEY` still request the legacy key by default. Use `--no-vendor` to skip it.
- **GitHub Dependabot secrets:** `PACKAGES_READ_TOKEN` (referenced in `.github/dependabot.yml` to resolve `@helms-ai/*` updates from `https://npm.pkg.github.com`).

## Common Commands

```bash
# Preview provisioning plan without mutating GitHub secrets
node scripts/plugin-forge.mjs setup-github --repo . --dry-run

# Provision missing Actions & Dependabot secrets automatically
node scripts/plugin-forge.mjs setup-github --repo .

# Force-rotate existing secrets from the vault
node scripts/plugin-forge.mjs setup-github --repo . --force

# Verify Actions secrets, Dependabot secrets, and @helms-ai/* package visibility
node scripts/plugin-forge.mjs validate-deploy --repo . --check-secrets
```

## Related Documentation

- Return to [Plugin Forge Overview](../getting-started/overview.md) or [Quickstart](../getting-started/quickstart.md).
- See how provisioned secrets power CI in [Autonomous Cloudflare Deploy](autonomous-deploy.md).
- Inspect `forge_setup_github` and `forge_validate_deploy` arguments in [CLI & MCP Reference](../reference/cli-and-mcp.md).
