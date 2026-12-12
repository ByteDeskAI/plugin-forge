#!/usr/bin/env node
// @ts-check
// The bundled template needs a plugin's docs and workflows for its integration tests.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

/**
 * @typedef {readonly string[]} VerificationArgs
 * @param {VerificationArgs} args
 * @returns {void}
 */
function verifyTemplate(args) {
  if (args.length !== 1 || args[0] !== 'templates/site' || process.cwd() !== path.resolve(root)) {
    throw new Error('From the Plugin Forge root, run node scripts/verify-site-template.mjs templates/site');
  }
  const modules = path.join(root, args[0], 'node_modules');
  for (const name of ['typescript', 'vitest', 'vite', '@ryanhelms/docs']) {
    if (!fs.existsSync(path.join(modules, name, 'package.json'))) {
      throw new Error(`Missing ${name}. Install dependencies in templates/site before verification.`);
    }
  }

  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-site-check-'));
  try {
    /** @type {NodeJS.ProcessEnv} */
    const env = { ...process.env, npm_config_offline: 'true' };
    delete env.NODE_AUTH_TOKEN;
    delete env.GITHUB_TOKEN;
    execFileSync(process.execPath, [
      'scripts/plugin-forge.mjs', 'init', fixture, '--name', 'template-check', '--no-rulebook',
    ], { env, stdio: ['ignore', 'ignore', 'inherit'] });

    const site = path.join(fixture, 'site');
    fs.symlinkSync(modules, path.join(site, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    for (const command of [
      ['run', 'validate:deploy', '--', '--skip-rulebook'],
      ['run', 'typecheck'],
      ['test'],
      ['run', 'build'],
    ]) {
      execFileSync('npm', command, { cwd: site, env, stdio: 'inherit' });
    }
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

try {
  verifyTemplate(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
