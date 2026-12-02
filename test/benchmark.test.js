import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { autoPack } from '../src/auto.js';
import { estimateTokens } from '../src/tokens.js';

// These are the real-work cases a repo packer usually gets wrong: a known
// file, a small targeted set, a whole unfamiliar repo and a PR review.
// Every assertion compares against a named baseline, never a headline percent.

const TOLERANCE = 1.02;

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-bench-'));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
    write(rel, content) {
      const target = path.join(dir, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    },
  };
}

function body(name, repeat = 1) {
  return `export function ${name}() {\n${`  const value = ${name};\n`.repeat(repeat)}  return value;\n}\n`;
}

function assertNoRegression(ctx, text, extra = 0) {
  const baseline = ctx.meta.rawSelectedTokens + (ctx.meta.askTokens || 0) + extra;
  assert.ok(
    ctx.meta.outputTokens <= baseline * TOLERANCE + 5,
    `${ctx.meta.outputTokens} tokens vs ${Math.round(baseline * TOLERANCE + 5)} baseline`,
  );
  assert.equal(ctx.meta.outputTokens, estimateTokens(text));
}

test('benchmark: one known file never costs more than the file itself', (t) => {
  const repo = fixture();
  t.after(repo.cleanup);
  repo.write('auth.js', body('verifyToken', 40));

  const { ctx, text } = autoPack(repo.dir, { question: 'verify token' });
  assertNoRegression(ctx, text);
  assert.equal(ctx.files.length, 1);
});

test('benchmark: two targeted files stay near their raw size', (t) => {
  const repo = fixture();
  t.after(repo.cleanup);
  repo.write('src/auth.js', body('verifyToken', 40));
  repo.write('src/session.js', body('refreshSession', 40));
  repo.write('notes.md', `${'unrelated docs\n'.repeat(200)}`);

  const { ctx, text } = autoPack(repo.dir, {
    question: 'verify token refresh session',
    include: ['src/**'],
  });
  assertNoRegression(ctx, text);
  assert.ok(ctx.files.length >= 1);
});

test('benchmark: unfamiliar repo saves against reading every file', (t) => {
  const repo = fixture();
  t.after(repo.cleanup);
  for (let i = 0; i < 30; i += 1) {
    repo.write(`src/module${i}.js`, body(`feature${i}`, 60));
  }

  const { ctx, text } = autoPack(repo.dir, { question: 'which module implements a feature', maxTokens: 3000 });
  assert.ok(ctx.meta.rawCandidateTokens > 5000);
  assert.ok(ctx.meta.outputTokens < ctx.meta.rawCandidateTokens * 0.6);
  assert.equal(ctx.meta.outputTokens, estimateTokens(text));
});

test('benchmark: PR review does not exceed the changed files plus labels', (t) => {
  const repo = fixture();
  t.after(repo.cleanup);
  repo.write('a.js', body('alpha', 30));
  repo.write('b.js', body('beta', 30));
  execFileSync('git', ['init', '-q'], { cwd: repo.dir });
  execFileSync('git', ['add', '.'], { cwd: repo.dir });
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@t.t', 'commit', '-qm', 'init'], { cwd: repo.dir });
  fs.writeFileSync(path.join(repo.dir, 'b.js'), body('betaFixed', 30));

  const { ctx, text } = autoPack(repo.dir, { changedOnly: true, question: 'review beta fix' });
  assert.equal(ctx.meta.mode, 'diff');
  assertNoRegression(ctx, text);
});
