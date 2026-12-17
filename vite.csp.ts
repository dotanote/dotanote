import type { Plugin } from 'vite';

/**
 * Content Security Policy of the production page (web and desktop).
 *
 * The dev server is left without it: React Fast Refresh injects an inline
 * script. Every cloud provider the app calls must be listed in
 * `CLOUD_API_ORIGINS`; `src/test/csp.test.ts` fails when one is missing.
 */
export const CLOUD_API_ORIGINS = [
  'https://api.groq.com',
  'https://generativelanguage.googleapis.com',
  'https://api.anthropic.com',
  'https://openrouter.ai',
  'https://dashscope.aliyuncs.com',
];

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // Motion and React set inline styles on elements.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  `connect-src 'self' ${CLOUD_API_ORIGINS.join(' ')}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

/** Adds the policy as the first tag of `<head>` in production builds. */
export function contentSecurityPolicy(): Plugin {
  return {
    name: 'dotanote-content-security-policy',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}
