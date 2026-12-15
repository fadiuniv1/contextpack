import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main, parseArgs } from '../src/cli.js';

test('--diff accepts an inline ref', () => {
  assert.equal(parseArgs(['--diff=main']).diff, 'main');
});

test('--diff accepts a separate ref', () => {
  assert.equal(parseArgs(['--diff', 'main']).diff, 'main');
});

test('bare --diff defaults to HEAD', () => {
  assert.equal(parseArgs(['--diff']).diff, 'HEAD');
});

test('--diff does not consume the following option', () => {
  const options = parseArgs(['--diff', '--list']);
  assert.equal(options.diff, 'HEAD');
  assert.equal(options.list, true);
});

test('inline values still work for other options', () => {
  const options = parseArgs(['--budget=100', '--format=json']);
  assert.equal(options.budget, 100);
  assert.equal(options.format, 'json');
});

test('clipboard and strict redaction flags parse', () => {
  const options = parseArgs(['-c', '--strict-redact']);
  assert.equal(options.clipboard, true);
  assert.equal(options.strictRedact, true);
});

test('--copy is a clipboard alias', () => {
  assert.equal(parseArgs(['--copy']).clipboard, true);
});

test('clipboard cannot be combined with out', () => {
  assert.throws(() => parseArgs(['-c', '-o', 'context.md']), /cannot be combined/);
});

test('strict redaction cannot be combined with no-redact', () => {
  assert.throws(() => parseArgs(['--strict-redact', '--no-redact']), /cannot be combined/);
});

test('auto mode parses and records which options were explicit', () => {
  const options = parseArgs(['--auto', '--ask', 'fix the auth bug']);
  assert.equal(options.auto, true);
  assert.equal(options.ask, 'fix the auth bug');
  assert.equal(options.explicit.has('ask'), true);
  assert.equal(options.explicit.has('budget'), false);
});

test('--max-files parses and validates', () => {
  assert.equal(parseArgs(['--max-files', '50']).maxFiles, 50);
  assert.equal(parseArgs(['--max-files=25']).maxFiles, 25);
  assert.equal(parseArgs([]).maxFiles, 3000);
  assert.throws(() => parseArgs(['--max-files', '0']), /Invalid max-files/);
});

test('--profile marks the budget explicit so --auto uses it', () => {
  const options = parseArgs(['--auto', '--profile', '8k']);
  assert.equal(options.budget, 8000);
  assert.equal(options.explicit.has('budget'), true);
});

test('--auto honors an explicit --max-files cap', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-maxfiles-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (let i = 0; i < 4; i += 1) {
    fs.writeFileSync(path.join(dir, `alpha${i}.js`), `export const alpha${i} = ${i};\n`);
  }
  const outFile = path.join(dir, 'out.json');
  const code = main([dir, '--auto', '--ask', 'alpha', '--max-files', '1', '--format', 'json', '-o', outFile]);
  assert.equal(code, 0);
  const data = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assert.equal(data.files.length, 1);
});

test('non-auto --fact appends a Key facts block for omitted text', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-facts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'app.js'), [
    'const one = 1;',
    'const two = 2;',
    'const three = 3;',
    'const needle = "keep-me";',
    '',
  ].join('\n'));
  const outFile = path.join(dir, 'out.md');
  const code = main([dir, '--fact', 'needle', '--max-lines', '2', '--budget', '0', '-o', outFile]);
  assert.equal(code, 0);
  const text = fs.readFileSync(outFile, 'utf8');
  assert.match(text, /## Key facts/);
  assert.match(text, /needle/);
});
