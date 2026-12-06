import assert from 'node:assert/strict';
import test from 'node:test';

import { copyToClipboard } from '../src/clipboard.js';

function recorder(status = 0) {
  const calls = [];
  return {
    calls,
    spawn: (command, args, options) => {
      calls.push({ command, args, input: options.input });
      return { status };
    },
  };
}

test('Windows tries PowerShell then clip.exe', () => {
  const good = recorder();
  assert.equal(copyToClipboard('hello', { platform: 'win32', spawn: good.spawn }), true);
  assert.equal(good.calls[0].command, 'powershell');
  assert.equal(good.calls[0].input, 'hello');

  const fallback = recorder();
  fallback.spawn = (command, args, options) => {
    fallback.calls.push({ command, args, input: options.input });
    if (command === 'powershell') return { error: new Error('missing') };
    return { status: 0 };
  };
  assert.equal(copyToClipboard('hi', { platform: 'win32', spawn: fallback.spawn }), true);
  assert.equal(fallback.calls[1].command, 'clip');
});

test('Windows throws when both copy commands fail', () => {
  const rec = recorder(1);
  assert.throws(
    () => copyToClipboard('hello', { platform: 'win32', spawn: rec.spawn }),
    /Clipboard copy failed/,
  );
});

test('macOS uses pbcopy', () => {
  const rec = recorder();
  assert.equal(copyToClipboard('hello', { platform: 'darwin', spawn: rec.spawn }), true);
  assert.equal(rec.calls[0].command, 'pbcopy');
});

test('macOS throws when pbcopy fails', () => {
  const rec = recorder(1);
  assert.throws(
    () => copyToClipboard('hello', { platform: 'darwin', spawn: rec.spawn }),
    /Clipboard copy failed/,
  );
});

test('Linux tries Wayland first', () => {
  const good = recorder();
  assert.equal(copyToClipboard('hello', { platform: 'linux', spawn: good.spawn }), true);
  assert.equal(good.calls[0].command, 'wl-copy');

  const missing = recorder(1);
  assert.throws(
    () => copyToClipboard('hello', { platform: 'linux', spawn: missing.spawn }),
    /No clipboard tool found/,
  );
  assert.equal(missing.calls.length, 3);
});
