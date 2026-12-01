import test from 'node:test';
import assert from 'node:assert/strict';

import { parseArgs } from '../src/cli.js';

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
