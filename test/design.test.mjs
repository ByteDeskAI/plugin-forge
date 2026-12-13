// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import baseline from '../lib/lifecycle/design-baseline.json' with { type: 'json' };
import { checkDesign, designRevision } from '../lib/lifecycle/design.mts';

const bundled = path.resolve(import.meta.dirname, '../templates/site');

/** @param {import('node:test').TestContext} t @returns {string} */
function fixture(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-design-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  for (const file of ['package.json', 'src/main.tsx', ...baseline.files.map(item => item.path)]) {
    const target = path.join(repo, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(bundled, file), target);
  }
  return repo;
}

test('the bundled scaffold matches the pinned template, ordered imports and exact dependency ranges offline', () => {
  const result = checkDesign(bundled);
  assert.equal(designRevision, '45325e8be3fbcd51c8c1b34ba034183ff0b0934c');
  assert.equal(result.revision, designRevision);
  assert.deepEqual(result.findings, []);
  assert.ok(result.ok && result.importsMatch);
  assert.deepEqual(result.dependencyDrift, []);
  assert.deepEqual(Object.keys(baseline.dependencies).sort(), ['@helms-ai/docs', '@helms-ai/tokens', '@helms-ai/ui']);
  assert.equal(baseline.imports.length, 8);
  assert.deepEqual(result.files, [
    'src/styles/site.css', 'src/styles/guide-site.css', 'src/templates/GuideSite.tsx',
    'src/templates/Shell.tsx', 'src/organisms/GuideSearch.tsx', 'src/DesignSystem.spec.ts',
  ].map(file => ({ path: file, status: 'current' })));
});

test('site-owned branding, pages, comments and extra styles after the shared sheets stay local', t => {
  const repo = fixture(t);
  const entry = path.join(repo, 'src/main.tsx');
  fs.writeFileSync(path.join(repo, 'src/App.tsx'), 'throw new Error("must never run")');
  fs.writeFileSync(path.join(repo, 'plugin.site.json'), '{"headline":"Site-owned identity"}');
  fs.appendFileSync(entry, "\nimport './brand.css';\n/*\nimport '@helms-ai/ui/css/fonts/OFL-ignore';\n*/\n");
  assert.deepEqual(checkDesign(repo), checkDesign(bundled));
});

test('detects mismatched range, missing font license, local edits and missing assets without disclosing content', t => {
  const repo = fixture(t);
  const pkg = path.join(repo, 'package.json');
  fs.writeFileSync(pkg, JSON.stringify({ dependencies: { ...baseline.dependencies, '@helms-ai/ui': 'private specifier' } }));
  const entry = path.join(repo, 'src/main.tsx');
  fs.writeFileSync(entry, fs.readFileSync(entry, 'utf8').replace(/^import geistMono .*$/m, ''));
  const edited = path.join(repo, 'src/styles/site.css');
  fs.writeFileSync(edited, 'site-owned private data');
  fs.unlinkSync(path.join(repo, 'src/templates/Shell.tsx'));
  const result = checkDesign(repo);
  assert.equal(result.ok, false);
  assert.equal(result.importsMatch, false);
  assert.deepEqual(result.dependencyDrift, ['@helms-ai/ui']);
  assert.equal(result.files.find(item => item.path === 'src/templates/Shell.tsx')?.status, 'missing');
  assert.equal(result.files.find(item => item.path === 'src/styles/site.css')?.status, 'different');
  assert.deepEqual(result.findings.map(item => item.code), ['design.range', 'design.imports', 'design.modified', 'design.missing']);
  assert.ok(result.findings.every(item => item.remediation && item.file && item.severity === 'warn'));
  assert.ok(!JSON.stringify(result).includes(repo));
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.deepEqual(checkDesign(repo), result);
  assert.equal(fs.readFileSync(edited, 'utf8'), 'site-owned private data');
});

test('rejects linked directories and linked files, even when their contents would match', t => {
  const repo = fixture(t);
  const outside = fixture(t);
  const alias = path.join(repo, 'alias');
  fs.symlinkSync(outside, alias, 'dir');
  assert.equal(checkDesign(alias).findings[0]?.severity, 'error');
  const styles = path.join(repo, 'src/styles');
  fs.rmSync(styles, { recursive: true });
  fs.symlinkSync(path.join(outside, 'src/styles'), styles, 'dir');
  const entry = path.join(repo, 'src/main.tsx');
  fs.unlinkSync(entry);
  fs.symlinkSync(path.join(outside, 'src/main.tsx'), entry);
  const pkg = path.join(repo, 'package.json');
  fs.unlinkSync(pkg);
  fs.linkSync(path.join(outside, 'package.json'), pkg);
  const result = checkDesign(repo);
  assert.equal(result.ok, false);
  assert.equal(result.files.filter(item => item.status === 'unreadable').length, 2);
  assert.equal(result.findings.filter(item => item.code === 'design.file.unsafe' && item.severity === 'error').length, 4);
});

test('invalid manifests and reordered CSS are reported without exposing source bytes', t => {
  const repo = fixture(t);
  fs.writeFileSync(path.join(repo, 'package.json'), '{"private":"never echo",');
  const main = path.join(repo, 'src/main.tsx');
  fs.writeFileSync(main, "import './early.css';\n" + fs.readFileSync(main, 'utf8'));
  const result = checkDesign(repo);
  assert.equal(result.ok, false);
  assert.equal(result.importsMatch, false);
  assert.deepEqual(result.findings.map(item => item.code), ['design.dependencies', 'design.imports']);
  assert.doesNotMatch(JSON.stringify(result), /never echo/);
});
