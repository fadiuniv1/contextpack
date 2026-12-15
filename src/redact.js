/**
 * Best-effort secret scrubbing before content leaves the machine. This is a
 * safety net, not a guarantee: review the output before sharing it.
 */

// Fixed-length lookbehinds keep this portable across V8 versions: skip
// GitHub OIDC keys (id-token, id_token, idtoken), which are permissions, not secrets.
const KEY_VALUE = /(?<!id-)(?<!id_)(?<!id)\b((?:api[_-]?key|apikey|secret|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret)\s*["']?\s*[:=]\s*)("[^"\n]*"|'[^'\n]*'|`[^`\n]*`|[^\s"'`,;#]+)/gi;
const PROVIDER_KEYS = /\b(?:sk-(?:proj-)?|rk-|pk_live_|sk_live_|xox[baprs]-|AIza)[A-Za-z0-9_-]{12,}\b/g;
const GITHUB_TOKEN = /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/g;
const AWS_KEY = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g;
const BEARER = /\b(Bearer\s+)([A-Za-z0-9._~-]{12,})\b/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

const HIGH_CONFIDENCE = [
  ['provider token', PROVIDER_KEYS],
  ['GitHub token', GITHUB_TOKEN],
  ['AWS key', AWS_KEY],
  ['bearer token', BEARER],
  ['JWT', JWT],
  ['private key', PRIVATE_KEY],
];

/**
 * Locations of high-confidence secrets. Generic key/value pairs are not
 * included: too many repositories contain harmless examples like API_KEY=dev.
 */
export function findHighConfidenceSecrets(text) {
  const findings = [];
  for (const [rule, pattern] of HIGH_CONFIDENCE) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(String(text))) !== null) {
      const line = text.slice(0, match.index).split('\n').length;
      findings.push({ rule, line });
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
  }
  return findings.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
}

export function redactSecrets(text, enabled = true) {
  if (!enabled || !text) return text;

  return String(text)
    .replace(KEY_VALUE, (_match, prefix, value) => {
      const quote = value[0];
      if (quote === '"' || quote === "'" || quote === '`') {
        return `${prefix}${quote}[REDACTED]${quote}`;
      }
      return `${prefix}[REDACTED]`;
    })
    .replace(PROVIDER_KEYS, '[REDACTED]')
    .replace(GITHUB_TOKEN, '[REDACTED]')
    .replace(AWS_KEY, '[REDACTED]')
    .replace(BEARER, (_match, prefix) => `${prefix}[REDACTED]`)
    .replace(JWT, '[REDACTED]')
    .replace(PRIVATE_KEY, '[REDACTED PRIVATE KEY]');
}
