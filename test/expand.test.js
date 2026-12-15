import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { expandContext } from '../src/expand.js';
import { buildSymbolIndex, extractSymbolDefinitions, findSymbolDefinitionsInText, symbolIndexBackend } from '../src/symbol-index.js';

function tmpRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-expand-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  return dir;
}

test('extractSymbolDefinitions finds common function/class/const definitions', () => {
  const defs = extractSymbolDefinitions(`
export function alpha() {}
class Beta {}
const gamma = () => {};
export const Delta = 1;
def epsilon():
  pass
`, 'src/x.js');
  const names = defs.map((d) => d.name);
  assert.ok(names.includes('alpha'));
  assert.ok(names.includes('Beta'));
  assert.ok(names.includes('gamma'));
  assert.ok(names.includes('Delta'));
  assert.ok(names.includes('epsilon'));
});

test('findSymbolDefinitionsInText matches symbol name case-insensitively', () => {
  const match = findSymbolDefinitionsInText('export function renderButton() {}', 'renderbutton')[0];
  assert.ok(match);
  assert.equal(match.name, 'renderButton');
  assert.equal(match.line, 1);
});

test('buildSymbolIndex indexes repo symbols (SQLite when Node supports it, memory fallback otherwise)', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'export function alpha() { return 1; }\n');
  fs.writeFileSync(path.join(dir, 'src', 'b.js'), 'export class Beta {}\n');
  const index = buildSymbolIndex(dir);
  try {
    assert.ok(['sqlite', 'memory'].includes(index.backend));
    assert.equal(index.backend, symbolIndexBackend());
    const match = index.query('alpha')[0];
    assert.ok(match);
    assert.equal(match.file.replace(/\\/g, '/'), 'src/a.js');
    assert.equal(match.line, 1);
  } finally { index.close(); }
});

test('expandContext returns explicit file ranges and clamps safely', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'one\ntwo\nthree\nfour\nfive\n');
  const result = expandContext(dir, { file: 'src/a.js', startLine: 2, endLine: 3 });
  assert.equal(result.file, 'src/a.js');
  assert.equal(result.startLine, 2);
  assert.equal(result.endLine, 3);
  assert.equal(result.text, 'two\nthree');
  assert.equal(result.totalLines, 6); // trailing newline leaves a final empty segment; range remains safe
});

test('expandContext expands named symbol to definition range', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), `function noop() {}\n\nexport function target() {\n  return 1;\n}\n\nfunction other() {}\n`);
  const result = expandContext(dir, { file: 'src/a.js', symbol: 'target', contextLines: 1 });
  assert.equal(result.symbolLine, 3);
  assert.ok(result.startLine <= 3);
  assert.ok(result.endLine >= 3);
  assert.match(result.text, /export function target/);
  assert.equal(result.symbolKind, 'function');
});

test('expandContext finds symbol in repo when file is omitted', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'export function findMe() { return 1; }\n');
  const result = expandContext(dir, { symbol: 'findMe', contextLines: 0 });
  assert.equal(result.file.replace(/\\/g, '/'), 'src/a.js');
  assert.match(result.text, /findMe/);
});

test('expandContext redacts secrets and rejects paths outside root', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'api_key = "supersecretvalue"\n');
  const result = expandContext(dir, { file: 'src/a.js' });
  assert.ok(!result.text.includes('supersecretvalue'));
  assert.match(result.text, /\[REDACTED\]/);

  // An existing file outside the root must still be rejected by containment.
  const sibling = path.join(path.dirname(dir), `${path.basename(dir)}-sibling.js`);
  fs.writeFileSync(sibling, 'outside\n');
  try {
    assert.throws(() => expandContext(dir, { file: sibling }), /outside repository root/);
    assert.throws(() => expandContext(dir, { file: '../outside.js' }), /outside repository root|File not found/);
  } finally {
    fs.rmSync(sibling, { force: true });
  }
});
