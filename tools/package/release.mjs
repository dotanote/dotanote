/**
 * Builds the beta installer: release/dotanote-<version>-x64.dmg.
 *
 * Runs after `vite build` and the Swift helpers (see the `desktop:release`
 * script). Nothing is installed on this Mac.
 */

import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { signApp } from './sign.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const builtApp = join(root, 'release', 'mac', 'dotanote.app');
const stagingDir = join(root, 'release', 'dmg');
const dmgPath = join(root, 'release', `dotanote-${version}-x64.dmg`);

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit', cwd: root });
  if (result.status !== 0) {
    console.error(`Failed: ${command} ${args.join(' ')}`);
    process.exit(result.status ?? 1);
  }
}

run('node_modules/.bin/electron-builder', ['--mac', 'dir', '--x64']);

// The local identity is a certificate in this Mac's keychain, so no other Mac
// trusts it; an ad hoc signature is what a beta without a Developer ID can ship.
if (!signApp(builtApp, '-')) {
  process.exit(1);
}
run('codesign', ['--verify', '--deep', '--strict', builtApp]);

// The Applications link lets people install by dragging the app onto it.
rmSync(stagingDir, { recursive: true, force: true });
mkdirSync(stagingDir, { recursive: true });
run('ditto', [builtApp, join(stagingDir, 'dotanote.app')]);
symlinkSync('/Applications', join(stagingDir, 'Applications'));

rmSync(dmgPath, { force: true });
run('hdiutil', [
  'create',
  '-volname',
  'dotanote',
  '-srcfolder',
  stagingDir,
  '-format',
  'UDZO',
  dmgPath,
]);
rmSync(stagingDir, { recursive: true, force: true });

console.log(`\nBuilt ${dmgPath}`);
run('shasum', ['-a', '256', dmgPath]);
