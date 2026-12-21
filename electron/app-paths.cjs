'use strict';

const path = require('node:path');

/**
 * Where the app's files live, in the repository and inside a packaged bundle.
 *
 * Code and the renderer sit next to the `electron` folder in both cases (inside
 * app.asar once packaged). Executables are the exception: they cannot run from
 * an archive, so a packaged app carries them in the bundle's Resources folder.
 */
function createAppPaths({ electronDir, isPackaged, resourcesPath, platform = process.platform }) {
  const projectRoot = path.resolve(electronDir, '..');
  const helperDir = isPackaged
    ? path.join(resourcesPath, 'native', 'bin')
    : path.join(electronDir, 'native', 'bin');

  return {
    projectRoot,
    // Windows will not run an executable without its extension.
    helperPath: (name) =>
      path.join(helperDir, platform === 'win32' && !name.endsWith('.exe') ? `${name}.exe` : name),
    // The web app's page. The desktop window loads its own small page instead.
    rendererIndex: path.join(projectRoot, 'dist', 'index.html'),
    desktopIndex: path.join(projectRoot, 'dist', 'desktop.html'),
    assetsDir: path.join(electronDir, 'assets'),
    appIcon: path.join(electronDir, 'assets', 'icon.png'),
    preload: path.join(electronDir, 'preload.cjs'),
    overlayPage: path.join(electronDir, 'overlay', 'overlay.html'),
    overlayPreload: path.join(electronDir, 'overlay', 'overlay-preload.cjs'),
    chooserPage: path.join(electronDir, 'overlay', 'chooser.html'),
    chooserPreload: path.join(electronDir, 'overlay', 'chooser-preload.cjs'),
    viteBin: path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js'),
  };
}

module.exports = { createAppPaths };
