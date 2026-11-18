import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { IndexHtmlTransformHook, Plugin } from 'vite';

import { CLOUD_API_ORIGINS, CONTENT_SECURITY_POLICY, contentSecurityPolicy } from '../../vite.csp';

function directive(name: string): string[] {
  const entry = CONTENT_SECURITY_POLICY.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `));
  return entry ? entry.split(/\s+/).slice(1) : [];
}

function transform(plugin: Plugin): IndexHtmlTransformHook {
  const hook = plugin.transformIndexHtml;
  if (typeof hook === 'function') return hook;
  if (hook && typeof hook === 'object' && 'handler' in hook) return hook.handler;
  throw new Error('the plugin does not transform index.html');
}

describe('content security policy', () => {
  it('runs only the bundled scripts', () => {
    expect(directive('script-src')).toEqual(["'self'"]);
    expect(CONTENT_SECURITY_POLICY).not.toContain('unsafe-eval');
    expect(directive('object-src')).toEqual(["'none'"]);
    expect(directive('base-uri')).toEqual(["'none'"]);
  });

  it('reaches only the cloud providers the app calls', () => {
    expect(directive('connect-src')).toEqual(["'self'", ...CLOUD_API_ORIGINS]);
  });

  it('allows every host a cloud provider calls', () => {
    const providers = join(__dirname, '..', 'services', 'providers');
    const origins = new Set<string>();
    for (const file of readdirSync(providers)) {
      const source = readFileSync(join(providers, file), 'utf8');
      for (const match of source.matchAll(/fetch\(\s*['`](https:\/\/[^/'`]+)/g)) {
        origins.add(match[1]);
      }
    }
    // Gemini goes through the @google/genai SDK instead of a fetch call.
    origins.add('https://generativelanguage.googleapis.com');

    expect([...origins].sort()).toEqual([...CLOUD_API_ORIGINS].sort());
  });

  it('loads no image from another site, which the policy would block', () => {
    const remoteImages: string[] = [];
    const visit = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'test') visit(path);
        } else if (entry.name.endsWith('.tsx')) {
          const source = readFileSync(path, 'utf8');
          for (const match of source.matchAll(/src=["'{`]+(https?:\/\/[^"'`]+)/g)) {
            remoteImages.push(`${entry.name}: ${match[1]}`);
          }
        }
      }
    };
    visit(join(__dirname, '..'));

    expect(directive('img-src')).not.toContain('https:');
    expect(remoteImages).toEqual([]);
  });

  it('is added to the page only by production builds', async () => {
    const plugin = contentSecurityPolicy();

    expect(plugin.apply).toBe('build');
    const htmlContext = {} as Parameters<IndexHtmlTransformHook>[1];
    const tags: unknown = await transform(plugin).call(undefined, '<html></html>', htmlContext);
    expect(tags).toEqual([
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
        injectTo: 'head-prepend',
      },
    ]);
  });
});
