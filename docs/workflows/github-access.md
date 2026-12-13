---
type: Playbook
title: GitHub deployment access
description: Verify deployment access for a plugin website and keep Cloudflare, package reads and GitHub Apps separate.
status: stable
tags: [secrets, security, github-actions, dependabot]
generated:
  by: plugin-forge/0.7.0
  at: "2026-12-13T01:35:00Z"
stale_after: "2027-06-13T01:35:00Z"
---

# GitHub deployment access

Forge checks secret names and the site configuration. It cannot read secret values or grant repository access. A successful check confirms that GitHub lists the expected names. A successful production release verifies the credentials themselves.

## Connect a new site

1. Confirm the repository owner, numeric repository ID, visibility, default branch and expected Worker. Review the deployment workflow before granting access. Topics can suggest the site type but grant no permissions.
2. For an approved public Helms-AI site, add the repository to the selected list for both Actions secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Keep sample templates and non-deploying repositories outside the selection.
3. For private repositories on GitHub Free or personal repositories, use repository Actions secrets with those same names. Enter values only through a secure prompt. A repository secret overrides an organization secret of the same name. Resolve duplicate names before trying to release.
4. Use the built-in GitHub token with package read permission in Actions. Dependabot uses GitHub Packages access directly. Grant read access to the consuming repository under **Manage Actions access** for any restricted packages. Keep separate credentials for third-party registries if required.
5. Manage the marketplace and site sync GitHub Apps separately. A site deployment needs neither app key. New public marketplace workflows use `HELMS_MARKETPLACE_APP_PRIVATE_KEY` for publishing.

## Check access

```bash
# Preview local checks without contacting GitHub
node scripts/plugin-forge.mjs setup-github --repo . --dry-run

# Check access without changing secret values or grants
node scripts/plugin-forge.mjs setup-github --repo .

# Verify deployment configuration and available secret names
node scripts/plugin-forge.mjs validate-deploy --repo . --check-secrets
```

After the reviewed release reaches `main`, check the [Cloudflare deployment](autonomous-deploy.md), live version and HTTPS assets. To rotate a shared credential, update its value once in the organization and verify a new deployment. Rotate repository credentials separately.

## References

- [GitHub Actions secret scopes](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)
- [GitHub Packages access for Dependabot](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/manage-your-dependency-security/configure-access-to-private-registries)
- [Forge commands and MCP tools](../reference/cli-and-mcp.md)
