#!/usr/bin/env node
// plugin-forge CLI and stdio MCP server entrypoint (zero external dependencies).
import { lifecycleTools, runLifecycleCommand } from '../lib/lifecycle/commands.mts';
import { addSite, initPlugin } from '../lib/scaffold.mjs';
import { bumpVersion } from '../lib/version.mjs';
import { auditPlugin, deployPlan } from '../lib/audit.mjs';
import { syncDeps, syncRules } from '../lib/sync.mjs';
import { configureRepoDeploy, setupRepoGithub, validateRepoDeploy } from '../lib/deploy.mjs';
import { checkDocs, initDocs } from '../lib/docs.mjs';
import { serveMcp } from '../lib/mcp.mjs';
import {
  getPluginLifecycleProviderStatus,
  registerPluginLifecycleProvider,
  RulebookEnginePort,
  SecretProviderPort,
  unregisterPluginLifecycleProvider,
} from '../lib/spi-port.mjs';

function parseArgs(argv) {
  const positionals = [];
  const flags = Object.create(null);
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (!tok.startsWith('--')) {
      positionals.push(tok);
      continue;
    }
    const eq = tok.indexOf('=');
    if (eq !== -1) {
      flags[tok.slice(2, eq)] = tok.slice(eq + 1);
    } else {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else {
        flags[key] = next;
        i += 1;
      }
    }
  }
  return { positionals, flags };
}

function out(result) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result?.ok === false) process.exitCode = 1;
}

function usage() {
  process.stdout.write(
    [
      'plugin-forge — multi-harness plugin scaffolding, self-contained Cloudflare website, rulebook, and release toolkit',
      '',
      'Usage:',
      '  plugin-forge mcp',
      '  plugin-forge check [--repo <dir>] [--fail-on error|warn|never]',
      '  plugin-forge release-plan [--repo <dir>] [--base <revision>]',
      '  plugin-forge prepare-release --version <version> [--repo <dir>] [--note <text>] [--dry-run | --apply --plan-digest <sha256>]',
      '  plugin-forge verify-release --version <version> --revision <sha> [--repo <dir>] [--targets <list>]',
      '  plugin-forge release-status [--repo <dir>] [--version <version>] [--revision <sha>] [--targets <list>]',
      '  plugin-forge site-check [--repo <dir>]',
      '  plugin-forge plan [--repo <dir>]',
      '  plugin-forge upgrade [--repo <dir>] [--dry-run | --apply --plan-digest <sha256>]',
      '  plugin-forge repair [--repo <dir>] [--finding <code>] [--dry-run | --apply --plan-digest <sha256>]',
      '  plugin-forge rollback [--repo <dir>] [--dry-run | --apply --plan-digest <sha256>]',
      '  plugin-forge inspect [--repo <dir>]',
      '  plugin-forge status [--repo <dir>]',
      '  plugin-forge diff [--repo <dir>]',
      '  plugin-forge adopt [--repo <dir>] [--dry-run | --apply --plan-digest <sha256>]',
      '  plugin-forge init <dir> --name <slug> [--display-name <title>] [--description <text>] [--custom-domain <host>] [--no-site] [--no-rulebook] [--dry-run]',
      '  plugin-forge add-site [--repo <dir>] [--custom-domain <host>] [--worker-name <name>] [--overwrite] [--no-rulebook] [--dry-run]',
      '  plugin-forge configure-deploy [--repo <dir>] [--name <slug>] [--domain <host>] [--worker <name>] [--dirs ".,site"] [--commit-mode pr|direct] [--dry-run]',
      '  plugin-forge validate-deploy [--repo <dir>] [--check-secrets] [--allow-template]',
      '  plugin-forge setup-github [--repo <dir>] [--dry-run]',
      '  plugin-forge bump <patch|minor|major|X.Y.Z> [--repo <dir>] [--note <text>] [--dry-run]',
      '  plugin-forge audit [--repo <dir>] [--validate] [--check-secrets]',
      '  plugin-forge sync-rules [--repo <dir>] [--check] [--fetch] [--migrate]',
      '  plugin-forge sync-deps [--repo <dir>] [--dirs ".,site"] [--dry-run]',
      '  plugin-forge init-docs [--repo <dir>] [--name <slug>] [--domain <host>] [--overwrite] [--dry-run]',
      '  plugin-forge check-docs [--repo <dir>] [--docs-root <path>]',
      '  plugin-forge deploy-plan [--repo <dir>] [--check-secrets]',
      '  plugin-forge spi <register|unregister|status|explain> [--repo <dir>]',
      '',
    ].join('\n'),
  );
}

const [cmd, ...rest] = process.argv.slice(2);
const { positionals, flags } = parseArgs(rest);

if (!cmd || cmd === 'help' || cmd === '--help') {
  usage();
} else if (cmd === 'mcp') {
  serveMcp();
} else if (lifecycleTools.some(tool => tool.name === 'forge_' + cmd.replaceAll('-', '_'))) {
  const options = Object.fromEntries(Object.entries(flags).map(([key, value]) =>
    [key === 'repo' ? 'repo_dir' : key.replaceAll('-', '_'), value]));
  if (positionals.length) out({ ok: false, error: 'Unexpected positional arguments. Use --repo <dir>.' });
  else out(runLifecycleCommand('forge_' + cmd.replaceAll('-', '_'), options));
} else if (cmd === 'init') {
  const dir = positionals[0] || flags.dir;
  if (!dir) {
    console.error('Usage: plugin-forge init <dir> --name <slug>');
    process.exit(1);
  }
  out(
    initPlugin({
      targetDir: dir,
      name: flags.name,
      displayName: flags['display-name'],
      description: flags.description,
      author: flags.author,
      customDomain: flags['custom-domain'] || '',
      withSite: !flags['no-site'],
      withRulebook: !flags['no-rulebook'],
      dryRun: Boolean(flags['dry-run']),
    }),
  );
} else if (cmd === 'add-site') {
  out(
    addSite({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      customDomain: flags['custom-domain'] || '',
      workerName: flags['worker-name'] || '',
      overwrite: Boolean(flags.overwrite),
      withRulebook: !flags['no-rulebook'],
      orgDepDirs: flags.dirs ? String(flags.dirs).split(',').map((s) => s.trim()).filter(Boolean) : undefined,
      commitMode: flags['commit-mode'],
      dryRun: Boolean(flags['dry-run']),
    }),
  );
} else if (cmd === 'configure-deploy') {
  out(
    configureRepoDeploy({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      pluginName: flags.name,
      displayName: flags['display-name'],
      repository: flags.repository,
      workerName: flags.worker || flags['worker-name'],
      customDomain: flags.domain ?? flags['custom-domain'],
      orgDepDirs: flags.dirs ? String(flags.dirs).split(',').map((s) => s.trim()).filter(Boolean) : undefined,
      commitMode: flags['commit-mode'],
      dryRun: Boolean(flags['dry-run']),
    }),
  );
} else if (cmd === 'validate-deploy') {
  out(
    validateRepoDeploy({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      allowTemplate: Boolean(flags['allow-template']),
      checkSecrets: Boolean(flags['check-secrets']),
      skipRulebook: Boolean(flags['skip-rulebook']),
    }),
  );
} else if (cmd === 'setup-github') {
  if (Object.keys(flags).some((key) => !['repo', 'dry-run'].includes(key))) {
    out({ ok: false, error: 'setup-github is read-only. Use --repo and optional --dry-run.' });
  } else {
    out(setupRepoGithub({ repoDir: flags.repo || positionals[0] || process.cwd(), dryRun: Boolean(flags['dry-run']) }));
  }
} else if (cmd === 'bump') {
  const bump = positionals[0] || flags.bump;
  if (!bump) {
    console.error('Usage: plugin-forge bump <patch|minor|major|X.Y.Z>');
    process.exit(1);
  }
  out(
    bumpVersion({
      repoDir: flags.repo || process.cwd(),
      bump,
      releaseNote: flags.note || '',
      dryRun: Boolean(flags['dry-run']),
    }),
  );
} else if (cmd === 'audit') {
  out(
    auditPlugin({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      runValidate: Boolean(flags.validate),
      checkSecrets: Boolean(flags['check-secrets']),
    }),
  );
} else if (cmd === 'sync-rules') {
  out(
    syncRules({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      check: Boolean(flags.check),
      fetch: Boolean(flags.fetch),
      migrate: Boolean(flags.migrate),
    }),
  );
} else if (cmd === 'sync-deps') {
  const dirs = flags.dirs ? String(flags.dirs).split(',').map((s) => s.trim()).filter(Boolean) : ['.', 'site'];
  out(
    syncDeps({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      dirs,
      dryRun: Boolean(flags['dry-run']),
    }),
  );
} else if (cmd === 'init-docs') {
  out(
    initDocs({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      name: flags.name,
      displayName: flags['display-name'],
      description: flags.description,
      customDomain: flags.domain ?? flags['custom-domain'],
      docsRoot: flags['docs-root'] || 'docs',
      overwrite: Boolean(flags.overwrite),
      dryRun: Boolean(flags['dry-run']),
    }),
  );
} else if (cmd === 'check-docs') {
  out(
    checkDocs({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      docsRoot: flags['docs-root'],
    }),
  );
} else if (cmd === 'deploy-plan') {
  out(
    deployPlan({
      repoDir: flags.repo || positionals[0] || process.cwd(),
      checkSecrets: Boolean(flags['check-secrets']),
    }),
  );
} else if (cmd === 'spi') {
  const sub = positionals[0] || 'status';
  if (sub === 'register') {
    out(registerPluginLifecycleProvider({ env: process.env }));
  } else if (sub === 'unregister') {
    out(unregisterPluginLifecycleProvider({ env: process.env }));
  } else if (sub === 'status') {
    out(getPluginLifecycleProviderStatus({ env: process.env }));
  } else if (sub === 'explain') {
    const repoDir = flags.repo || positionals[1] || process.cwd();
    out({
      ok: true,
      provider: getPluginLifecycleProviderStatus({ env: process.env }),
      rulebookEngine: new RulebookEnginePort({ env: process.env, workspaceRoot: repoDir }).explainResolution(),
      secretProvider: new SecretProviderPort({ env: process.env, workspaceRoot: repoDir }).explainResolution(),
    });
  } else {
    console.error(`Unknown spi subcommand: ${sub} (expected register|unregister|status|explain)`);
    process.exit(1);
  }
} else {
  console.error(`Unknown command: ${cmd}`);
  usage();
  process.exit(1);
}
