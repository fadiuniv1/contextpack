import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { autoPack } from '../src/auto.js';
import { formatMarkdown } from '../src/format.js';
import { addOutputMetrics } from '../src/metrics.js';
import { buildContext } from '../src/pack.js';
import { estimateTokens } from '../src/tokens.js';

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-metrics-'));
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

test('metrics count the formatted document, not just file bodies', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('a.js', 'export const a = 1;\n');

  const ctx = buildContext(tmp.dir, { budget: 1000, ask: 'what is this?', date: false });
  const text = formatMarkdown(ctx);
  addOutputMetrics(ctx, text);

  assert.equal(ctx.meta.outputTokens, estimateTokens(text));
  assert.equal(ctx.meta.contentTokens, ctx.files[0].tokens);
  assert.ok(ctx.meta.overheadTokens > 0);
  assert.equal(ctx.meta.netLargerThanRaw, true);
  assert.match(ctx.meta.warning, /larger than reading/);
  assert.ok(ctx.meta.savedVsRawSelected < 0);
  assert.ok(ctx.meta.savedVsCandidates <= ctx.meta.savedVsRawSelected);
});

test('metrics report named baselines and never claim free savings', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  for (let i = 0; i < 10; i += 1) {
    tmp.write(`f${i}.js`, `export const value${i} = ${i};\n`.repeat(30));
  }

  const ctx = buildContext(tmp.dir, { budget: 1200, date: false });
  addOutputMetrics(ctx, formatMarkdown(ctx));
  assert.ok(ctx.meta.rawCandidateTokens > ctx.meta.rawSelectedTokens);
  assert.ok(ctx.meta.savedVsCandidates > 0);
  assert.ok(ctx.meta.savedVsCandidates <= 1);
  if (ctx.meta.netLargerThanRaw) assert.match(ctx.meta.warning, /larger than reading/);
});

test('auto mode switches to minimal output instead of growing past raw', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('one.js', 'export const one = 1;\n');
  tmp.write('two.js', 'export const two = 2;\n');

  const { ctx, text } = autoPack(tmp.dir, { question: 'which file', maxTokens: 2000 });
  assert.equal(ctx.meta.outputFormat, 'minimal');
  assert.equal(ctx.meta.outputTokens, estimateTokens(text));
  const baseline = ctx.meta.rawSelectedTokens + ctx.meta.askTokens;
  // Path labels are unavoidable when more than one file is shown.
  assert.ok(ctx.meta.outputTokens <= baseline * 1.02 + 16, `${ctx.meta.outputTokens} > ${baseline}`);
  assert.match(ctx.meta.warning, /minimal output/);
});

test('auto mode with one file returns the file body alone', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  const body = 'export function answer() { return 42; }\n';
  tmp.write('answer.js', body);

  const { ctx, text } = autoPack(tmp.dir, { question: 'show answer' });
  assert.equal(ctx.meta.outputFormat, 'bare');
  assert.match(text, /export function answer/);
  assert.ok(ctx.meta.outputTokens <= ctx.meta.rawSelectedTokens + ctx.meta.askTokens + 3);
});

test('explicit formats keep their wrapper and still report honest tokens', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('a.js', 'export const a = 1;\n');

  const { ctx, text } = autoPack(tmp.dir, { format: 'json' });
  const parsed = JSON.parse(text);
  // JSON is self-referential: the reported number is part of the document, so
  // it can differ by a token or two from the final text it describes.
  assert.ok(Math.abs(parsed.meta.outputTokens - estimateTokens(text)) <= 8);
  assert.equal(ctx.meta.outputFormat, 'json');
  assert.match(ctx.meta.warning, /larger than reading/);
});
