import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

function codesign(args) {
  return spawnSync('codesign', args, { stdio: 'inherit' }).status === 0;
}

/**
 * Signs dotanote.app as a whole with `identity` ('-' signs ad hoc).
 * Returns false when any codesign call fails.
 */
export function signApp(appPath, identity) {
  // macOS ties the Microphone and Accessibility grants to this signature.
  // --deep skips plain executables in Resources, and the Fn helper needs the
  // same identity as the app to be trusted for Accessibility.
  const helperDir = join(appPath, 'Contents', 'Resources', 'native', 'bin');
  const helpers = existsSync(helperDir) ? readdirSync(helperDir) : [];
  if (helpers.length === 0) {
    // Without the helpers the app loses Fn and the full clipboard restore.
    console.error(
      `No native helpers in ${helperDir}; run node electron/native/build-fn-monitor.mjs first.`
    );
    process.exit(1);
  }
  const signedHelpers = helpers.every((name) =>
    codesign(['--force', '-s', identity, join(helperDir, name)])
  );
  return signedHelpers && codesign(['--force', '--deep', '-s', identity, appPath]);
}
