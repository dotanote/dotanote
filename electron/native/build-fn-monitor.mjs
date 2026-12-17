import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const nativeDir = dirname(fileURLToPath(import.meta.url));

const helpers = [
  {
    name: 'Fn key helper',
    source: join(nativeDir, 'fn-key-monitor.swift'),
    binary: join(nativeDir, 'bin', 'fn-key-monitor'),
    fallback: 'Dictation will use Cmd + Shift + Space.',
  },
  {
    name: 'pasteboard helper',
    source: join(nativeDir, 'pasteboard-helper.swift'),
    binary: join(nativeDir, 'bin', 'pasteboard-helper'),
    fallback: 'Paste will restore only text, HTML, RTF and images of the clipboard.',
  },
];

function skip(helper, reason) {
  console.log(`${helper.name} not built: ${reason}. ${helper.fallback}`);
}

function build(helper) {
  if (process.platform !== 'darwin') {
    skip(helper, 'it is only used on macOS');
    return;
  }

  if (
    existsSync(helper.binary) &&
    statSync(helper.binary).mtimeMs >= statSync(helper.source).mtimeMs
  ) {
    return;
  }

  if (spawnSync('swiftc', ['--version'], { stdio: 'ignore' }).status !== 0) {
    skip(helper, 'swiftc was not found (install the Xcode Command Line Tools with xcode-select --install)');
    return;
  }

  mkdirSync(dirname(helper.binary), { recursive: true });

  const compiled = spawnSync('swiftc', ['-O', '-o', helper.binary, helper.source], {
    stdio: 'inherit',
  });
  if (compiled.status !== 0) {
    skip(helper, 'the compilation failed');
    return;
  }

  console.log(`Built the ${helper.name} at ${helper.binary}`);
}

// A missing helper never fails the app: each one has a fallback.
helpers.forEach(build);
