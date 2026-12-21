import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const nativeDir = dirname(fileURLToPath(import.meta.url));

const rightAltDir = join(nativeDir, 'win', 'rightalt-monitor');

const helpers = [
  {
    name: 'Fn key helper',
    platform: 'darwin',
    compiler: 'swiftc',
    source: join(nativeDir, 'fn-key-monitor.swift'),
    binary: join(nativeDir, 'bin', 'fn-key-monitor'),
    fallback: 'Dictation will use Cmd + Shift + Space.',
  },
  {
    name: 'pasteboard helper',
    platform: 'darwin',
    compiler: 'swiftc',
    source: join(nativeDir, 'pasteboard-helper.swift'),
    binary: join(nativeDir, 'bin', 'pasteboard-helper'),
    fallback: 'Paste will restore only text, HTML, RTF and images of the clipboard.',
  },
  {
    name: 'Right Alt helper',
    platform: 'win32',
    compiler: 'go',
    source: rightAltDir,
    binary: join(nativeDir, 'bin', 'rightalt-monitor.exe'),
    fallback: 'Dictation will use Ctrl + Shift + Space.',
  },
];

const installHints = {
  swiftc: 'swiftc was not found (install the Xcode Command Line Tools with xcode-select --install)',
  go: 'go was not found (install Go from https://go.dev/dl and open a new terminal)',
};

const platformNames = { darwin: 'macOS', win32: 'Windows' };

/** A helper is one source file, or a Go module made of several. */
function newestSourceTime(source) {
  if (!statSync(source).isDirectory()) return statSync(source).mtimeMs;

  return readdirSync(source)
    .filter((file) => file.endsWith('.go') || file === 'go.mod')
    .reduce((newest, file) => Math.max(newest, statSync(join(source, file)).mtimeMs), 0);
}

function compile(helper) {
  if (helper.compiler === 'go') {
    // The GUI subsystem keeps a console window from opening next to the app.
    return spawnSync('go', ['build', '-ldflags=-H=windowsgui', '-o', helper.binary, '.'], {
      cwd: helper.source,
      stdio: 'inherit',
    });
  }

  return spawnSync('swiftc', ['-O', '-o', helper.binary, helper.source], { stdio: 'inherit' });
}

function skip(helper, reason) {
  console.log(`${helper.name} not built: ${reason}. ${helper.fallback}`);
}

function build(helper) {
  if (process.platform !== helper.platform) {
    skip(helper, `it is only used on ${platformNames[helper.platform]}`);
    return;
  }

  if (
    existsSync(helper.binary) &&
    statSync(helper.binary).mtimeMs >= newestSourceTime(helper.source)
  ) {
    return;
  }

  const version = helper.compiler === 'go' ? ['version'] : ['--version'];
  if (spawnSync(helper.compiler, version, { stdio: 'ignore' }).status !== 0) {
    skip(helper, installHints[helper.compiler]);
    return;
  }

  mkdirSync(dirname(helper.binary), { recursive: true });

  const compiled = compile(helper);
  if (compiled.status !== 0) {
    skip(helper, 'the compilation failed');
    return;
  }

  console.log(`Built the ${helper.name} at ${helper.binary}`);
}

// A missing helper never fails the app: each one has a fallback. The Windows
// helper is not mentioned elsewhere, where there is nothing to say about it.
helpers
  .filter((helper) => helper.platform !== 'win32' || process.platform === 'win32')
  .forEach(build);
