import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  TOOLS,
  executeTool,
  getToolAccess,
  getVisibleTools,
  handleJsonRpcMessage,
  isReadOnlyMode,
} from '../lib/mcp.mjs';
import { lifecycleTools } from '../lib/lifecycle/commands.mts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_PATH = path.join(REPO_ROOT, 'operations.spec.json');
const MCP_JSON_PATH = path.join(REPO_ROOT, '.mcp.json');
const PKG_PATH = path.join(REPO_ROOT, 'package.json');
const VENDOR_PATH = path.join(REPO_ROOT, 'vendor.json');

const SPEC = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
const PKG = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));

/**
 * Spawn a stdio JSON-RPC server, send newline-delimited requests, and collect responses.
 * @param {string} command
 * @param {string[]} args
 * @param {object[]} messages
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, expectedResponses?: number }} [options]
 * @returns {Promise<object[]>}
 */
function runStdioSession(command, args, messages, options = {}) {
  const expectedResponses =
    options.expectedResponses ?? messages.filter((m) => m.id !== undefined).length;

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? REPO_ROOT,
      env: options.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const responses = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error(`stdio MCP session timed out. stdout=${stdout} stderr=${stderr}`));
      }
    }, 15_000);

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      const lines = stdout.split('\n');
      stdout = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          responses.push(JSON.parse(trimmed));
        } catch (err) {
          clearTimeout(timer);
          settled = true;
          child.kill('SIGKILL');
          reject(new Error(`Invalid JSON-RPC line: ${trimmed} (${err.message})`));
          return;
        }
      }
      if (responses.length >= expectedResponses && !settled) {
        settled = true;
        clearTimeout(timer);
        child.stdin.end();
        child.kill('SIGTERM');
        resolve(responses);
      }
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (responses.length >= expectedResponses) {
          resolve(responses);
        } else {
          reject(
            new Error(
              `stdio MCP exited early (code=${code}) with ${responses.length}/${expectedResponses} responses. stderr=${stderr}`,
            ),
          );
        }
      }
    });

    for (const msg of messages) {
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    }
    child.stdin.end();
  });
}

function isolatedEnv(extra = {}) {
  const tmpSpi = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-tck-spi-'));
  return {
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      HARNESS_SPI_HOME: tmpSpi,
      ...extra,
    },
    cleanup: () => fs.rmSync(tmpSpi, { recursive: true, force: true }),
  };
}

// ---------------------------------------------------------------------------
// Layer 4: OperationSpec v1 Schema Conformance & Golden Tool-Schema Parity
// ---------------------------------------------------------------------------

test('Layer 4: operations.spec.json conforms strictly to OperationSpec v1 schema', () => {
  const allowedRootKeys = new Set(['specVersion', 'service', 'operations']);
  assert.deepEqual(
    Object.keys(SPEC).filter((k) => !allowedRootKeys.has(k)),
    [],
    'Unexpected root keys in operations.spec.json',
  );
  assert.equal(SPEC.specVersion, '1.0.0');

  const allowedServiceKeys = new Set(['name', 'toolPrefix', 'version', 'description']);
  assert.deepEqual(
    Object.keys(SPEC.service).filter((k) => !allowedServiceKeys.has(k)),
    [],
    'Unexpected service keys',
  );
  assert.match(SPEC.service.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(SPEC.service.name, 'plugin-forge');
  assert.match(SPEC.service.toolPrefix, /^[a-z][a-z0-9_]*$/);
  assert.equal(SPEC.service.toolPrefix, 'forge');
  assert.equal(SPEC.service.version, PKG.version);

  assert.ok(Array.isArray(SPEC.operations));
  assert.equal(SPEC.operations.length, 26, 'Expected 26 operations (14 v2 + 12 v1)');

  const allowedOpKeys = new Set([
    'id',
    'cli',
    'mcp',
    'policy',
    'inputSchema',
    'outputSchema',
    'compaction',
  ]);
  const allowedCliKeys = new Set(['path', 'summary']);
  const allowedMcpKeys = new Set(['name', 'title', 'description', 'readOnlyDescription']);
  const allowedPolicyKeys = new Set(['access', 'audit', 'idempotent']);
  const validAccess = new Set(['read', 'write', 'destructive']);

  const seenIds = new Set();
  const seenMcpNames = new Set();
  const seenCliPaths = new Set();

  for (const op of SPEC.operations) {
    assert.deepEqual(
      Object.keys(op).filter((k) => !allowedOpKeys.has(k)),
      [],
      `Unexpected operation keys on ${op.id}`,
    );
    assert.match(op.id, /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_-]*)*$/);
    assert.ok(!seenIds.has(op.id), `Duplicate operation id: ${op.id}`);
    seenIds.add(op.id);

    // CLI
    assert.deepEqual(
      Object.keys(op.cli).filter((k) => !allowedCliKeys.has(k)),
      [],
      `Unexpected cli keys on ${op.id}`,
    );
    assert.ok(Array.isArray(op.cli.path) && op.cli.path.length >= 1);
    for (const seg of op.cli.path) {
      assert.match(seg, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
    const cliKey = op.cli.path.join(' ');
    assert.ok(!seenCliPaths.has(cliKey), `Duplicate cli path: ${cliKey}`);
    seenCliPaths.add(cliKey);

    // MCP
    assert.deepEqual(
      Object.keys(op.mcp).filter((k) => !allowedMcpKeys.has(k)),
      [],
      `Unexpected mcp keys on ${op.id}`,
    );
    assert.match(op.mcp.name, /^[a-z][a-z0-9_]*$/);
    assert.ok(op.mcp.name.startsWith(`${SPEC.service.toolPrefix}_`));
    assert.ok(!seenMcpNames.has(op.mcp.name), `Duplicate mcp.name: ${op.mcp.name}`);
    seenMcpNames.add(op.mcp.name);
    assert.ok(typeof op.mcp.title === 'string' && op.mcp.title.length > 0);
    assert.ok(typeof op.mcp.description === 'string' && op.mcp.description.length > 0);

    // Policy
    assert.deepEqual(
      Object.keys(op.policy).filter((k) => !allowedPolicyKeys.has(k)),
      [],
      `Unexpected policy keys on ${op.id}`,
    );
    assert.ok(validAccess.has(op.policy.access), `Invalid policy.access on ${op.id}`);

    // Schemas
    assert.equal(typeof op.inputSchema, 'object');
    assert.notEqual(op.inputSchema, null);
    assert.equal(op.inputSchema.type, 'object');
    assert.equal(typeof op.outputSchema, 'object');
    assert.notEqual(op.outputSchema, null);
    assert.equal(op.outputSchema.type, 'object');
  }

  // Verify vendored in vendor.json
  const vendor = JSON.parse(fs.readFileSync(VENDOR_PATH, 'utf8'));
  assert.ok(
    vendor.output.includes('operations.spec.json'),
    'vendor.json must include operations.spec.json',
  );
});

test('Layer 4: golden tool-schema parity across all 26 tools (14 v2 + 12 v1)', () => {
  assert.equal(lifecycleTools.length, 14, 'Expected 14 v2 lifecycle tools');
  assert.equal(TOOLS.length, 26, 'Expected 26 total tools in lib/mcp.mjs');
  assert.equal(SPEC.operations.length, TOOLS.length);

  const specByName = new Map(SPEC.operations.map((op) => [op.mcp.name, op]));
  const toolNames = TOOLS.map((t) => t.name);
  const specNames = SPEC.operations.map((op) => op.mcp.name);
  assert.deepEqual(specNames, toolNames, 'OperationSpec tool order and names must match TOOLS');

  for (const tool of TOOLS) {
    const specOp = specByName.get(tool.name);
    assert.ok(specOp, `Missing operation in operations.spec.json for ${tool.name}`);
    assert.equal(
      specOp.mcp.description,
      tool.description,
      `Description drift for ${tool.name}`,
    );
    assert.deepEqual(
      specOp.inputSchema,
      tool.inputSchema,
      `inputSchema drift for ${tool.name}`,
    );
  }

  const readOps = SPEC.operations.filter((op) => op.policy.access === 'read');
  const writeOps = SPEC.operations.filter((op) => op.policy.access !== 'read');
  assert.equal(readOps.length, 14, 'Expected 14 read operations');
  assert.equal(writeOps.length, 12, 'Expected 12 write operations');
});

// ---------------------------------------------------------------------------
// Layer 2: Read-Only Guard Unit Verification
// ---------------------------------------------------------------------------

test('Layer 2: PLUGIN_FORGE_READ_ONLY guard filters tools and blocks write calls', () => {
  assert.equal(isReadOnlyMode({}), false);
  assert.equal(isReadOnlyMode({ PLUGIN_FORGE_READ_ONLY: 'false' }), false);
  assert.equal(isReadOnlyMode({ PLUGIN_FORGE_READ_ONLY: '0' }), false);
  assert.equal(isReadOnlyMode({ PLUGIN_FORGE_READ_ONLY: '' }), false);
  assert.equal(isReadOnlyMode({ PLUGIN_FORGE_READ_ONLY: 'true' }), true);
  assert.equal(isReadOnlyMode({ PLUGIN_FORGE_READ_ONLY: 'TRUE' }), true);
  assert.equal(isReadOnlyMode({ PLUGIN_FORGE_READ_ONLY: '1' }), true);

  // Unknown tools fail closed to write
  assert.equal(getToolAccess('forge_nonexistent'), 'write');

  // Default mode exposes all 26 tools
  assert.equal(getVisibleTools({}).length, 26);

  // Read-only mode exposes only the 14 read tools
  const readOnlyEnv = { PLUGIN_FORGE_READ_ONLY: 'true' };
  const visible = getVisibleTools(readOnlyEnv);
  assert.equal(visible.length, 14);
  for (const tool of visible) {
    assert.equal(getToolAccess(tool.name), 'read', `${tool.name} should be read-only`);
  }

  // Every write tool is rejected by both executeTool and handleJsonRpcMessage
  const writeOps = SPEC.operations.filter((op) => op.policy.access !== 'read');
  for (const op of writeOps) {
    assert.throws(
      () => executeTool(op.mcp.name, {}, { env: readOnlyEnv }),
      (err) => err instanceof Error && err.code === 'READ_ONLY_MODE',
    );
    const resp = handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: op.mcp.name, arguments: {} },
      },
      { env: readOnlyEnv },
    );
    assert.equal(resp.result.isError, true);
    const body = JSON.parse(resp.result.content[0].text);
    assert.equal(body.ok, false);
    assert.equal(body.code, 'READ_ONLY_MODE');
  }

  // Read tools still execute cleanly in read-only mode
  const inspectResp = handleJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'forge_inspect', arguments: { repo_dir: REPO_ROOT } },
    },
    { env: readOnlyEnv },
  );
  assert.equal(inspectResp.result.isError, false);
  const inspectBody = JSON.parse(inspectResp.result.content[0].text);
  assert.equal(inspectBody.ok, true);
  assert.equal(inspectBody.plugin, 'plugin-forge');
});

// ---------------------------------------------------------------------------
// Layer 3: Live Black-Box stdio JSON-RPC TCK + CLI <-> MCP Parity
// ---------------------------------------------------------------------------

test('Layer 3: live stdio JSON-RPC TCK verifies initialize, tools/list, read-only gating, and CLI <-> MCP parity', async (t) => {
  const iso = isolatedEnv();
  t.after(iso.cleanup);

  // 1. Default mode: initialize + ping + tools/list (all 26 tools)
  const defaultResponses = await runStdioSession(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'plugin-forge.mjs'), 'mcp'],
    [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'ping' },
      { jsonrpc: '2.0', id: 3, method: 'tools/list' },
    ],
    { env: iso.env },
  );

  assert.equal(defaultResponses.length, 3);
  const [initRes, pingRes, listRes] = defaultResponses;
  assert.equal(initRes.id, 1);
  assert.equal(initRes.result.protocolVersion, '2025-06-18');
  assert.equal(initRes.result.serverInfo.name, 'plugin-forge');
  assert.equal(initRes.result.serverInfo.version, PKG.version);
  assert.deepEqual(initRes.result.capabilities, { tools: {} });
  assert.deepEqual(pingRes, { jsonrpc: '2.0', id: 2, result: {} });
  assert.equal(listRes.result.tools.length, 26);
  assert.deepEqual(
    listRes.result.tools.map((tool) => tool.name),
    SPEC.operations.map((op) => op.mcp.name),
  );

  // 2. Read-only mode: tools/list strips writes, tools/call blocks writes and allows reads
  const roDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-ro-target-'));
  t.after(() => fs.rmSync(roDir, { recursive: true, force: true }));
  const roResponses = await runStdioSession(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'plugin-forge.mjs'), 'mcp'],
    [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'forge_init_plugin',
          arguments: { target_dir: path.join(roDir, 'should-not-exist'), name: 'blocked-demo' },
        },
      },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'forge_bump_version', arguments: { repo_dir: REPO_ROOT, bump: 'patch', dry_run: true } },
      },
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'forge_inspect', arguments: { repo_dir: REPO_ROOT } },
      },
    ],
    { env: { ...iso.env, PLUGIN_FORGE_READ_ONLY: 'true' } },
  );

  assert.equal(roResponses[1].result.tools.length, 14);
  for (const tool of roResponses[1].result.tools) {
    assert.equal(getToolAccess(tool.name), 'read');
  }
  assert.equal(roResponses[2].result.isError, true);
  assert.equal(JSON.parse(roResponses[2].result.content[0].text).code, 'READ_ONLY_MODE');
  assert.equal(fs.existsSync(path.join(roDir, 'should-not-exist')), false);

  assert.equal(roResponses[3].result.isError, true);
  assert.equal(JSON.parse(roResponses[3].result.content[0].text).code, 'READ_ONLY_MODE');

  assert.equal(roResponses[4].result.isError, false);
  const mcpInspect = JSON.parse(roResponses[4].result.content[0].text);
  assert.equal(mcpInspect.ok, true);

  // 3. CLI <-> MCP parity across inspect, status, and check-docs
  const parityCases = [
    { cliArgs: ['inspect', '--repo', REPO_ROOT], mcpName: 'forge_inspect', mcpArgs: { repo_dir: REPO_ROOT } },
    { cliArgs: ['status', '--repo', REPO_ROOT], mcpName: 'forge_status', mcpArgs: { repo_dir: REPO_ROOT } },
    { cliArgs: ['check-docs', '--repo', REPO_ROOT], mcpName: 'forge_check_docs', mcpArgs: { repo_dir: REPO_ROOT } },
  ];

  const mcpCalls = parityCases.map((c, idx) => ({
    jsonrpc: '2.0',
    id: idx + 1,
    method: 'tools/call',
    params: { name: c.mcpName, arguments: c.mcpArgs },
  }));
  const parityResponses = await runStdioSession(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'plugin-forge.mjs'), 'mcp'],
    mcpCalls,
    { env: iso.env },
  );

  for (let i = 0; i < parityCases.length; i += 1) {
    const cliStdout = execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts', 'plugin-forge.mjs'), ...parityCases[i].cliArgs],
      { cwd: REPO_ROOT, env: iso.env, encoding: 'utf8' },
    );
    const cliJson = JSON.parse(cliStdout);
    const mcpJson = JSON.parse(parityResponses[i].result.content[0].text);
    assert.deepEqual(
      mcpJson,
      cliJson,
      `CLI <-> MCP parity mismatch for ${parityCases[i].mcpName}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Layer 5: Real .mcp.json Launcher Smoke Test
// ---------------------------------------------------------------------------

test('Layer 5: real .mcp.json launcher boots stdio MCP server and honors PLUGIN_FORGE_READ_ONLY', async (t) => {
  const mcpConfig = JSON.parse(fs.readFileSync(MCP_JSON_PATH, 'utf8'));
  const server = mcpConfig.mcpServers?.['plugin-forge'];
  assert.ok(server, '.mcp.json must define mcpServers["plugin-forge"]');
  assert.equal(server.type, 'stdio');
  assert.equal(server.command, 'node');
  assert.ok(Array.isArray(server.args) && server.args.length >= 2);
  assert.ok(
    Array.isArray(server.env_vars) && server.env_vars.includes('PLUGIN_FORGE_READ_ONLY'),
    '.mcp.json env_vars must forward PLUGIN_FORGE_READ_ONLY',
  );

  const resolvedArgs = server.args.map((arg) =>
    arg === '${CLAUDE_PLUGIN_ROOT}' ? REPO_ROOT : arg,
  );

  const iso = isolatedEnv({ PLUGIN_FORGE_ROOT: REPO_ROOT });
  t.after(iso.cleanup);

  // Default mode via real .mcp.json launcher
  const responses = await runStdioSession(
    server.command,
    resolvedArgs,
    [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'forge_inspect', arguments: { repo_dir: REPO_ROOT } },
      },
    ],
    { env: iso.env },
  );

  assert.equal(responses[0].result.serverInfo.name, 'plugin-forge');
  assert.equal(responses[1].result.tools.length, 26);
  assert.equal(responses[2].result.isError, false);
  assert.equal(JSON.parse(responses[2].result.content[0].text).plugin, 'plugin-forge');

  // Read-only mode via real .mcp.json launcher
  const roResponses = await runStdioSession(
    server.command,
    resolvedArgs,
    [
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'forge_adopt', arguments: { repo_dir: REPO_ROOT } },
      },
    ],
    { env: { ...iso.env, PLUGIN_FORGE_READ_ONLY: 'true' } },
  );

  assert.equal(roResponses[0].result.tools.length, 14);
  assert.equal(roResponses[1].result.isError, true);
  assert.equal(JSON.parse(roResponses[1].result.content[0].text).code, 'READ_ONLY_MODE');
});
