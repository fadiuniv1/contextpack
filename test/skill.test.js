import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const skill = fs.readFileSync(
  new URL('../skills/contextpack/SKILL.md', import.meta.url),
  'utf8',
);

test('shipped skill has valid triggering frontmatter', () => {
  assert.match(skill, /^---\r?\nname: contextpack\r?\n/);
  assert.match(skill, /description: Use when /);
});

test('skill covers pack, overview, secret check and when-not-to-pack', () => {
  for (const needle of ['pack_context', 'pack_overview', 'check_secrets', 'Do not pack']) {
    assert.ok(skill.includes(needle), `skill should mention ${needle}`);
  }
});
