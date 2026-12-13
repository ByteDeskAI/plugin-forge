// @ts-check
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { TOOLS } from '../lib/mcp.mjs';

const root = resolve(import.meta.dirname, '..');
const skills = join(root, 'skills');
const workflows = [
  'forge-adopt', 'forge-audit', 'forge-develop', 'forge-doctor', 'forge-new', 'forge-release',
  'forge-repair', 'forge-rules', 'forge-site', 'forge-upgrade', 'forge-verify',
];

test('all lifecycle skills ship in the vendor payload and each harness loads the same directory', () => {
  const directories = readdirSync(skills, { withFileTypes: true }).filter(entry => entry.isDirectory());
  assert.deepEqual(directories.map(entry => entry.name).sort(), workflows);
  /** @type {unknown} */
  const vendor = JSON.parse(readFileSync(join(root, 'vendor.json'), 'utf8'));
  assert.ok(vendor && typeof vendor === 'object' && 'output' in vendor &&
    Array.isArray(vendor.output) && vendor.output.includes('skills'));
  for (const harness of ['claude', 'codex', 'antigravity']) {
    /** @type {unknown} */
    const manifest = JSON.parse(readFileSync(join(root, '.' + harness + '-plugin', 'plugin.json'), 'utf8'));
    assert.ok(manifest && typeof manifest === 'object' && 'skills' in manifest);
    const paths = Array.isArray(manifest.skills) ? manifest.skills : [manifest.skills];
    assert.ok(paths.some((file) => typeof file === 'string' && resolve(root, file) === skills), harness);
  }
});

test('skill names match their folders and their workflow steps cite registered MCP tools', () => {
  const tools = new Set(TOOLS.map(tool => tool.name));
  /** @type {Set<string>} */
  const descriptions = new Set();
  for (const name of workflows) {
    const source = readFileSync(join(skills, name, 'SKILL.md'), 'utf8').replaceAll('\r\n', '\n');
    const parts = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(source);
    assert.ok(parts, name);
    const metadata = parts[1] ?? '';
    const body = parts[2] ?? '';
    assert.equal(/^name:\s*(\S+)$/m.exec(metadata)?.[1], name, name);
    const description = /^description: (.+)$/m.exec(metadata)?.[1]?.trim();
    assert.ok(description && description.length <= 1024, name);
    assert.ok(!descriptions.has(description), name);
    descriptions.add(description);
    assert.match(body, /^# \S/m, name);
    const references = body.match(/\bforge_[a-z0-9_]+\b/g) ?? [];
    assert.ok(references.length, name);
    for (const reference of references) assert.ok(tools.has(reference), `${name} references unknown tool ${reference}`);
  }
});
