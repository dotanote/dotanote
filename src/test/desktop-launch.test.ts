import { describe, expect, it } from 'vitest';

import { appBundleOf, launchCommand } from '../../electron/launch.mjs';

const binary = '/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron';

describe('desktop launcher', () => {
  it('finds the Electron.app bundle of the binary', () => {
    expect(appBundleOf(binary)).toBe('/repo/node_modules/electron/dist/Electron.app');
  });

  it('opens the bundle through LaunchServices on macOS so it answers for its own permissions', () => {
    expect(
      launchCommand({
        platform: 'darwin',
        electronBinary: binary,
        mainScript: '/repo/electron/main.cjs',
        appArgs: ['--dev'],
        ttyPath: '/dev/ttys003',
      })
    ).toEqual({
      command: 'open',
      args: [
        '-W',
        '-n',
        '--stdout',
        '/dev/ttys003',
        '--stderr',
        '/dev/ttys003',
        '/repo/node_modules/electron/dist/Electron.app',
        '--args',
        '/repo/electron/main.cjs',
        '--dev',
      ],
    });
  });

  it('leaves the logs out when there is no terminal', () => {
    const { args } = launchCommand({
      platform: 'darwin',
      electronBinary: binary,
      mainScript: '/repo/electron/main.cjs',
    });
    expect(args).not.toContain('--stdout');
  });

  it('spawns Electron directly on other platforms', () => {
    expect(
      launchCommand({ platform: 'win32', electronBinary: 'electron.exe', mainScript: 'main.cjs' })
    ).toEqual({ command: 'electron.exe', args: ['main.cjs'] });
  });
});
