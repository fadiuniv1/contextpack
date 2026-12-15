import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { cosineSimilarity, searchContextSemantic } from '../src/semantic-search.js';
import { estimateTokens, setTokenizer } from '../src/tokens.js';

test('cosineSimilarity handles identical/orthogonal/invalid vectors safely', () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 0]), 0);
  assert.equal(cosineSimilarity([1], [1, 0]), 0);
});

test('searchContextSemantic re-ranks candidates with a pluggable async embedder', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-semantic-'));
  fs.writeFileSync(path.join(dir, 'alpha.js'), 'export const common = "alpha";\n');
  fs.writeFileSync(path.join(dir, 'beta.js'), 'export const common = "beta";\n');

  const result = await searchContextSemantic(dir, {
    query: 'common',
    limit: 2,
    embed: async (texts) => texts.map((text) => {
      if (text === 'common') return [1, 0]; // query embedding; repo snippets are query + candidates
      return text.includes('alpha') || text.includes('beta') ? [1, 0] : [1, 0];
    }),
  });
  assert.equal(result.semantic, true);
  assert.ok(result.results.length >= 1);
  assert.ok(result.results.every((r) => typeof r.semanticScore === 'number'));
  assert.ok(result.results.every((r) => typeof r.keywordScore === 'number'));
});

test('searchContextSemantic uses semantic score to reorder keyword-tied candidates', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-semantic-reorder-'));
  fs.writeFileSync(path.join(dir, 'a-common.js'), 'common\nalpha\n');
  fs.writeFileSync(path.join(dir, 'b-common.js'), 'common\nbeta\n');

  const result = await searchContextSemantic(dir, {
    query: 'common',
    limit: 2,
    semanticWeight: 10000,
    embed: async (texts) => texts.map((text) => {
      if (text === 'common') return [1, 0];
      // query embedding is first call; for candidate calls, choose beta vectors for any beta content
      return text.includes('beta') ? [1, 0] : [0, 1];
    }),
  });
  assert.equal(result.results[0].path, 'b-common.js');
  assert.ok(result.results[0].semanticScore >= result.results[1].semanticScore);
});

test('setTokenizer injects an optional synchronous exact tokenizer and restores previous state', () => {
  const before = estimateTokens('one two three');
  const restore = setTokenizer((text) => (text.trim() ? text.trim().split(/\s+/).length : 0));
  try {
    assert.equal(estimateTokens('one two three'), 3);
    assert.equal(estimateTokens('one    two'), 2);
  } finally { restore(); }
  assert.equal(estimateTokens('one two three'), before);
  assert.throws(() => setTokenizer(123), /function or null/);
});

test('custom tokenizer must return non-negative integer counts', () => {
  const restore = setTokenizer(() => -1);
  try { assert.throws(() => estimateTokens('x'), /non-negative integer/); } finally { restore(); }
});
