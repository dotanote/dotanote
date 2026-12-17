/**
 * Starts the desktop app.
 *
 * On macOS the app is opened through LaunchServices instead of being spawned
 * from the terminal: a spawned child inherits the terminal as its "responsible
 * process", so the Microphone and Accessibility requests are charged to the
 * terminal, and macOS kills the app when that terminal does not declare a
 * microphone usage description. Opened with `open`, Electron.app answers for
 * itself and its own usage description applies.
 */

import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

/** The Electron.app bundle that holds the given Electron binary. */
export function appBundleOf(electronBinary) {
  // .../Electron.app/Contents/MacOS/Electron
  return resolve(dirname(electronBinary), '..', '..');
}

/** The command that starts the app on this platform. */
export function launchCommand({ platform, electronBinary, mainScript, appArgs = [], ttyPath = null }) {
  if (platform !== 'darwin') {
    return { command: electronBinary, args: [mainScript, ...appArgs] };
  }

  // -W keeps this process alive until the app quits; -n starts a fresh
  // instance instead of focusing another Electron app that is already open.
  const args = ['-W', '-n'];
  if (ttyPath) {
    args.push('--stdout', ttyPath, '--stderr', ttyPath);
  }
  args.push(appBundleOf(electronBinary), '--args', mainScript, ...appArgs);

  return { command: 'open', args };
}

/** The terminal device of this process, so the app logs land in it. */
function currentTty() {
  try {
    const name = execFileSync('tty', { stdio: ['inherit', 'pipe', 'ignore'] }).toString().trim();
    return name.startsWith('/dev/') ? name : null;
  } catch {
    return null;
  }
}

function main() {
  const electronBinary = require('electron');
  const mainScript = join(dirname(fileURLToPath(import.meta.url)), 'main.cjs');
  const { command, args } = launchCommand({
    platform: process.platform,
    electronBinary,
    mainScript,
    appArgs: process.argv.slice(2),
    ttyPath: process.platform === 'darwin' ? currentTty() : null,
  });

  const child = spawn(command, args, { stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    process.exitCode = signal ? 1 : (code ?? 0);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
