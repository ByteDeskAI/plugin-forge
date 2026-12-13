// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bumpVersion, readVersionState } from '../lib/version.mjs';

/** @param {import('node:test').TestContext} t @returns {string} */
function fixture(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-lock-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, 'site'));
  fs.writeFileSync(path.join(repo, 'package.json'), '{"version":"1.2.3"}');
  return repo;
}

for (const format of [2, 3]) {
  test(`npm v${format} root and site locks participate in parity and dry runs without changing dependencies`, (t) => {
    const repoDir = fixture(t);
    const dependency = { version: '7.8.9', integrity: 'preserve', optional: true };
    const lock = {
      lockfileVersion: format,
      name: 'example',
      version: '1.2.3',
      packages: {
        '': { version: '1.2.0', dependencies: { library: '^7.0.0' } },
        'node_modules/library': dependency,
      },
      dependencies: { library: dependency },
    };
    const paths = ['package-lock.json', 'site/package-lock.json'];
    for (const file of paths) fs.writeFileSync(path.join(repoDir, file), JSON.stringify(lock));
    assert.equal(readVersionState(repoDir).inSync, false);
    const preview = bumpVersion({ repoDir, bump: 'patch', dryRun: true });
    assert.ok(preview.ok);
    assert.deepEqual(preview.updated.map((entry) => entry.file), ['package.json', ...paths]);
    for (const file of paths) assert.equal(fs.readFileSync(path.join(repoDir, file), 'utf8'), JSON.stringify(lock));
    const result = bumpVersion({ repoDir, bump: 'patch' });
    assert.ok(result.ok);
    assert.deepEqual(result.updated, preview.updated);
    assert.equal(readVersionState(repoDir).inSync, true);
    assert.deepEqual(readVersionState(repoDir).uniqueVersions, ['1.2.4']);
    lock.version = '1.2.4';
    lock.packages[''].version = '1.2.4';
    for (const file of paths) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(repoDir, file), 'utf8')), lock);
  });
}

test('legacy shrinkwrap only updates the top level and cannot supply the release version', (t) => {
  const repoDir = fixture(t);
  const file = path.join(repoDir, 'npm-shrinkwrap.json');
  const lock = { lockfileVersion: 1, version: '0.5.0', dependencies: { library: { version: '0.5.0' } } };
  fs.writeFileSync(file, JSON.stringify(lock));
  assert.equal(readVersionState(repoDir).inSync, false);
  assert.ok(bumpVersion({ repoDir, bump: 'minor' }).ok);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...lock, version: '1.3.0' });
  fs.unlinkSync(path.join(repoDir, 'package.json'));
  assert.equal(bumpVersion({ repoDir, bump: 'patch' }).ok, false);
});

test('malformed lock data or invalid bump targets fail before writing manifests', (t) => {
  const repoDir = fixture(t);
  const file = path.join(repoDir, 'site/package-lock.json');
  const before = fs.readFileSync(path.join(repoDir, 'package.json'), 'utf8');
  for (const value of ['{', 'null', '[]', '{"lockfileVersion":3}', '{"version":42}', '{"packages":{"":[]}}']) {
    fs.writeFileSync(file, value);
    assert.equal(readVersionState(repoDir).inSync, false);
    const result = bumpVersion({ repoDir, bump: 'major' });
    assert.ok(!result.ok);
    assert.match(result.error, /site\/package-lock.json/);
    assert.equal(fs.readFileSync(file, 'utf8'), value);
  }
  fs.unlinkSync(file);
  for (const bump of ['vpatch', '1.01.0', 'beta', '']) assert.equal(bumpVersion({ repoDir, bump }).ok, false);
  assert.equal(fs.readFileSync(path.join(repoDir, 'package.json'), 'utf8'), before);
});
