import test from 'node:test';
import assert from 'node:assert/strict';
import { findHighConfidenceSecrets, redactSecrets } from '../src/redact.js';

test('redacts key/value secrets but keeps the key name', () => {
  const input = 'API_KEY=supersecretvalue123\nPORT=3000';
  const output = redactSecrets(input);
  assert.match(output, /API_KEY=\[REDACTED\]/);
  assert.match(output, /PORT=3000/);
});

test('does not mistake GitHub OIDC id-token permissions for secrets', () => {
  const input = 'permissions:\n  id-token: write\n  contents: read\nid_token: read\n';
  assert.equal(redactSecrets(input), input);
});

test('redacts JSON-quoted secrets', () => {
  const input = '{"api_key": "supersecretvalue123", "port": 3000}';
  const output = redactSecrets(input);
  assert.match(output, /"api_key": "\[REDACTED\]"/);
  assert.doesNotMatch(output, /supersecretvalue123/);
  assert.match(output, /"port": 3000/);
});

test('redacts quoted secret values that contain spaces', () => {
  const input = 'password: "correct horse battery staple"';
  assert.equal(redactSecrets(input), 'password: "[REDACTED]"');
});

test('redacts provider tokens and GitHub tokens', () => {
  const input = 'sk-' + 'abcdefghijklmnop1234567890 and ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789';
  const output = redactSecrets(input);
  assert.doesNotMatch(output, /sk-abcdef/);
  assert.doesNotMatch(output, /ghp_abc/);
});

test('redacts private key blocks', () => {
  const input = '-----BEGIN PRIVATE ' + 'KEY-----\nMIIE\n-----END PRIVATE ' + 'KEY-----';
  assert.equal(redactSecrets(input), '[REDACTED PRIVATE KEY]');
});

test('can be disabled', () => {
  const input = 'API_KEY=abc123def456ghi789';
  assert.equal(redactSecrets(input, false), input);
});

test('finds high-confidence secrets with line numbers', () => {
  const input = 'safe line\ntoken = ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789\n';
  const found = findHighConfidenceSecrets(input);
  assert.equal(found.length, 1);
  assert.equal(found[0].rule, 'GitHub token');
  assert.equal(found[0].line, 2);
});

test('generic key names are not high-confidence secrets', () => {
  assert.deepEqual(findHighConfidenceSecrets('API_KEY=dev\nPORT=3000'), []);
});

test('finds private keys', () => {
  const input = '-----BEGIN PRIVATE ' + 'KEY-----\nMIIE\n-----END PRIVATE ' + 'KEY-----';
  const found = findHighConfidenceSecrets(input);
  assert.equal(found.length, 1);
  assert.equal(found[0].rule, 'private key');
});
