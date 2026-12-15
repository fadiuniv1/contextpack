// End-to-end test: spawn the real `contextpack-mcp` stdio server and drive
// real JSON-RPC over newline-delimited stdio against a fixture repo.
// No network, no external processes beyond Node itself.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/contextpack-mcp.js', import.meta.url));

function stop(child) {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
  });
}

function startServer(root) {
  const child = spawn(process.execPath, [BIN], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  const pending = new Map();
  let nextId = 1;
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });
  function request(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 20000).unref();
    });
  }
  return { child, request };
}

function makeFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-e2e-'));
  fs.writeFileSync(path.join(dir, 'auth.js'), 'export function refreshToken() { return 1; }\n');
  fs.writeFileSync(path.join(dir, 'other.js'), 'export const other = 2;\n');
  return dir;
}

test('MCP server end-to-end: initialize, tools/list, pack_context, check_secrets', async (t) => {
  const root = makeFixture();
  const { child, request } = startServer(root);
  t.after(async () => {
    await stop(child);
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handles */ }
  });

  const init = await request('initialize', { protocolVersion: '2025-06-18' });
  assert.equal(init.result.serverInfo.name, 'contextpack');
  assert.ok(init.result.instructions.length > 20);

  const list = await request('tools/list');
  const names = list.result.tools.map((tool) => tool.name);
  assert.deepEqual(names.sort(), ['check_secrets', 'pack_context', 'pack_overview', 'search_context', 'context_expand'].sort());

  const packed = await request('tools/call', {
    name: 'pack_context',
    arguments: { question: 'refresh token', maxTokens: 2000 },
  });
  const packedText = packed.result.content[0].text;
  assert.match(packedText, /auth\.js/);
  assert.match(packedText, /refresh token/i);

  const overview = await request('tools/call', { name: 'pack_overview', arguments: {} });
  assert.match(overview.result.content[0].text, /Candidates: \d+/);
});

test('MCP server end-to-end: check_secrets finds locations without leaking values', async (t) => {
  const root = makeFixture();
  const secret = 'ghp_' + 'abcdefghijklmnopqrstuvwxyz012345';
  fs.writeFileSync(path.join(root, 'config.js'), `export const token = '${secret}';\n`);
  const { child, request } = startServer(root);
  t.after(async () => {
    await stop(child);
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handles */ }
  });

  await request('initialize', {});
  const result = await request('tools/call', { name: 'check_secrets', arguments: {} });
  const text = result.result.content[0].text;
  assert.match(text, /High-confidence secrets: 1/);
  assert.match(text, /config\.js:1/);
  assert.doesNotMatch(text, new RegExp(secret));
});

test('MCP server end-to-end: pack_context redacts secrets in output', async (t) => {
  const root = makeFixture();
  const secret = 'ghp_' + 'abcdefghijklmnopqrstuvwxyz012345';
  fs.writeFileSync(path.join(root, 'config.js'), `export const token = '${secret}';\n`);
  const { child, request } = startServer(root);
  t.after(async () => {
    await stop(child);
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handles */ }
  });

  await request('initialize', {});
  const result = await request('tools/call', {
    name: 'pack_context', arguments: { include: ['config.js'], maxTokens: 2000 },
  });
  const text = result.result.content[0].text;
  assert.doesNotMatch(text, new RegExp(secret));
});
