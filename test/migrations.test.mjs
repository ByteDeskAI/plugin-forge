// @ts-check
import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateDocument } from '../lib/lifecycle/migrations.mts';

test('upgrade the exact marketplace owner and stock installers, preserving aliases, prose and custom commands', () => {
  const custom = { id: 'claude', command: '/plugin install demo --marketplace ryanhelms/marketplace --extra' };
  const original = {
    marketplace: 'ryanhelms/marketplace', marketplaceAlias: 'ryanhelms', repository: 'https://github.com/ryanhelms/demo',
    summary: 'Previously ryanhelms/marketplace', releases: [{ version: '0.1.0', summary: 'old ryanhelms/marketplace' }],
    harnesses: [
      { id: 'claude', command: '/plugin install demo --marketplace ryanhelms/marketplace' },
      { id: 'codex', command: 'codex plugin marketplace add https://github.com/ryanhelms/marketplace', note: 'Enable demo@ryanhelms' },
      custom,
    ],
  };
  for (const file of ['site/plugin.site.json', 'plugin.site.json']) {
    const result = migrateDocument(file, JSON.stringify(original));
    assert.deepEqual(result.applied, ['003-marketplace-owner']);
    assert.deepEqual(JSON.parse(result.after), {
      ...original, marketplace: 'Helms-AI/marketplace', harnesses: [
        { id: 'claude', command: '/plugin install demo --marketplace Helms-AI/marketplace' },
        { id: 'codex', command: 'codex plugin marketplace add https://github.com/Helms-AI/marketplace', note: 'Enable demo@ryanhelms' },
        custom,
      ],
    });
    assert.ok(result.findings.some(f => f.code === '009-site-template' && f.remediation?.includes('sync:design')));
    const next = migrateDocument(file, result.after);
    assert.equal(next.after, result.after);
    assert.deepEqual(next.applied, []);
    const alternate = JSON.stringify({ ...original, marketplace: 'example/marketplace' });
    assert.equal(migrateDocument(file, alternate).after, alternate);
  }
});

test('site configuration migration limits edits to matched fields and delegates Rulebook', () => {
  const initial = {
    marketplace: 'https://github.com/ryanhelms/marketplace', marketplaceAlias: 'custom',
    docs: { format: 'okf-0.2', root: 'manual', checkInCi: false },
    orgDeps: { scope: '@ryanhelms', registry: 'https://npm.pkg.github.com', dirs: ['web'] },
    rulebook: { hub: 'plugin-site-rulebook-hub', packs: ['selected'] },
    cloudflare: { workerName: 'custom' },
  };
  for (const file of ['deploy.config.json', 'site/deploy.config.json']) {
    const migration = migrateDocument(file, JSON.stringify(initial));
    assert.deepEqual(migration.applied, ['003-marketplace-owner', '007-site-config']);
    assert.deepEqual(JSON.parse(migration.after), {
      ...initial, marketplace: 'https://github.com/Helms-AI/marketplace',
      docs: { ...initial.docs, mounts: [] }, orgDeps: { ...initial.orgDeps, scope: '@helms-ai' },
    });
    assert.ok(migration.findings.some(f => f.code === '001-rulebook-config'));
    assert.equal(migrateDocument(file, migration.after).after, migration.after);
  }
  const custom = '{"docs":{"format":"okf-0.2","mounts":[{"id":"a"}]},"orgDeps":{"scope":"@ryanhelms","registry":"https://example.org"}}';
  assert.equal(migrateDocument('site/deploy.config.json', custom).after, custom);
});

test('delegate legacy rules and package imports with exact byte preservation', () => {
  const cases = [
    ['.rules/config.json', '{"version":2,"hub":{"packs":["selected"]}}', '001-rulebook-config'],
    ['package.json', '{"dependencies":{"@ryanhelms/ui":"^1.0.0"}}', '002-package-scope'],
    ['site/package.json', '{"peerDependencies":{"@ryanhelms/tokens":"^1.0.0"}}', '002-package-scope'],
  ];
  for (const [file = '', content = '', id] of cases) {
    const result = migrateDocument(file, content);
    assert.equal(result.after, content);
    assert.deepEqual(result.applied, []);
    assert.ok(result.findings.some(finding => finding.file === file && finding.code === id && finding.remediation));
  }
  for (const file of ['package-lock.json', 'site/package-lock.json', 'plugins/demo/package.json', 'package.json']) {
    const content = '{"dependencies":{"@ryanhelms/custom":"^1.0.0"}}\r\n';
    assert.deepEqual(migrateDocument(file, content), { after: content, findings: [], applied: [] });
  }
});

test('SPI migration only translates explicit consumer IDs and never claims provider features', () => {
  const source = { spiVersion: '0.2', version: '0.4.1', plugin: 'demo', consumes: ['rulebook-engine@0.1', 'harness-discovery@1'] };
  const result = migrateDocument('capabilities.json', JSON.stringify(source));
  assert.deepEqual(result.applied, ['010-spi-declarations']);
  assert.deepEqual(JSON.parse(result.after), { ...source, consumes: source.consumes.map(contract => ({ contract })) });
  assert.deepEqual(migrateDocument('capabilities.json', result.after), { after: result.after, applied: [], findings: [] });
  for (const unsupported of [{ consumes: ['custom'] }, { spiVersion: '1.0' }, { consumes: ['one@1', { contract: 'two@1' }] }]) {
    const raw = JSON.stringify({ ...source, ...unsupported });
    const report = migrateDocument('capabilities.json', raw);
    assert.equal(report.after, raw);
    assert.deepEqual(report.applied, []);
    assert.ok(report.findings.some(f => f.code === '010-spi-declarations' && f.remediation?.includes('validate capabilities')));
  }
});

test('unsupported files are opaque and invalid managed JSON yields only a safe finding', () => {
  const input = '{"private":"invalid sample",';
  assert.deepEqual(migrateDocument('unrelated.json', input), { after: input, applied: [], findings: [] });
  for (const value of [input, 'null', '[]']) {
    const result = migrateDocument('site/plugin.site.json', value);
    assert.equal(result.after, value);
    assert.deepEqual(result.applied, []);
    assert.equal(result.findings[0]?.severity, 'error');
    assert.doesNotMatch(JSON.stringify(result.findings), /invalid sample/);
  }
});
