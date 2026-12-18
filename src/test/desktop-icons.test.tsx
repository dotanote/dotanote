import { render } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { MagicFormatIcon } from '../desktop/icons/MagicFormatIcon';

const desktopDir = join(__dirname, '..', 'desktop');

function sources(dir: string): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.tsx?$/.test(entry.name) ? [{ file, text: readFileSync(file, 'utf8') }] : [];
  });
}

describe('Magic Format icon', () => {
  it('draws the large star and the small star on the right, and no circle', () => {
    const { container } = render(<MagicFormatIcon />);
    const svg = container.querySelector('svg');

    expect(svg).not.toBeNull();
    expect(svg?.querySelectorAll('circle')).toHaveLength(0);
    // One four-point star, and the small one made of a vertical and a horizontal stroke.
    expect(svg?.querySelectorAll('path')).toHaveLength(3);
    const small = [...(svg?.querySelectorAll('path') ?? [])].map((path) => path.getAttribute('d'));
    expect(small).toContain('M20 2v4');
    expect(small).toContain('M22 4h-4');
  });

  it('keeps every part of the drawing away from the bottom left corner', () => {
    const { container } = render(<MagicFormatIcon />);
    const svg = container.querySelector('svg');

    // The circle that Sparkles has sat at (4, 20); nothing else lives below 15 on the left.
    expect(svg?.innerHTML).not.toMatch(/cx="4"|cy="20"/);
  });

  it('takes the same props as a Lucide icon', () => {
    const { container } = render(
      <MagicFormatIcon size={14} className="text-accent" strokeWidth={1.5} aria-label="Magic" />
    );
    const svg = container.querySelector('svg');

    expect(svg).toHaveAttribute('width', '14');
    expect(svg).toHaveAttribute('height', '14');
    expect(svg).toHaveAttribute('stroke-width', '1.5');
    expect(svg).toHaveAttribute('viewBox', '0 0 24 24');
    expect(svg).toHaveAttribute('stroke', 'currentColor');
    expect(svg).toHaveAttribute('aria-label', 'Magic');
    expect(svg?.getAttribute('class')).toContain('text-accent');
    expect(svg?.getAttribute('class')).toContain('lucide');
  });

  it('is decorative by default and 24 px wide', () => {
    const { container } = render(<MagicFormatIcon />);
    const svg = container.querySelector('svg');

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '24');
  });

  it('replaces Sparkles in the desktop window', () => {
    for (const { file, text } of sources(desktopDir)) {
      expect(text, file).not.toMatch(/\bSparkles\b/);
    }
  });
});

describe('thin icons', () => {
  const css = readFileSync(join(desktopDir, 'desktop.css'), 'utf8');

  it('draws every icon of the window with a 1 unit line', () => {
    expect(css).toMatch(/svg\.lucide\s*\{[^}]*stroke-width:\s*1;/);
  });

  it('uses a slightly heavier line for the small 14 px icons', () => {
    expect(css).toMatch(/svg\.lucide\[width='14'\]\s*\{[^}]*stroke-width:\s*1\.25;/);
  });

  it('gives no icon of the window a stroke width of its own', () => {
    // The Magic Format icon is the one place that declares the prop it shares with Lucide.
    for (const { file, text } of sources(desktopDir).filter(({ file }) => !file.includes('icons'))) {
      expect(text, file).not.toMatch(/strokeWidth/);
    }
  });
});
