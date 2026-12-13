// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { verifyRelease } from '../lib/lifecycle/verify-release.mts';

const version = '1.0.1';
const revision = 'a'.repeat(40);
const marketHead = 'b'.repeat(40);
const repo = 'repos/Helms-AI/sample';
const source = `${repo}/contents/.claude-plugin/plugin.json?ref=${revision}`;
const actions = `${repo}/actions/runs?event=push&branch=main&head_sha=${revision}&per_page=100`;
const market = 'repos/Helms-AI/marketplace';
const catalog = `${market}/contents/.claude-plugin/marketplace.json?ref=${marketHead}`;
const pkg = `${market}/contents/plugins/sample/.claude-plugin/plugin.json?ref=${marketHead}`;
const marker = `${market}/contents/plugins/sample/.vendored-from?ref=${marketHead}`;
const site = 'https://sample.helms.ai/version.json';
const docs = 'https://sample.helms.ai/docs.json';
const manifest = { name: 'sample', repository: 'https://github.com/Helms-AI/sample', version };
const deploy = {
  configured: true, pluginName: 'sample', repository: manifest.repository, cloudflare: { customDomain: 'sample.helms.ai' },
};
const runs = ['ci', 'vendor', 'deploy-site'].map(name => ({
  path: `.github/workflows/${name}.yml`, event: 'push', head_branch: 'main', head_sha: revision,
  conclusion: 'success', status: 'completed',
}));

/**
 * @typedef {object} Fixture
 * @property {import('../lib/lifecycle/verify-release.mts').VerifyRequest} input
 * @property {import('../lib/lifecycle/verify-release.mts').EvidencePorts} ports
 * @property {Map<string, string>} responses
 * @property {string[]} calls
 */

/** @param {import('node:test').TestContext} t @returns {Fixture} */
function fixture(t) {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-evidence-'));
  t.after(() => fs.rmSync(repoDir, { recursive: true, force: true }));
  for (const dir of ['.claude-plugin', '.github/workflows', 'site', 'docs']) {
    fs.mkdirSync(path.join(repoDir, dir), { recursive: true });
  }
  fs.writeFileSync(path.join(repoDir, '.claude-plugin/plugin.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(repoDir, 'site/deploy.config.json'), JSON.stringify(deploy));
  fs.writeFileSync(path.join(repoDir, 'docs/index.md'), '---\nokf_version: "0.2"\n---\n');
  for (const run of runs) fs.writeFileSync(path.join(repoDir, run.path), 'name: example');
  const responses = new Map([
    [repo, JSON.stringify({ private: false, full_name: 'Helms-AI/sample' })],
    [source, JSON.stringify(manifest)],
    [site, JSON.stringify({ name: 'sample', version, commit: revision.slice(0, 7) })],
    [docs, JSON.stringify({ pluginName: 'sample', version: 'v' + version, conceptCount: 1 })],
    [`${market}/commits/main`, JSON.stringify({ sha: marketHead })],
    [marker, `v${version} ${revision.slice(0, 7)}\n`],
    [pkg, JSON.stringify(manifest)],
    [catalog, JSON.stringify({ plugins: [{ name: 'sample', source: './plugins/sample' }] })],
    [actions, JSON.stringify({ workflow_runs: runs })],
  ]);
  /** @type {string[]} */
  const calls = [];
  /** @param {string} endpoint @returns {string} */
  function read(endpoint) {
    calls.push(endpoint);
    const response = responses.get(endpoint);
    if (!response) throw new Error('private transport details');
    return response;
  }
  return { input: { repoDir, version, revision }, ports: { github: read, https: read }, responses, calls };
}

test('verification binds all public release artifacts to the requested source and one marketplace revision', t => {
  const { input, ports, calls } = fixture(t);
  const report = verifyRelease(input, ports);
  assert.ok(report.ok);
  assert.deepEqual(report.results.map(item => item.target), ['site', 'docs', 'marketplace', 'workflows']);
  assert.ok(report.results.every(item => item.status === 'verified' && item.evidence));
  assert.deepEqual(calls, [repo, source, site, docs, `${market}/commits/main`, catalog, pkg, marker, actions]);
  assert.ok(!JSON.stringify(report).includes(input.repoDir));
});

test('missing, mismatched and pending targets stay independent and can be retried separately', t => {
  const { input, ports, responses, calls } = fixture(t);
  responses.delete(docs);
  responses.set(marker, 'v1.0.1 ccccccc');
  responses.set(actions, JSON.stringify({ workflow_runs: runs.map(run => ({ ...run, status: 'in_progress' })) }));
  const report = verifyRelease(input, ports);
  assert.ok(!report.ok);
  assert.deepEqual(report.results.map(item => item.status), ['verified', 'unknown', 'failed', 'pending']);
  assert.doesNotMatch(JSON.stringify(report), /private transport details/);
  calls.length = 0;
  responses.set(docs, JSON.stringify({ pluginName: 'sample', version: 'v' + version, conceptCount: 3 }));
  assert.ok(verifyRelease({ ...input, targets: ['docs'] }, ports).ok);
  assert.deepEqual(calls, [repo, source, site, docs]);
});

test('catalog entry alone, invalid provenance, old site commits and unrelated push runs cannot verify a release', t => {
  const { input, ports, responses } = fixture(t);
  responses.set(site, JSON.stringify({ name: 'sample', version, commit: 'aaaaaa' }));
  responses.set(marker, `v${version} ${revision} extra`);
  responses.set(actions, JSON.stringify({ workflow_runs: runs.map(run => ({ ...run, head_sha: marketHead })) }));
  assert.deepEqual(verifyRelease(input, ports).results.map(item => item.status), ['failed', 'failed', 'unknown', 'pending']);
  responses.set(marker, `v${version} ${revision}`);
  responses.set(pkg, JSON.stringify({ ...manifest, version: '1.0.0' }));
  responses.set(actions, JSON.stringify({ workflow_runs: runs.map(run => ({ ...run, conclusion: 'failure' })) }));
  assert.deepEqual(verifyRelease({ ...input, targets: ['marketplace', 'workflows'] }, ports).results.map(item => item.status),
    ['failed', 'failed']);
  responses.set(catalog, JSON.stringify({ plugins: [{ name: 'sample', source: './plugins/other' }] }));
  assert.equal(verifyRelease({ ...input, targets: ['marketplace'] }, ports).results[0]?.status, 'failed');
  responses.set(catalog, JSON.stringify({ plugins: [] }));
  assert.equal(verifyRelease({ ...input, targets: ['marketplace'] }, ports).results[0]?.status, 'pending');
});

test('untrusted origin, missing source version, private repository and user-controlled host cannot direct requests', t => {
  const { input, ports, calls, responses } = fixture(t);
  const siteOnly = { ...input, targets: ['site'] };
  fs.writeFileSync(path.join(input.repoDir, 'site/deploy.config.json'), JSON.stringify({
    ...deploy, cloudflare: { customDomain: 'sample.helms.ai.example.org' },
  }));
  assert.equal(verifyRelease(siteOnly, ports).results[0]?.status, 'unknown');
  assert.deepEqual(calls, [repo, source]);
  calls.length = 0;
  responses.set(source, JSON.stringify({ ...manifest, version: '0.1.0' }));
  assert.ok(!verifyRelease(input, ports).ok);
  assert.deepEqual(calls, [repo, source]);
  calls.length = 0;
  responses.set(repo, JSON.stringify({ private: true, full_name: 'Helms-AI/sample' }));
  assert.ok(!verifyRelease(input, ports).ok);
  assert.deepEqual(calls, [repo]);
  calls.length = 0;
  fs.writeFileSync(path.join(input.repoDir, '.claude-plugin/plugin.json'), JSON.stringify({
    ...manifest, repository: 'https://example.org/sample',
  }));
  assert.ok(!verifyRelease(input, ports).ok);
  assert.deepEqual(calls, []);
});

test('invalid requests make no network calls and unsupported targets remain unknown', t => {
  const { input, ports, calls } = fixture(t);
  assert.throws(() => verifyRelease({ ...input, targets: [] }, ports), TypeError);
  assert.throws(() => verifyRelease({ ...input, targets: ["site", "site"] }, ports), TypeError);
  assert.throws(() => verifyRelease({ ...input, revision: 'HEAD' }, ports), TypeError);
  assert.throws(() => verifyRelease({ ...input, version: '1.0' }, ports), TypeError);
  assert.equal(verifyRelease({ ...input, targets: ['registry'] }, ports).results[0]?.status, 'unknown');
  assert.deepEqual(calls, []);
});
