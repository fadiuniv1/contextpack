/**
 * Local token estimate. It never calls an API and never uploads code.
 * The heuristic targets GPT/Claude-style tokenizers: roughly 4 characters per
 * token, with small bumps for punctuation and line breaks, which are tokenized
 * more aggressively in source code. Treat the number as +/- 15%.
 */

let tokenizer = null;

/**
 * Optional exact/local tokenizer injection for library users. The default stays
 * the built-in local estimate; no runtime dependency is added. Accepts a
 * synchronous function(text: string) => non-negative integer token count.
 * Returns a restore function.
 */
export function setTokenizer(fn) {
  if (fn !== null && typeof fn !== 'function') throw new TypeError('setTokenizer expects a function or null.');
  const previous = tokenizer;
  tokenizer = fn;
  return () => { tokenizer = previous; };
}

export function estimateTokens(text) {
  if (!text) return 0;
  const input = String(text);
  if (tokenizer) {
    const value = tokenizer(input);
    if (!Number.isInteger(value) || value < 0) throw new Error('Custom tokenizer must return a non-negative integer.');
    return value;
  }
  const chars = input.length;
  const punctuation = (input.match(/[^\w\s]/g) || []).length;
  const newlines = (input.match(/\n/g) || []).length;
  return Math.max(1, Math.round(chars / 4 + punctuation * 0.06 + newlines * 0.08));
}

export function countLines(text) {
  if (!text) return 0;
  let lines = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') lines += 1;
  }
  return lines;
}
