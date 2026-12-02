import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { autoPack } from '../src/auto.js';
import { estimateTokens } from '../src/tokens.js';

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-realcheck-'));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
    write(rel, content) {
      const target = path.join(dir, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    },
    raw(rel) {
      return fs.readFileSync(path.join(dir, rel), 'utf8');
    },
  };
}

const questionTokens = (question) => estimateTokens(`## Question\n\n${question}`);

test('a symbol named in the question is pinned and kept whole', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  const body = [
    "import fs from 'node:fs';",
    'export function autoPack(root, options = {}) {',
    "  const answer = 'packed';",
    ...Array.from({ length: 40 }, (_, i) => `  const filler${i} = ${i};`),
    '  return answer;',
    '}',
    '',
  ].join('\n');
  tmp.write('src/auto.js', body);
  tmp.write('README.md', `${'autoPack is mentioned here. '.repeat(80)}\n`);

  const question = 'Explain autoPack.';
  const { ctx, text } = autoPack(tmp.dir, { question, facts: ['autoPack'] });

  assert.deepEqual(ctx.files.map((file) => file.rel), ['src/auto.js']);
  assert.ok(!ctx.files[0].outlined);
  assert.ok(text.includes(body.trim()));
  assert.equal(ctx.meta.factCoverage.covered, 1);
  assert.deepEqual(ctx.meta.unresolvedFacts, []);
  const direct = estimateTokens(body) + questionTokens(question);
  assert.ok(ctx.meta.outputTokens <= direct + 3, `${ctx.meta.outputTokens} > ${direct + 3}`);
});

test('two requested facts keep both defining files whole and cheap', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  const alpha = 'export function alpha() { return 1; }\n';
  const beta = 'export function beta() { return 2; }\n';
  tmp.write('src/alpha.js', alpha);
  tmp.write('src/beta.js', beta);
  tmp.write('README.md', `${'alpha beta alpha beta '.repeat(100)}\n`);

  const question = 'How do alpha and beta work?';
  const { ctx, text } = autoPack(tmp.dir, { question, facts: ['alpha', 'beta'] });

  assert.deepEqual(
    [...ctx.files.map((file) => file.rel)].sort(),
    ['src/alpha.js', 'src/beta.js'],
  );
  assert.ok(ctx.files.every((file) => !file.outlined));
  assert.equal(ctx.meta.factCoverage.covered, 2);
  assert.ok(text.includes(alpha.trim()));
  assert.ok(text.includes(beta.trim()));
  const direct = estimateTokens(alpha) + estimateTokens(beta) + questionTokens(question);
  assert.ok(ctx.meta.outputTokens <= direct + 40, `${ctx.meta.outputTokens} > ${direct + 40}`);
});

test('code questions rank source above documentation', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('src/auth.js', 'export function refreshToken() { return "new"; }\n');
  tmp.write('README.md', `${'refresh token auth documentation '.repeat(60)}\n`);

  const { ctx } = autoPack(tmp.dir, { question: 'refresh token auth' });
  assert.equal(ctx.files[0].rel, 'src/auth.js');
  assert.ok(!ctx.files.some((file) => file.rel === 'README.md'));
});

test('a requested fact survives an oversized file outline', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  const body = [
    "import hashlib from 'node:crypto';",
    ...Array.from({ length: 300 }, (_, i) => `const filler${i} = ${i};`),
    'export function digest() {',
    '  return hashlib.sha256("answer");',
    '}',
    '',
  ].join('\n');
  tmp.write('src/digest.js', body);

  const { ctx, text } = autoPack(tmp.dir, {
    question: 'How is the digest computed?',
    facts: ['hashlib.sha256'],
  });
  assert.equal(ctx.meta.factCoverage.covered, 1);
  assert.deepEqual(ctx.meta.unresolvedFacts, []);
  assert.match(text, /hashlib\.sha256/);
  if (ctx.files[0].outlined) {
    assert.ok((ctx.keyFacts || []).length > 0);
  }
});

test('honest metrics still cover the exact returned document', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('src/a.js', 'export const a = 1;\n');
  tmp.write('src/b.js', 'export const b = 2;\n');

  const { ctx, text } = autoPack(tmp.dir, { question: 'what is here?' });
  assert.equal(ctx.meta.outputTokens, estimateTokens(text));
  assert.ok(ctx.meta.outputTokens <= ctx.meta.rawSelectedTokens + ctx.meta.askTokens + 40);
  assert.equal(typeof ctx.meta.savedVsRawSelected, 'number');
  assert.equal(typeof ctx.meta.savedVsCandidates, 'number');
});
