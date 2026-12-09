import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const nativeDir = dirname(fileURLToPath(import.meta.url));
const source = join(nativeDir, 'fn-key-monitor.swift');
const binary = join(nativeDir, 'bin', 'fn-key-monitor');

function skip(reason) {
  console.log(`Fn key helper not built: ${reason}. Dictation will use Cmd + Shift + Space.`);
  process.exit(0);
}

if (process.platform !== 'darwin') {
  skip('it is only used on macOS');
}

if (existsSync(binary) && statSync(binary).mtimeMs >= statSync(source).mtimeMs) {
  process.exit(0);
}

if (spawnSync('swiftc', ['--version'], { stdio: 'ignore' }).status !== 0) {
  skip('swiftc was not found (install the Xcode Command Line Tools with xcode-select --install)');
}

mkdirSync(dirname(binary), { recursive: true });

const compiled = spawnSync('swiftc', ['-O', '-o', binary, source], { stdio: 'inherit' });
if (compiled.status !== 0) {
  skip('the compilation failed');
}

console.log(`Built the Fn key helper at ${binary}`);
