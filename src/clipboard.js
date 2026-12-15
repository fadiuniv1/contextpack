/** Copy generated context to the system clipboard without runtime dependencies. */

import { spawnSync as defaultSpawn } from 'node:child_process';
import process from 'node:process';

function attempt(spawn, command, args, input) {
  const result = spawn(command, args, {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  if (result.error) return false;
  return result.status === 0;
}

/**
 * Copy text to the clipboard. A caller can inject platform and spawn for
 * tests; production code gets the real values.
 */
export function copyToClipboard(text, { platform = process.platform, spawn = defaultSpawn } = {}) {
  if (platform === 'win32') {
    if (
      attempt(spawn, 'powershell', ['-NoProfile', '-Command', '$input | Set-Clipboard'], text)
      || attempt(spawn, 'clip', [], text)
    ) {
      return true;
    }
    throw new Error('Clipboard copy failed. Install PowerShell or ensure clip.exe is available.');
  }

  if (platform === 'darwin') {
    if (attempt(spawn, 'pbcopy', [], text)) return true;
    throw new Error('Clipboard copy failed. pbcopy was not available or returned an error.');
  }

  if (
    attempt(spawn, 'wl-copy', [], text)
    || attempt(spawn, 'xclip', ['-selection', 'clipboard'], text)
    || attempt(spawn, 'xsel', ['--clipboard', '--input'], text)
  ) {
    return true;
  }

  throw new Error('No clipboard tool found. Install wl-copy, xclip or xsel.');
}
