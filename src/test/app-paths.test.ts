import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

interface AppPaths {
  projectRoot: string;
  helperPath: (name: string) => string;
  rendererIndex: string;
  desktopIndex: string;
  assetsDir: string;
  appIcon: string;
  preload: string;
  overlayPage: string;
  overlayPreload: string;
  chooserPage: string;
  chooserPreload: string;
  viteBin: string;
}

const { createAppPaths } = createRequire(import.meta.url)('../../electron/app-paths.cjs') as {
  createAppPaths: (options: {
    electronDir: string;
    isPackaged: boolean;
    resourcesPath: string;
    platform?: string;
  }) => AppPaths;
};

describe('app paths', () => {
  describe('from the repository', () => {
    const paths = createAppPaths({
      electronDir: '/repo/electron',
      isPackaged: false,
      resourcesPath: '/Applications/Electron.app/Contents/Resources',
    });

    it('keeps the helpers next to the code', () => {
      expect(paths.helperPath('fn-key-monitor')).toBe('/repo/electron/native/bin/fn-key-monitor');
      expect(paths.helperPath('pasteboard-helper')).toBe(
        '/repo/electron/native/bin/pasteboard-helper'
      );
    });

    it('finds the renderer, the tray icons and the preload script', () => {
      expect(paths.projectRoot).toBe('/repo');
      expect(paths.rendererIndex).toBe('/repo/dist/index.html');
      expect(paths.desktopIndex).toBe('/repo/dist/desktop.html');
      expect(paths.assetsDir).toBe('/repo/electron/assets');
      expect(paths.appIcon).toBe('/repo/electron/assets/icon.png');
      expect(paths.preload).toBe('/repo/electron/preload.cjs');
      expect(paths.overlayPage).toBe('/repo/electron/overlay/overlay.html');
      expect(paths.overlayPreload).toBe('/repo/electron/overlay/overlay-preload.cjs');
      expect(paths.chooserPage).toBe('/repo/electron/overlay/chooser.html');
      expect(paths.chooserPreload).toBe('/repo/electron/overlay/chooser-preload.cjs');
      expect(paths.viteBin).toBe('/repo/node_modules/vite/bin/vite.js');
    });
  });

  describe('from a packaged app', () => {
    const resourcesPath = '/Users/me/Applications/dotanote.app/Contents/Resources';
    const paths = createAppPaths({
      electronDir: `${resourcesPath}/app.asar/electron`,
      isPackaged: true,
      resourcesPath,
    });

    it('runs the helpers from Resources, outside the archive', () => {
      expect(paths.helperPath('fn-key-monitor')).toBe(`${resourcesPath}/native/bin/fn-key-monitor`);
      expect(paths.helperPath('pasteboard-helper')).toBe(
        `${resourcesPath}/native/bin/pasteboard-helper`
      );
    });

    it('reads the renderer, the tray icons and the preload script from the archive', () => {
      expect(paths.rendererIndex).toBe(`${resourcesPath}/app.asar/dist/index.html`);
      expect(paths.desktopIndex).toBe(`${resourcesPath}/app.asar/dist/desktop.html`);
      expect(paths.assetsDir).toBe(`${resourcesPath}/app.asar/electron/assets`);
      expect(paths.preload).toBe(`${resourcesPath}/app.asar/electron/preload.cjs`);
      expect(paths.overlayPage).toBe(`${resourcesPath}/app.asar/electron/overlay/overlay.html`);
      expect(paths.overlayPreload).toBe(
        `${resourcesPath}/app.asar/electron/overlay/overlay-preload.cjs`
      );
      expect(paths.chooserPage).toBe(`${resourcesPath}/app.asar/electron/overlay/chooser.html`);
      expect(paths.chooserPreload).toBe(
        `${resourcesPath}/app.asar/electron/overlay/chooser-preload.cjs`
      );
    });
  });

  describe('on Windows', () => {
    it('gives the helpers the .exe extension, from the repository and packaged', () => {
      const local = createAppPaths({
        electronDir: 'C:\\repo\\electron',
        isPackaged: false,
        resourcesPath: 'C:\\app\\resources',
        platform: 'win32',
      });
      const packaged = createAppPaths({
        electronDir: '/app/resources/app.asar/electron',
        isPackaged: true,
        resourcesPath: '/app/resources',
        platform: 'win32',
      });

      expect(local.helperPath('rightalt-monitor')).toMatch(/rightalt-monitor\.exe$/);
      expect(packaged.helperPath('rightalt-monitor')).toBe(
        '/app/resources/native/bin/rightalt-monitor.exe'
      );
    });

    it('does not add the extension twice', () => {
      const paths = createAppPaths({
        electronDir: '/repo/electron',
        isPackaged: false,
        resourcesPath: '/r',
        platform: 'win32',
      });

      expect(paths.helperPath('rightalt-monitor.exe')).toBe(
        '/repo/electron/native/bin/rightalt-monitor.exe'
      );
    });
  });

  it.each(['darwin', 'linux'])('leaves the helper names alone on %s', (platform) => {
    const paths = createAppPaths({
      electronDir: '/repo/electron',
      isPackaged: false,
      resourcesPath: '/r',
      platform,
    });

    expect(paths.helperPath('fn-key-monitor')).toBe('/repo/electron/native/bin/fn-key-monitor');
  });
});
