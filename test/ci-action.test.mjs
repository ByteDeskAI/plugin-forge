// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkPlugin } from '../lib/lifecycle/check.mts';

const root = fileURLToPath(new URL('../', import.meta.url));
const action = readFileSync(join(root, 'action.yml'), 'utf8');
const workflow = readFileSync(join(root, '.github/workflows/forge-check.yml'), 'utf8');
// Execute the actual final composite step under the runner's Bash settings.
const shell = action.split('      run: |\n')[1]?.replace(/^        /gm, '');
assert.ok(shell);

test('Forge CI uses a pinned, read-only checkout and Node 24 without package installation', () => {
  assert.match(workflow, /\n  pull_request:\n  workflow_dispatch:\n  schedule:\n    - cron:/);
  assert.match(workflow, /\npermissions:\n  contents: read\n\njobs:/);
  assert.match(workflow, /uses: actions\/checkout@[a-f0-9]{40} /);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /uses: \.\//);
  assert.match(action, /uses: actions\/setup-node@[a-f0-9]{40} /);
  assert.match(action, /node-version: '24'/);
  assert.match(action, /package-manager-cache: false/);
  assert.match(action, /fail-on:[\s\S]+default: error/);
  assert.match(action, /FAIL_ON: \$\{\{ inputs.fail-on \}\}/);
  assert.doesNotMatch(action + workflow, /pull_request_target|secrets\.|npm (install|ci|run)|permissions: write/);
});

/** @param {import('node:test').TestContext} t */
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'forge action '));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const workspace = join(directory, 'target repository');
  const summary = join(directory, 'job summary');
  mkdirSync(workspace);
  writeFileSync(summary, 'Prior entry\n');
  /** @param {string} threshold @param {string} [actionPath] */
  function run(threshold, actionPath = root) {
    return spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', String(shell)], {
      cwd: workspace, encoding: 'utf8',
      env: {
        PATH: process.env.PATH, HOME: directory, FAIL_ON: threshold,
        GITHUB_ACTION_PATH: actionPath, GITHUB_WORKSPACE: workspace, GITHUB_STEP_SUMMARY: summary,
      },
    });
  }
  return { workspace, summary, run };
}

test('real CLI appends summaries for passing, failing and advisory gates without executing the target plugin', t => {
  const { workspace, summary, run } = fixture(t);
  mkdirSync(join(workspace, '.claude-plugin'));
  writeFileSync(join(workspace, '.claude-plugin/plugin.json'), '{"name":"example","version":"1.0.0"}');
  mkdirSync(join(workspace, 'scripts'));
  writeFileSync(join(workspace, 'scripts/plugin-forge.mjs'), 'throw new Error("executed target code");');
  const initial = readdirSync(workspace, { recursive: true });
  let expected = 'Prior entry\n';
  for (const failOn of /** @type {const} */ (['error', 'warn', 'never'])) {
    const report = checkPlugin({ repoDir: workspace, failOn });
    const response = run(failOn);
    assert.equal(response.status, failOn === 'warn' ? 1 : 0, response.stderr);
    expected += report.summary;
    assert.equal(readFileSync(summary, 'utf8'), expected);
    assert.deepEqual(readdirSync(workspace, { recursive: true }), initial);
  }
});

test('the action preserves CLI failures and rejects malformed reports and thresholds', t => {
  const { workspace, summary, run } = fixture(t);
  const fakeAction = join(workspace, '..', 'fixture action');
  mkdirSync(join(fakeAction, 'scripts'), { recursive: true });
  const cli = join(fakeAction, 'scripts/plugin-forge.mjs');
  writeFileSync(cli, 'console.log(JSON.stringify({summary: "Failed gate"})); process.exitCode = 29;');
  assert.equal(run('error', fakeAction).status, 29);
  assert.equal(readFileSync(summary, 'utf8'), 'Prior entry\nFailed gate');
  writeFileSync(cli, 'console.log("{}");');
  assert.equal(run('never', fakeAction).status, 1);
  writeFileSync(cli, 'console.log("invalid"); process.exitCode = 33;');
  assert.equal(run('error', fakeAction).status, 33);
  assert.equal(run('unexpected', fakeAction).status, 2);
  assert.equal(readFileSync(summary, 'utf8'), 'Prior entry\nFailed gate');
});
