import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { autoPack, planAuto } from '../src/auto.js';
import { formatMarkdown } from '../src/cli.js';

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-auto-'));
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

test('auto plan keeps the pack within the token ceiling', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  for (let i = 0; i < 12; i += 1) {
    tmp.write(`file${i}.js`, `export const value${i} = ${i};\n`.repeat(20));
  }

  const { ctx, plan } = autoPack(tmp.dir, { question: 'find the bug', maxTokens: 1500 });
  assert.ok(plan.budget <= 1500);
  assert.ok(ctx.meta.usedTokens <= ctx.meta.usable);
  assert.equal(ctx.meta.generated, null);
  assert.equal(ctx.meta.ask, 'find the bug');
});

test('question terms drive the ranking', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('unrelated.js', 'export const unrelated = 1;\n');
  tmp.write('auth-refresh.js', 'export function refreshToken() { return 1; }\n');

  const { ctx } = autoPack(tmp.dir, { question: 'refresh token auth', maxTokens: 2000 });
  assert.equal(ctx.files[0].rel, 'auth-refresh.js');
});

test('explicit build options override the auto choices', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('a.js', 'export const a = 1;\n');

  const plan = planAuto(tmp.dir, {
    question: 'anything',
    budget: 777,
    maxLines: 12,
    noOutline: true,
    date: true,
    noRedact: false,
  });
  assert.equal(plan.budget, 777);
  assert.equal(plan.maxLines, 12);
  assert.equal(plan.noOutline, true);
  assert.equal(plan.date, true);

  const { ctx } = autoPack(tmp.dir, { maxLines: 5 });
  assert.ok(ctx.files[0].lines <= 5);
});

test('oversized files become compact outlines instead of being dropped', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  const filler = Array.from({ length: 400 }, (_, i) => `  const filler${i} = ${i};`).join('\n');
  tmp.write('huge.js', `import fs from 'node:fs';\nexport function important() {\n${filler}\n}\n`);

  const { ctx, plan } = autoPack(tmp.dir, { question: 'important', maxTokens: 2000 });
  assert.ok(plan.budget > 500, `budget collapsed to ${plan.budget}`);
  assert.equal(ctx.files.length, 1);
  assert.equal(ctx.files[0].outlined, true);
  assert.match(ctx.files[0].content, /outline only/);
  assert.match(formatMarkdown(ctx), /## Question\n\nimportant/);
});

test('changedOnly limits the pack to files changed versus HEAD', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('one.js', 'export const one = 1;\n');
  tmp.write('two.js', 'export const two = 2;\n');
  execFileSync('git', ['init', '-q'], { cwd: tmp.dir });
  execFileSync('git', ['add', 'one.js'], { cwd: tmp.dir });
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@t.t', 'commit', '-qm', 'init'], { cwd: tmp.dir });
  fs.writeFileSync(path.join(tmp.dir, 'two.js'), 'export const two = 3;\n');

  const { ctx } = autoPack(tmp.dir, { changedOnly: true });
  assert.equal(ctx.meta.mode, 'diff');
  assert.deepEqual(ctx.files.map((f) => f.rel), ['two.js']);
});
