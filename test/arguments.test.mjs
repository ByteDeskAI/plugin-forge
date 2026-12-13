import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { validateToolArguments } from '../lib/lifecycle/arguments.mts';
import { handleJsonRpcMessage, TOOLS } from '../lib/mcp.mjs';

const toolSchemas = new Map(TOOLS.map(({ name, inputSchema }) => [name, inputSchema]));
const init = toolSchemas.get('forge_init_plugin');
const configure = toolSchemas.get('forge_configure_deploy');

test('every published tool accepts its required fields and rejects unexpected arguments', () => {
  for (const [name, schema] of toolSchemas) {
    const fields = Object.fromEntries((schema.required ?? []).map(key => [key, 'example']));
    assert.doesNotThrow(() => validateToolArguments(schema, fields), name);
    assert.throws(() => validateToolArguments(schema, { ...fields, dryRun: true }), /arguments\.dryRun/, name);
  }
});

test('validate exact booleans, required values and plain objects before dispatch', () => {
  const args = Object.freeze({ target_dir: '.', name: 'sample', description: '', display_name: '', dry_run: false });
  assert.doesNotThrow(() => validateToolArguments(init, args));
  for (const invalid of [null, [], true, 1, '.', Object.create(args)]) {
    assert.throws(() => validateToolArguments(init, invalid), /arguments must be an object/);
  }
  assert.throws(() => validateToolArguments(init, { target_dir: '.' }), /arguments\.name is required/);
  assert.throws(() => validateToolArguments(init, { ...args, target_dir: ' ' }), /arguments\.target_dir/);
  assert.throws(() => validateToolArguments(configure, { repo_dir: '' }), /arguments\.repo_dir/);
  for (const dry_run of ['false', 'true', 0, 1, null, [], {}]) {
    assert.throws(() => validateToolArguments(init, { ...args, dry_run }), /arguments\.dry_run must be a boolean/);
  }
});

test('validate arrays and enums without coercion and report the exact field', () => {
  const valid = { org_dep_dirs: ['.', 'site'], commit_mode: 'pr' };
  assert.doesNotThrow(() => validateToolArguments(configure, valid));
  assert.throws(() => validateToolArguments(configure, { commit_mode: 'PR' }), /arguments\.commit_mode.*pr, direct/);
  assert.throws(() => validateToolArguments(configure, { org_dep_dirs: '.' }), /arguments\.org_dep_dirs must be an array/);
  for (const invalid of [null, {}, ['site'], false, 1, ' ']) {
    assert.throws(() => validateToolArguments(configure, { org_dep_dirs: ['.', invalid] }), /arguments\.org_dep_dirs\[1\]/);
  }
  assert.throws(() => validateToolArguments(configure, { constructor: true }), /arguments\.constructor/);
  assert.throws(() => validateToolArguments({ type: 'object', properties: { x: { type: 'unexpected' } } }, { x: 1 }), /schema/);
});

test('MCP rejects an invalid write request before the target directory changes', (t) => {
  const target = mkdtempSync(join(tmpdir(), 'forge-arguments-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  const result = handleJsonRpcMessage({
    jsonrpc: '2.0', method: 'tools/call', id: 4,
    params: { name: 'forge_init_docs', arguments: { repo_dir: target, overwrite: 'false' } },
  });
  assert.equal(result.result.isError, true);
  assert.match(result.result.content[0].text, /arguments\.overwrite must be a boolean/);
  assert.deepEqual(readdirSync(target), []);
  const invalid = handleJsonRpcMessage({
    jsonrpc: '2.0', method: 'tools/call', id: 5,
    params: { name: 'forge_inspect', arguments: null },
  });
  assert.equal(invalid.result.isError, true);
  assert.match(invalid.result.content[0].text, /arguments must be an object/);
});
