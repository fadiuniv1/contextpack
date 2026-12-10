import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { handleMessage, runMcpServer, SERVER_INFO, TOOLS } from '../src/mcp.js';

const request = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params });
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('server info version matches package.json', () => {
  assert.equal(SERVER_INFO.version, pkg.version);
});

test('initialize advertises the tool capability', () => {
  const response = handleMessage(request(1, 'initialize', { protocolVersion: '2025-06-18' }));
  assert.equal(response.id, 1);
  assert.deepEqual(response.result.capabilities, { tools: {} });
  assert.equal(response.result.serverInfo.name, SERVER_INFO.name);
  assert.equal(response.result.serverInfo.version, SERVER_INFO.version);
});

test('tools/list exposes pack_context, pack_overview, search_context, and context_expand with schemas', () => {
  const response = handleMessage(request(2, 'tools/list'));
  const names = response.result.tools.map((tool) => tool.name);
  assert.deepEqual(names, ['pack_context', 'pack_overview', 'search_context', 'context_expand']);
  for (const tool of response.result.tools) {
    assert.equal(tool.inputSchema.type, 'object');
    assert.ok(tool.description.length > 20);
  }
  assert.deepEqual(TOOLS[0].inputSchema.properties.format.enum, ['markdown', 'plain', 'json']);
  assert.equal(TOOLS[2].inputSchema.properties.query.type, 'string');
  assert.equal(TOOLS[3].inputSchema.properties.file.type, 'string');
  assert.equal(TOOLS[3].inputSchema.properties.symbol.type, 'string');
});

test('ping works and notifications get no response', () => {
  assert.deepEqual(handleMessage(request(3, 'ping')).result, {});
  assert.equal(handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal(handleMessage(request(4, 'tools/list')).id, 4);
});

test('unknown methods and tools fail clearly', () => {
  assert.equal(handleMessage(request(5, 'no/such/method')).error.code, -32601);
  assert.equal(handleMessage({ id: 6, method: 'ping' }).error.code, -32600);
  const response = handleMessage(request(7, 'tools/call', { name: 'missing', arguments: {} }));
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /Unknown tool/);
});

test('pack_context returns compact context for a question', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-mcp-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'auth.js'), 'export function refreshToken() { return 1; }\n');
  fs.writeFileSync(path.join(root, 'other.js'), 'export const other = 2;\n');

  const response = handleMessage(request(8, 'tools/call', {
    name: 'pack_context',
    arguments: { path: root, question: 'refresh token', maxTokens: 2000 },
  }));
  const text = response.result.content[0].text;
  assert.match(text, /auth\.js/);
  assert.match(text, /refresh token/);
  assert.doesNotMatch(text, /Generated:/);
  assert.doesNotMatch(text, /Estimated tokens/);
});

test('pack_overview reports candidates without file contents', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-mcp-overview-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'one.js'), 'export const one = 1;\n');
  fs.writeFileSync(path.join(root, 'two.js'), 'export const two = 2;\n');

  const response = handleMessage(request(9, 'tools/call', {
    name: 'pack_overview',
    arguments: { path: root },
  }));
  const text = response.result.content[0].text;
  assert.match(text, /Candidates: 2/);
  assert.match(text, /one\.js/);
  assert.doesNotMatch(text, /export const one/);
});

test('context_expand returns a specific file range', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-mcp-expand-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'a.js'), 'one\ntwo\nthree\nfour\n');

  const response = handleMessage(request(11, 'tools/call', {
    name: 'context_expand',
    arguments: { path: root, file: 'a.js', startLine: 2, endLine: 3 },
  }));
  const text = response.result.content[0].text;
  assert.match(text, /File: a\.js/);
  assert.match(text, /Range: 2-3/);
  assert.match(text, /two\nthree/);
  assert.doesNotMatch(text, /\none\n/);
});

test('runMcpServer handles newline-delimited messages', () => {
  const input = new EventEmitter();
  input.setEncoding = () => {};
  const written = [];
  const output = { write: (chunk) => written.push(chunk) };

  runMcpServer({ input, output, root: process.cwd() });
  input.emit('data', `${JSON.stringify(request(10, 'ping'))}\n`);
  input.emit('data', 'not json\n');

  assert.equal(written.length, 2);
  assert.deepEqual(JSON.parse(written[0]), { jsonrpc: '2.0', id: 10, result: {} });
  assert.equal(JSON.parse(written[1]).error.code, -32700);
});
