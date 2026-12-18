// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import viteConfig from '../../vite.config';

const root = join(__dirname, '..', '..');

describe('build pages', () => {
  const config = viteConfig({ command: 'build', mode: 'production' }) as unknown as {
    plugins: ({ name?: string } | { name?: string }[])[];
    build: { rollupOptions: { input: Record<string, string> } };
  };

  it('builds the web page and the desktop window page', () => {
    const pages = Object.values(config.build.rollupOptions.input).map((file) =>
      file.split('/').pop()
    );

    expect(pages.sort()).toEqual(['desktop.html', 'index.html']);
  });

  it('adds the content security policy to every page of the build', () => {
    expect(
      config.plugins.flat().some((plugin) => plugin.name === 'dotanote-content-security-policy')
    ).toBe(true);
  });

  it('loads the desktop window entry from its own page', () => {
    expect(readFileSync(join(root, 'desktop.html'), 'utf8')).toContain('/src/desktop/main.tsx');
    expect(readFileSync(join(root, 'index.html'), 'utf8')).toContain('/src/main.tsx');
  });
});
