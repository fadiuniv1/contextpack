import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { searchContext } from '../src/search.js';
import { handleMessage, TOOLS } from '../src/mcp.js';

const request = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params });

test('searchContext ranks relevant files and returns snippets', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-search-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'auth.js'), 'export function refreshToken() {\n  return "ok";\n}\n');
  fs.writeFileSync(path.join(dir, 'src', 'ui.js'), 'export function renderButton() { return "click"; }\n');
  fs.writeFileSync(path.join(dir, 'README.md'), '# Demo\n\nAuth refresh docs.\n');

  const result = searchContext(dir, { query: 'refreshToken auth', limit: 3 });
  assert.equal(result.totalCandidates, 3);
  assert.ok(result.results.length >= 1);
  assert.equal(result.results[0].path, 'src/auth.js');
  assert.match(result.results[0].snippet, /refreshToken/);
});

test('search drops files with no query term hits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-search-nohits-'));
  fs.writeFileSync(path.join(dir, 'match.js'), 'export function uniqueNeedle() {}\n');
  fs.writeFileSync(path.join(dir, 'unrelated.js'), 'export function somethingElse() {}\n');
  const result = searchContext(dir, { query: 'uniqueNeedle', limit: 10 });
  const paths = result.results.map((r) => r.path);
  assert.ok(paths.includes('match.js'), paths.join(','));
  assert.ok(!paths.includes('unrelated.js'), paths.join(','));
});

test('search honors gitignore and can disable it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-search-gitignore-'));
  fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.js\n');
  fs.writeFileSync(path.join(dir, 'ignored.js'), 'export const needle = 1;\n');
  fs.writeFileSync(path.join(dir, 'kept.js'), 'export const needle = 2;\n');
  const filtered = searchContext(dir, { query: 'needle', limit: 5 });
  assert.ok(filtered.results.every((r) => r.path !== 'ignored.js'));
  const unfiltered = searchContext(dir, { query: 'needle', limit: 5, useGitignore: false });
  assert.ok(unfiltered.results.some((r) => r.path === 'ignored.js'));
});

test('search snippets are secret-redacted by default and can honor no-redact', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-search-redact-'));
  fs.writeFileSync(path.join(dir, 'a.js'), 'export const apiKey = "supersecretvalue";\n');
  const redacted = searchContext(dir, { query: 'apiKey', limit: 1 });
  assert.ok(!JSON.stringify(redacted).includes('supersecretvalue'));
  assert.match(redacted.results[0].snippet, /\[REDACTED\]/);
  const raw = searchContext(dir, { query: 'apiKey', limit: 1, redact: false });
  assert.ok(raw.results[0].snippet.includes('supersecretvalue'));
});

test('MCP advertises search_context and returns ranked results', () => {
  const tool = TOOLS.find((t) => t.name === 'search_context');
  assert.ok(tool);
  assert.equal(tool.inputSchema.properties.query.type, 'string');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-mcp-search-'));
  fs.writeFileSync(path.join(dir, 'a.js'), 'export function alpha() { return 1; }\n');
  fs.writeFileSync(path.join(dir, 'b.js'), 'export function beta() { return 2; }\n');

  const response = handleMessage(request(1, 'tools/call', {
    name: 'search_context',
    arguments: { path: dir, query: 'alpha', limit: 2 },
  }));
  const text = response.result.content[0].text;
  assert.match(text, /a\.js/);
  assert.match(text, /score/);
});
