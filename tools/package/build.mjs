/**
 * Packages dotanote.app, signs it with the local identity and installs it.
 *
 * Runs after `vite build` and the Swift helpers (see the `desktop:package`
 * script). Only ~/Applications/dotanote.app is ever replaced.
 */

import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const IDENTITY = 'dotanote Local Signing';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const builtApp = join(root, 'release', 'mac', 'dotanote.app');
const installDir = join(homedir(), 'Applications');
const installedApp = join(installDir, 'dotanote.app');
const stagedApp = join(installDir, '.dotanote.app.new');
const previousApp = join(installDir, '.dotanote.app.old');
const QUIT_WAIT_MS = 10000;

function run(command, args, { optional = false } = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', cwd: root });
  if (result.status !== 0 && !optional) {
    console.error(`Failed: ${command} ${args.join(' ')}`);
    process.exit(result.status ?? 1);
  }
  return result.status === 0;
}

function hasIdentity() {
  return spawnSync('security', ['find-certificate', '-c', IDENTITY], { stdio: 'ignore' }).status === 0;
}

run('node_modules/.bin/electron-builder', ['--mac', 'dir', '--x64']);

if (!hasIdentity()) {
  run('bash', ['tools/package/create-signing-identity.sh'], { optional: true });
}

// The bundle must be signed as a whole: macOS ties the Microphone and
// Accessibility grants to this signature, so it has to stay the same across builds.
function sign(identity) {
  // --deep skips plain executables in Resources, and the Fn helper needs the
  // same identity as the app to be trusted for Accessibility.
  const helperDir = join(builtApp, 'Contents', 'Resources', 'native', 'bin');
  const helpers = existsSync(helperDir) ? readdirSync(helperDir) : [];
  if (helpers.length === 0) {
    // Without the helpers the app loses Fn and the full clipboard restore.
    console.error(`No native helpers in ${helperDir}; run node electron/native/build-fn-monitor.mjs first.`);
    process.exit(1);
  }
  const signedHelpers = helpers.every((name) =>
    run('codesign', ['--force', '-s', identity, join(helperDir, name)], { optional: true })
  );
  return signedHelpers && run('codesign', ['--force', '--deep', '-s', identity, builtApp], { optional: true });
}

if (!(hasIdentity() && sign(IDENTITY))) {
  console.warn(
    `Signing identity "${IDENTITY}" is unusable: the app is signed ad hoc, so macOS asks for ` +
      'Microphone and Accessibility again after every rebuild.'
  );
  if (!sign('-')) {
    process.exit(1);
  }
}

function isRunning() {
  return spawnSync('pgrep', ['-f', `${installedApp}/Contents/MacOS/`], { stdio: 'ignore' }).status === 0;
}

// Quitting first avoids replacing a bundle that is running; osascript returns
// before the process is gone, so wait for it.
run('osascript', ['-e', 'quit app "dotanote"'], { optional: true });
const quitDeadline = Date.now() + QUIT_WAIT_MS;
while (isRunning() && Date.now() < quitDeadline) {
  spawnSync('sleep', ['0.2']);
}
if (isRunning()) {
  console.error('dotanote is still running; quit it from the menu bar and run this again.');
  process.exit(1);
}

// The new bundle is copied beside the old one first, so a failed copy never
// leaves the user without an installed app.
mkdirSync(installDir, { recursive: true });
rmSync(stagedApp, { recursive: true, force: true });
run('ditto', [builtApp, stagedApp]);
rmSync(previousApp, { recursive: true, force: true });
if (existsSync(installedApp)) {
  renameSync(installedApp, previousApp);
}
renameSync(stagedApp, installedApp);
rmSync(previousApp, { recursive: true, force: true });

if (!existsSync(installedApp)) {
  console.error(`The app was not installed at ${installedApp}`);
  process.exit(1);
}

console.log(`\nInstalled ${installedApp}`);
const details = spawnSync('codesign', ['-dvv', installedApp], { encoding: 'utf8' });
const lines = `${details.stdout}${details.stderr}`.split('\n');
console.log(lines.filter((line) => /^(Identifier|Authority|Signature)=/.test(line)).join('\n'));
