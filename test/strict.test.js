import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { main } from '../src/cli.js';

test('strict redaction exits 3 and reports only locations', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-strict-'));
  const secret = 'ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789';
  fs.writeFileSync(
    path.join(root, 'config.js'),
    `const first = 1;\nconst token = "${secret}";\n`,
    'utf8',
  );

  const original = process.stderr.write;
  let stderr = '';
  process.stderr.write = (chunk) => {
    stderr += String(chunk);
    return true;
  };
  let code;
  try {
    code = main([root, '--strict-redact', '--format', 'json', '--no-date', '--no-history']);
  } finally {
    process.stderr.write = original;
    fs.rmSync(root, { recursive: true, force: true });
  }

  assert.equal(code, 3);
  assert.match(stderr, /config\.js:2/);
  assert.doesNotMatch(stderr, new RegExp(secret));
});