// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { renderCiWorkflow } from '../lib/lifecycle/ci.mts';
import { migrateWorkflow } from '../lib/lifecycle/workflow-migrations.mts';
import { renderDependabotConfig, renderLocalDeployWorkflow } from '../templates/site/scripts/configure-deploy.mjs';

/** @param {import('node:test').TestContext} t @returns {string} */
function plugin(t) {
  const root = mkdtempSync(join(tmpdir(), 'forge-templates-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'site'));
  writeFileSync(join(root, 'package.json'), '{}');
  writeFileSync(join(root, 'site/package.json'), '{}');
  return root;
}

test('004 updates generated headless and historical site CI, retaining a local preamble', t => {
  const root = plugin(t);
  const path = '.github/workflows/ci.yml';
  const headless = renderCiWorkflow({ withSite: false });
  const current = renderCiWorkflow({ withSite: true });
  // Exact ceeeec6 site-job suffix.
  const legacy = headless + `
  site-check:
    uses: ryanhelms/marketplace/.github/workflows/deploy-site.yml@main
    with:
      site-path: site
      plugin-path: .
      dry-run: true
      check-rulebook: true
    secrets:
      packages-token: \${{ secrets.PACKAGES_READ_TOKEN }}
`;
  assert.equal(createHash('sha256').update(legacy).digest('hex'), '5f44fdeddb1c9b5ec776778e17f5e3faaf7c99594aae9e3e688bfc51e110b45a');
  for (const base of [legacy, headless]) {
    const input = '# Team notes\n' + base;
    const preview = migrateWorkflow(path, input, root, 'shared');
    assert.deepEqual(preview.applied, ['004-deploy-workflow']);
    assert.equal(preview.after, '# Team notes\n' + current);
    assert.deepEqual(migrateWorkflow(path, preview.after, root, 'shared').applied, []);
    for (const owner of /** @type {const} */ (['plugin', 'template', 'rulebook'])) {
      assert.equal(migrateWorkflow(path, input, root, owner).after, input);
    }
  }
});

test('004 never guesses the base of a customized deployment workflow', t => {
  const root = plugin(t);
  const path = '.github/workflows/deploy-site.yml';
  const current = renderLocalDeployWorkflow({ sitePath: 'site' });
  assert.deepEqual(migrateWorkflow(path, current, root, 'shared').findings, []);
  const custom = current.replace('ubuntu-latest', 'my-runner');
  assert.notEqual(custom, current);
  const preview = migrateWorkflow(path, custom, root, 'shared');
  assert.equal(preview.after, custom);
  assert.equal(preview.findings[0]?.code, '004-deploy-workflow');
  assert.ok(migrateWorkflow(path, custom, root, 'forge').conflicts.length);
  const repair = migrateWorkflow(path, '', root, 'forge');
  assert.equal(repair.after, current);
  assert.match(repair.after, /needs: build/);
  assert.doesNotMatch(repair.after, /PACKAGES_READ_TOKEN/);
});

test('005 removes the 20de895 registry while retaining the local schedule, preamble and line endings', t => {
  const root = plugin(t);
  const path = '.github/dependabot.yml';
  const current = renderDependabotConfig({ sitePath: 'site', hasRootPackageJson: true });
  const base = current.replace('updates:', `registries:
  github-packages:
    type: npm-registry
    url: https://npm.pkg.github.com
    replaces-base: false
    token: \${{secrets.PACKAGES_READ_TOKEN}}
updates:`).replace('directory: /site\n', 'directory: /site\n    registries:\n      - github-packages\n');
  assert.equal(createHash('sha256').update(base).digest('hex'), '7e13e78bfdea0b3b124e9c40388985b81eb41027618715d3d31c388746698321');
  /** @param {string} source @returns {string} */
  const customize = source => ('# Local schedule\n' + source.replace('interval: weekly', 'interval: monthly')).replaceAll('\n', '\r\n');
  const preview = migrateWorkflow(path, customize(base), root, 'shared');
  assert.deepEqual(preview.applied, ['005-dependabot']);
  assert.equal(preview.after, customize(current));
  assert.deepEqual(migrateWorkflow(path, preview.after, root, 'shared').applied, []);
  const conflict = base.replace('npm.pkg.github.com', 'packages.example.org');
  assert.equal(migrateWorkflow(path, conflict, root, 'shared').after, conflict);
});

test('006 only restores empty, explicitly Forge-owned hooks and preserves authored shell', t => {
  const root = plugin(t);
  const file = '.githooks/pre-commit';
  const hook = readFileSync(new URL('../templates/site/.githooks/pre-commit', import.meta.url), 'utf8');
  const repaired = migrateWorkflow(file, '', root, 'forge');
  assert.deepEqual(repaired.applied, ['006-pre-commit']);
  assert.equal(repaired.after, hook);
  assert.deepEqual(migrateWorkflow(file, hook, root, 'forge').applied, []);
  assert.equal(migrateWorkflow(file, '', root, 'shared').after, '');
  const custom = hook + 'npm run check\n';
  assert.equal(migrateWorkflow(file, custom, root, 'shared').after, custom);
  assert.equal(migrateWorkflow(file, custom, root, 'forge').conflicts.length, 1);
  assert.deepEqual(migrateWorkflow('.github/workflows/other.yml', '', root, 'forge').applied, []);
});
