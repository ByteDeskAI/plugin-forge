// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { planAdoption } from '../lib/lifecycle/adoption.mts';
import { checkPlugin } from '../lib/lifecycle/check.mts';
import { fileTransaction } from '../lib/lifecycle/transaction.mts';

/** @param {import('node:test').TestContext} t @returns {string} */
function fixture(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-check-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, '.claude-plugin'));
  fs.writeFileSync(path.join(repo, '.claude-plugin/plugin.json'), '{"name":"demo","version":"1.0.0"}');
  fs.writeFileSync(path.join(repo, 'package.json'), '{"version":"1.0.0"}');
  return repo;
}

test('unmanaged repositories retain actionable warnings with a configurable gate', t => {
  const repoDir = fixture(t);
  const report = checkPlugin({ repoDir });
  assert.ok(report.ok);
  assert.equal(report.adoption, 'unmanaged');
  assert.equal(report.state, 'unknown');
  assert.equal(report.failOn, 'error');
  assert.deepEqual(report.counts, { error: 0, warn: 1, info: 0 });
  assert.equal(report.findings[0]?.code, 'adoption.missing');
  assert.ok(report.findings[0]?.remediation);
  assert.ok(!checkPlugin({ repoDir, failOn: 'warn' }).ok);
  assert.ok(!fs.existsSync(path.join(repoDir, '.forge')));
  assert.deepEqual(report, checkPlugin({ repoDir }));
});

test('check keeps inspection errors visible when a migration could repair them or gating is disabled', t => {
  const repoDir = fixture(t);
  fileTransaction.apply(repoDir, planAdoption(repoDir));
  assert.deepEqual(checkPlugin({ repoDir }).counts, { error: 0, warn: 0, info: 0 });
  const target = path.join(repoDir, 'package.json');
  const original = '{"version":"2.0.0","description":"do not publish this value"}';
  fs.writeFileSync(target, original);
  const report = checkPlugin({ repoDir });
  assert.ok(!report.ok);
  assert.equal(report.state, 'drifted');
  assert.equal(report.findings[0]?.code, 'version.mismatch');
  assert.equal(report.findings[0]?.severity, 'error');
  assert.ok(report.findings.some(item => item.code === '008-version-parity'));
  assert.ok(report.findings.some(item => item.code === 'upgrade.available' && item.file === 'package.json'));
  assert.ok(report.findings.every(item => item.remediation));
  assert.ok(report.summary.includes('**Failed**'));
  assert.ok(!JSON.stringify(report).includes(repoDir));
  assert.doesNotMatch(JSON.stringify(report), /do not publish this value|planDigest|sha256/);
  const advisory = checkPlugin({ repoDir, failOn: 'never' });
  assert.ok(advisory.ok);
  assert.equal(advisory.counts.error, 1);
  assert.deepEqual(advisory.findings, report.findings);
  assert.ok(advisory.summary.includes('**Advisory**'));
  assert.equal(fs.readFileSync(target, 'utf8'), original);
});

test('check respects reviewed exclusions and surfaces local migration conflicts without writing', t => {
  const repoDir = fixture(t);
  const target = path.join(repoDir, 'plugin.site.json');
  fs.writeFileSync(target, '{"marketplace":"ryanhelms/marketplace"}');
  fs.writeFileSync(path.join(repoDir, 'deploy.config.json'), '{"configured":true}');
  fileTransaction.apply(repoDir, planAdoption(repoDir));
  fs.appendFileSync(target, '\n');
  const report = checkPlugin({ repoDir });
  assert.ok(!report.ok);
  assert.ok(report.findings.some(item => item.code === 'upgrade.conflict'));
  const policy = { schemaVersion: 1, unknown: 'preserve', owners: {}, excluded: ['plugin.site.json'] };
  fs.writeFileSync(path.join(repoDir, '.forge/policy.json'), JSON.stringify(policy));
  assert.deepEqual(checkPlugin({ repoDir }).findings, []);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"marketplace":"ryanhelms/marketplace"}\n');
});

test('check never runs target scripts or emits untrusted Markdown, table rows, environment data or local paths', t => {
  const repoDir = fixture(t);
  const manifest = path.join(repoDir, '.claude-plugin/plugin.json');
  const marker = path.join(repoDir, 'unexpected');
  const hookDir = path.join(repoDir, '.githooks');
  fs.mkdirSync(hookDir);
  fs.writeFileSync(path.join(hookDir, 'pre-commit'), `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o755 });
  const scripts = path.join(repoDir, 'scripts');
  fs.mkdirSync(scripts);
  fs.writeFileSync(path.join(scripts, 'validate-deploy-config.mjs'),
    `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(marker)}, "ran");`);
  fs.writeFileSync(manifest, '{"name":"__demo__","version":"1.0.0"}');
  fileTransaction.apply(repoDir, planAdoption(repoDir));
  const env = { ...process.env };
  const summary = checkPlugin({ repoDir }).summary;
  assert.ok(summary.includes('&#95;&#95;demo&#95;&#95;'));
  assert.ok(!summary.includes(repoDir));
  assert.ok(!fs.existsSync(marker));
  assert.deepEqual({ ...process.env }, env);
  const attack = '| Inject |\n::error:: @owner [text](https://example.org) <script>';
  fs.writeFileSync(manifest, JSON.stringify({ name: attack }));
  fs.writeFileSync(path.join(repoDir, '.forge/policy.json'), attack);
  const report = checkPlugin({ repoDir });
  assert.ok(!report.ok);
  assert.equal(report.adoption, 'invalid');
  assert.ok(report.findings.some(item => item.code === 'adoption.invalid'));
  assert.doesNotMatch(JSON.stringify(report), /Inject|@owner|::error::|example.org|<script>/);
});
