import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { gitHistoryScores, buildContext } from '../src/pack.js';

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function makeRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-history-'));
  git(root, ['init', '-q']);
  git(root, ['config', 'user.email', 'test@example.com']);
  git(root, ['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(root, 'a.txt'), 'first file\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-qm', 'first']);
  fs.writeFileSync(path.join(root, 'b.txt'), 'second file\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-qm', 'second']);
  return root;
}

test('gitHistoryScores favours recently touched files', () => {
  const root = makeRepo();
  const scores = gitHistoryScores(root);
  assert.ok(scores.get('b.txt') > scores.get('a.txt'));
});

test('useHistory can be turned off', () => {
  const root = makeRepo();
  const on = buildContext(root, { budget: 100, useHistory: true });
  const off = buildContext(root, { budget: 100, useHistory: false });
  assert.equal(on.files[0].rel, 'b.txt');
  assert.equal(off.files[0].rel, 'a.txt');
});

test('a directory without Git history is not an error', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-nogit-'));
  fs.writeFileSync(path.join(root, 'a.txt'), 'hello\n');
  assert.equal(gitHistoryScores(root).size, 0);
  const ctx = buildContext(root, { budget: 100 });
  assert.equal(ctx.files.length, 1);
});
