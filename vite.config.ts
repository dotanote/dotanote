/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

import { contentSecurityPolicy } from './vite.csp';

export default defineConfig(({ mode }) => {
  if (mode === 'test') {
    // Simulate a machine that still exports bundled API keys. The app must
    // ignore them and use only the keys entered in Settings (task 1.5 / S8).
    // Vite snapshots the environment into `import.meta.env` when the process
    // starts, so these are the values the modules under test can actually see.
    // They are fake on purpose: no test may reach a real provider.
    process.env.VITE_GEMINI_API_KEY = 'FAKEKEY_TEST_GEMINI';
    process.env.VITE_GROQ_API_KEY = 'FAKEKEY_TEST_GROQ';
  }

  return {
    plugins: [react(), tailwindcss(), contentSecurityPolicy()],
    // Relative asset URLs let the Electron production build load the same
    // `dist/` folder from disk (file://) without changing the web build.
    base: './',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: './src/test/setup.ts',
    },
    build: {
      rollupOptions: {
        // The web app and the small window of the desktop app are separate pages.
        input: {
          main: path.resolve(__dirname, 'index.html'),
          desktop: path.resolve(__dirname, 'desktop.html'),
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
