// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { inspectPlugin } from '../lib/lifecycle/inspect.mts';

/** @param {import('node:test').TestContext} t @returns {string} */
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-inspect-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** @param {string} root @param {string} file @param {string} content @returns {void} */
function put(root, file, content) {
  const name = path.join(root, file);
  fs.mkdirSync(path.dirname(name), { recursive: true });
  fs.writeFileSync(name, content);
}

test('inspect inventories the selected paths and preserves original bytes without invoking hooks', (t) => {
  const repoDir = fixture(t);
  const manifest = '{"name":"atlas","version":"1.4.5"}\r\n';
  put(repoDir, '.codex-plugin/plugin.json', manifest);
  put(repoDir, '.cursor-plugin/plugin.json', manifest);
  put(repoDir, 'docs/index.md', '---\r\nokf_version: "0.2"\r\n---\r\n');
  put(repoDir, '.rules/config.json', '{"version":3}');
  put(repoDir, '.githooks/pre-commit', '#!/bin/sh\nexit 1');
  put(repoDir, '.github/workflows/ci.yaml', 'name: checks');
  put(repoDir, 'site/scripts/validate-deploy-config.mjs', 'throw Error("must never run");');
  put(repoDir, 'site/plugin.site.json', manifest);
  put(repoDir, 'site/deploy.config.json', '{"configured":true}');
  put(repoDir, 'capabilities.json', '{"version":"1.4.5"}');
  const result = inspectPlugin({ repoDir });
  assert.equal(result.ok, true);
  assert.equal(result.plugin, 'atlas');
  assert.equal(result.version, '1.4.5');
  assert.deepEqual(result.findings, []);
  assert.deepEqual(result.capabilities, {
    harnesses: ['codex', 'cursor'], site: true, docs: true, ci: true, deploy: false,
    vendor: false, rulebook: true, hooks: true, spi: true,
  });
  assert.deepEqual(result.files.find((f) => f.path === '.codex-plugin/plugin.json'), {
    path: '.codex-plugin/plugin.json', owner: 'shared', sha256: createHash('sha256').update(manifest).digest('hex'),
  });
  assert.equal(result.files.find((f) => f.path.endsWith('/config.json'))?.owner, 'rulebook');
  assert.equal(result.files.find((f) => f.path === 'docs/index.md')?.owner, 'plugin');
  assert.equal(result.files.find((f) => f.path.endsWith('validate-deploy-config.mjs'))?.owner, 'template');
  for (const file of ['.env', '.mcp.json', '.npmrc', 'mcp_config.json', 'skills/foo/SKILL.md', 'site/wrangler.jsonc']) {
    put(repoDir, file, 'unrelated');
  }
  assert.deepEqual(inspectPlugin({ repoDir }), result);
  assert.equal(fs.existsSync(path.join(repoDir, '.forge')), false);
  assert.equal(fs.readFileSync(path.join(repoDir, '.codex-plugin/plugin.json'), 'utf8'), manifest);
});

test('inspect reports identity and root lock drift while ignoring dependency versions', (t) => {
  const repoDir = fixture(t);
  put(repoDir, '.claude-plugin/plugin.json', '{"name":"one","version":"1.0.0"}');
  put(repoDir, '.antigravity-plugin/plugin.json', '{"name":"two","version":"2.0.0"}');
  put(repoDir, 'package-lock.json', '{"version":"1.0.0","packages":{"":{"version":"2.0.0"},"node_modules/x":{"version":"3.0.0"}}}');
  put(repoDir, 'site/plugin.site.json', '{"version":"broken"}');
  put(repoDir, 'vendor.json', '{"output":[]}');
  put(repoDir, 'docs/index.md', '# custom docs');
  const result = inspectPlugin({ repoDir });
  assert.equal(result.ok, false);
  assert.deepEqual(result.findings.filter((f) => f.id === 'version.mismatch').map((f) => f.path),
    ['.antigravity-plugin/plugin.json', 'package-lock.json']);
  for (const id of ['plugin.mismatch', 'vendor.invalid', 'version.invalid', 'docs.format', 'site.incomplete']) {
    assert.ok(result.findings.some((f) => f.id === id && f.message && f.path && f.remediation));
  }
});

test('inspect preserves standalone and unknown layouts and excludes malformed input from diagnostics', (t) => {
  const repoDir = fixture(t);
  put(repoDir, 'deploy.config.json', '{"configured":false}');
  put(repoDir, 'plugin.site.json', '{}');
  const result = inspectPlugin({ repoDir });
  assert.equal(result.ok, true);
  assert.equal(result.capabilities.site, true);
  assert.equal(result.plugin, null);
  assert.deepEqual(result.findings.map((f) => f.id), ['plugin.unknown', 'site.unconfigured']);
  put(repoDir, 'package.json', '{"bad":"private marker",');
  const broken = inspectPlugin({ repoDir });
  assert.equal(broken.ok, false);
  assert.ok(broken.findings.some((f) => f.id === 'json.invalid'));
  assert.ok(!JSON.stringify(broken).includes('private marker'));
  assert.ok(!JSON.stringify(broken).includes(repoDir));
  assert.equal(inspectPlugin({ repoDir: path.join(repoDir, 'missing') }).findings[0]?.id, 'repository.invalid');
});

test('inspect skips linked parents, symlinked leaves and hardlinks before hashing', (t) => {
  const repoDir = fixture(t);
  const outside = fixture(t);
  put(outside, 'plugin.json', '{"name":"outside","version":"0.0.1"}');
  const file = path.join(outside, 'plugin.json');
  fs.symlinkSync(outside, path.join(repoDir, '.claude-plugin'), 'dir');
  fs.symlinkSync(file, path.join(repoDir, 'capabilities.json'));
  fs.linkSync(file, path.join(repoDir, 'package.json'));
  const result = inspectPlugin({ repoDir });
  assert.equal(result.ok, false);
  assert.equal(result.plugin, null);
  assert.deepEqual(result.files, []);
  assert.equal(result.findings.filter((f) => f.id === 'file.unsafe').length, 3);
  assert.equal(inspectPlugin({ repoDir: path.join(repoDir, '.claude-plugin') }).ok, false);
});
