// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { adoptionPaths, planAdoption, readAdoption, readAdoptionFiles } from '../lib/lifecycle/adoption.mts';
import { inspectionPaths } from '../lib/lifecycle/inspect.mts';
import { fileTransaction } from '../lib/lifecycle/transaction.mts';

/** @param {import('node:test').TestContext} t @param {boolean} [adopt] @returns {string} */
function fixture(t, adopt = true) {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-adoption-'));
  t.after(() => fs.rmSync(repoDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repoDir, '.codex-plugin'));
  fs.writeFileSync(path.join(repoDir, '.codex-plugin/plugin.json'), '{"name":"demo","version":"1.2.3"}');
  fs.writeFileSync(path.join(repoDir, 'package.json'), '{"version":"1.2.3"}');
  fs.writeFileSync(path.join(repoDir, 'README.md'), 'Unmanaged authored content');
  if (adopt) fileTransaction.apply(repoDir, planAdoption(repoDir));
  return repoDir;
}

test('adoption snapshots are portable across checkouts and preserve the original baseline on later runs', (t) => {
  const repo = fixture(t, false);
  assert.equal(readAdoption(repo), null);
  const changes = planAdoption(repo);
  assert.deepEqual(changes, planAdoption(fixture(t, false)));
  assert.deepEqual(changes.map(change => change.file), adoptionPaths);
  assert.ok(changes.every(change => change.before === null && change.after?.endsWith('\n')));
  assert.ok(!JSON.stringify(changes).includes(repo));
  assert.equal(fs.existsSync(path.join(repo, '.forge')), false);
  fileTransaction.apply(repo, changes);
  const state = readAdoption(repo);
  assert.ok(state);
  assert.equal(state.manifest.plugin, 'demo');
  assert.equal(state.manifest.version, '1.2.3');
  assert.equal(state.manifest.templateRevision, null);
  assert.match(state.manifest.forgeVersion, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(state.manifest.capabilities.harnesses, ['codex']);
  assert.equal(state.manifest.capabilities.site, false);
  assert.deepEqual(state.baseline.files.map(file => file.path), ['.codex-plugin/plugin.json', 'package.json']);
  assert.equal(state.policy.unknown, 'preserve');
  assert.deepEqual(state.migrations.applied, []);
  assert.deepEqual(readAdoptionFiles(repo).map(file => file.before), changes.map(file => file.after));
  fs.appendFileSync(path.join(repo, 'package.json'), '\n');
  assert.deepEqual(planAdoption(repo), []);
  assert.deepEqual(readAdoption(repo), state);
  assert.equal(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), 'Unmanaged authored content');
});

test('registry and schema agree on exact managed paths and all four versioned documents', (t) => {
  const state = readAdoption(fixture(t));
  assert.ok(state);
  for (const [name, document] of Object.entries(state)) {
    const path = new URL(`../schemas/forge/${name}.schema.json`, import.meta.url);
    const schema = JSON.parse(fs.readFileSync(path, 'utf8'));
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.schemaVersion.const, document.schemaVersion);
    assert.deepEqual(schema.required.sort(), Object.keys(document).sort());
    if (name === 'baseline') assert.deepEqual(schema.$defs.path.enum, inspectionPaths);
  }
});

test('policy accepts exact-path overrides and exclusions but rejects ambiguous or unsafe policies', (t) => {
  const repo = fixture(t);
  const policyPath = path.join(repo, '.forge/policy.json');
  const policy = { schemaVersion: 1, unknown: 'preserve', excluded: ['package.json'], owners: { 'docs/index.md': 'plugin' } };
  fs.writeFileSync(policyPath, JSON.stringify(policy));
  assert.deepEqual(readAdoption(repo)?.policy, policy);
  for (const values of [
    { owners: { 'package.json': 'plugin' } }, { owners: { 'docs/index.md': 'other' } },
    { excluded: ['package.json', 'package.json'] }, { excluded: ['.env'] },
    { owners: { '../file': 'forge' } }, { unknown: 'overwrite' }, { other: true },
  ]) {
    fs.writeFileSync(policyPath, JSON.stringify({ ...policy, ...values }));
    assert.throws(() => readAdoption(repo), /policy.json/);
  }
});

test('reject malformed, incomplete or newer state without rewriting its contents', (t) => {
  const repo = fixture(t);
  const state = readAdoption(repo);
  assert.ok(state);
  const example = state.baseline.files[0];
  assert.ok(example);
  /** @type {ReadonlyArray<readonly [string, object]>} */
  const invalid = [
    ['manifest', { ...state.manifest, schemaVersion: 2 }],
    ['manifest', { ...state.manifest, templateRevision: '../bad-path' }],
    ['manifest', { ...state.manifest, capabilities: { ...state.manifest.capabilities, site: 'true' } }],
    ['manifest', { ...state.manifest, capabilities: { ...state.manifest.capabilities, harnesses: ['claude'] } }],
    ['baseline', { schemaVersion: 1, files: [{ ...example, path: '../demo' }] }],
    ['baseline', { schemaVersion: 1, files: [{ ...example, sha256: 'invalid' }] }],
    ['baseline', { schemaVersion: 1, files: [example, { ...example, owner: 'forge' }] }],
    ['migrations', { schemaVersion: 1, applied: ['001', '001'] }],
    ['migrations', { schemaVersion: 1, applied: ['../exec'] }],
  ];
  for (const [name, value] of invalid) {
    const target = path.join(repo, '.forge', name + '.json');
    const before = fs.readFileSync(target);
    const malformed = JSON.stringify(value);
    fs.writeFileSync(target, malformed);
    assert.throws(() => planAdoption(repo));
    assert.equal(fs.readFileSync(target, 'utf8'), malformed);
    fs.writeFileSync(target, before);
  }
  fs.unlinkSync(path.join(repo, '.forge/baseline.json'));
  assert.throws(() => planAdoption(repo), /Incomplete/);
});

test('refuse unidentified repositories, mismatched identities and linked metadata', (t) => {
  const repo = fixture(t);
  const other = fixture(t, false);
  fs.writeFileSync(path.join(repo, '.codex-plugin/plugin.json'), '{"name":"other"}');
  assert.throws(() => planAdoption(repo), /identity conflict/);
  fs.unlinkSync(path.join(other, '.codex-plugin/plugin.json'));
  assert.throws(() => planAdoption(other), /identifiable plugin/);
  fs.symlinkSync(path.join(repo, '.forge'), path.join(other, '.forge'), 'dir');
  assert.throws(() => readAdoption(other), /physical/);
  const manifest = path.join(repo, '.forge/manifest.json');
  fs.unlinkSync(manifest);
  fs.symlinkSync(path.join(other, 'package.json'), manifest);
  assert.throws(() => readAdoption(repo), /Unsafe/);
});
