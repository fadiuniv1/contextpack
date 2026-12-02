/** Deterministic checks for whether an answer-bearing fact survived packing. */

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'how', 'why',
  'what', 'fix', 'help', 'make', 'work', 'use', 'using', 'please', 'about',
  'does', 'are', 'can', 'was', 'were', 'has', 'have', 'did', 'tell', 'show',
  'explain', 'where', 'which', 'when', 'its', 'our',
]);

/** Keep both the original and a simple singular form: IDs -> id, files -> file. */
function normalizeTerm(word) {
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ss') || word.length <= 4) return null;
  if (word.endsWith('s')) return word.slice(0, -1);
  return null;
}

export function questionTerms(question) {
  const found = String(question || '').toLowerCase().match(/[a-z_][\w-]{2,}/g) || [];
  const terms = [];
  for (const word of found) {
    if (STOPWORDS.has(word)) continue;
    terms.push(word);
    const singular = normalizeTerm(word);
    if (singular && !STOPWORDS.has(singular)) terms.push(singular);
  }
  return [...new Set(terms)];
}

export function factCoverage(text, facts = []) {
  const body = String(text || '');
  const found = [];
  const missing = [];
  for (const fact of facts) {
    (body.includes(String(fact)) ? found : missing).push(fact);
  }
  return {
    total: facts.length,
    covered: found.length,
    missing,
    ratio: facts.length === 0 ? 1 : found.length / facts.length,
  };
}

export function factTerms(facts = []) {
  const values = Array.isArray(facts) ? facts : [facts];
  return [...new Set(
    values
      .filter(Boolean)
      .flatMap((fact) => String(fact).toLowerCase().match(/[a-z_][\w-]{2,}/g) || []),
  )];
}

export function termCoverage(text, question) {
  const terms = questionTerms(question);
  const lower = String(text || '').toLowerCase();
  const covered = terms.filter((term) => lower.includes(term));
  return {
    terms,
    covered,
    missing: terms.filter((term) => !lower.includes(term)),
    ratio: terms.length === 0 ? 1 : covered.length / terms.length,
  };
}

/**
 * Extract the lines that carry a fact. Used by auto mode when a caller asks
 * for guaranteed facts: it is much cheaper to add a few exact lines than a
 * whole extra file.
 */
export function factLines(content, facts = [], maxLines = 6) {
  const terms = factTerms(facts);
  const lines = String(content || '').split(/\r?\n/);
  const picked = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trimEnd();
    if (!line.trim()) continue;
    const raw = String(line);
    const lower = raw.toLowerCase();
    const exact = facts.some((fact) => lower.includes(String(fact).toLowerCase()));
    const byTerms = terms.length > 0 && terms.every((term) => lower.includes(term));
    if (exact || byTerms) {
      picked.push({ number: index + 1, line: raw.trim() });
      if (picked.length >= maxLines) break;
    }
  }
  return picked;
}
