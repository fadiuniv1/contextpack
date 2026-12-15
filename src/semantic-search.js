import { searchContext } from './search.js';
import { redactSecrets } from './redact.js';

function vector(value, name) {
  if (!Array.isArray(value) || value.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    throw new Error(`Embedding provider returned invalid vector for ${name}.`);
  }
  return value;
}

export function cosineSimilarity(a, b) {
  const left = vector(a, 'left');
  const right = vector(b, 'right');
  if (left.length === 0 || left.length !== right.length) return 0;
  let dot = 0;
  let la = 0;
  let lb = 0;
  for (let i = 0; i < left.length; i++) {
    dot += left[i] * right[i];
    la += left[i] * left[i];
    lb += right[i] * right[i];
  }
  if (la === 0 || lb === 0) return 0;
  return dot / (Math.sqrt(la) * Math.sqrt(lb));
}

export function openAiCompatibleEmbedder(options = {}) {
  const apiKey = options.apiKey || process.env.CONTEXTPACK_EMBEDDING_API_KEY || process.env.OPENAI_API_KEY || '';
  const baseUrl = (options.baseUrl || process.env.CONTEXTPACK_EMBEDDING_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = options.model || process.env.CONTEXTPACK_EMBEDDING_MODEL || process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small';

  return async (texts) => {
    if (!apiKey && /(^|\.)api\.openai\.com$/.test(new URL(baseUrl).hostname)) {
      throw new Error('Set CONTEXTPACK_EMBEDDING_API_KEY or OPENAI_API_KEY for OpenAI embeddings, or CONTEXTPACK_EMBEDDING_BASE_URL for a local/compatible provider.');
    }
    const input = texts.map((text) => redactSecrets(String(text || ''), true));
    const headers = { 'content-type': 'application/json' };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    const response = await fetch(`${baseUrl}/embeddings`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, input }),
    });
    if (!response.ok) throw new Error(`Embedding request failed: HTTP ${response.status}`);
    const json = await response.json();
    const data = Array.isArray(json.data) ? json.data : [];
    const vectors = data.slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((entry) => entry.embedding);
    if (vectors.length !== input.length) throw new Error('Embedding provider returned wrong number of embeddings.');
    return vectors;
  };
}

function embedderFor(options) {
  if (typeof options.embed === 'function') return options.embed;
  if (typeof options.embeddingProvider === 'function') return options.embeddingProvider;
  if (options.openAiCompatible) return openAiCompatibleEmbedder(options.openAiCompatible === true ? {} : options.openAiCompatible);
  return openAiCompatibleEmbedder(options);
}

export async function searchContextSemantic(root, options = {}) {
  const query = options.query || options.question || options.task || '';
  const outputLimit = Math.max(1, Number(options.limit || 10));
  const candidateLimit = Math.max(outputLimit, Number(options.candidateLimit || outputLimit * 4 || 20));
  const base = searchContext(root, { ...options, query, limit: candidateLimit });
  if (base.results.length === 0 || !query.trim()) return { ...base, results: base.results.slice(0, outputLimit), semantic: true };

  const embed = embedderFor(options);
  const queryVector = vector((await embed([redactSecrets(query, true)]))[0], 'query');
  const candidateTexts = base.results.map((r) => `${r.path}\n${r.snippet || ''}`);
  const vectors = await embed(candidateTexts);
  if (!Array.isArray(vectors) || vectors.length !== base.results.length) throw new Error('Embedding provider returned wrong number of candidate embeddings.');

  const semanticWeight = Number.isFinite(Number(options.semanticWeight)) ? Number(options.semanticWeight) : 500;
  const results = base.results
    .map((result, index) => {
      const semanticScore = cosineSimilarity(queryVector, vector(vectors[index], result.path));
      const keywordScore = result.score;
      return {
        ...result,
        keywordScore,
        semanticScore,
        score: keywordScore + semanticScore * semanticWeight,
      };
    })
    .sort((a, b) => b.score - a.score || b.semanticScore - a.semanticScore || a.path.localeCompare(b.path))
    .slice(0, outputLimit);

  return { ...base, results, semantic: true, semanticWeight };
}
