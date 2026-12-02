import { factCoverage, termCoverage } from './coverage.js';
import { estimateTokens } from './tokens.js';

/**
 * Add honest token accounting to a context object. `usedTokens` only covers
 * selected file bodies; the formatted document also pays for headers, fences,
 * the tree, the contents list and the question. Those are real prompt tokens
 * and are the reason a pack can end up larger than just reading the files.
 *
 * Savings always name their baseline. There is no bare "60% smaller" number.
 */
export function addOutputMetrics(ctx, output) {
  const meta = ctx.meta;
  const outputTokens = estimateTokens(output);
  const contentTokens = ctx.files.reduce((sum, file) => sum + file.tokens, 0);
  const rawSelected = meta.rawSelectedTokens ?? contentTokens;
  const rawCandidate = meta.rawCandidateTokens ?? meta.totalTokens ?? contentTokens;

  meta.contentTokens = contentTokens;
  meta.outputTokens = outputTokens;
  meta.overheadTokens = Math.max(0, outputTokens - contentTokens);
  meta.rawSelectedTokens = rawSelected;
  meta.rawCandidateTokens = rawCandidate;
  meta.savedVsRawSelected = rawSelected > 0 ? 1 - outputTokens / rawSelected : 0;
  meta.savedVsCandidates = rawCandidate > 0 ? 1 - outputTokens / rawCandidate : 0;
  meta.netLargerThanRaw = outputTokens > rawSelected + (meta.askTokens || 0);
  meta.termCoverage = termCoverage(output, meta.ask || meta.task || '');
  if (meta.facts && meta.facts.length > 0) {
    meta.factCoverage = factCoverage(output, meta.facts);
  }
  if (meta.netLargerThanRaw && !meta.warning) {
    meta.warning = 'Output is larger than reading the selected files directly. Narrow the pack or use a minimal format.';
  }
  return meta;
}

/**
 * Format, measure, then format again so the reported numbers describe the
 * document that is actually returned. JSON is the awkward case: adding the
 * metrics changes the JSON itself, so repeat until the text stops changing.
 */
export function renderWithMetrics(ctx, formatter) {
  let text = formatter(ctx);
  addOutputMetrics(ctx, text);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const next = formatter(ctx);
    addOutputMetrics(ctx, next);
    if (next === text) break;
    text = next;
  }
  return text;
}
