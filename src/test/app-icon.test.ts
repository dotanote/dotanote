import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { pixelAt, renderIcon } from '../../electron/assets/generate-app-icon.mjs';

const assets = resolve(__dirname, '../../electron/assets');
const SIZE = 1024;

describe('app icon', () => {
  it('draws the violet dot in the centre', () => {
    expect(pixelAt(512, 512, SIZE)).toEqual([0x7c, 0x3a, 0xed, 255]);
  });

  it('fills the tile with the website background', () => {
    expect(pixelAt(150, 512, SIZE)).toEqual([0xfd, 0xfd, 0xfc, 255]);
  });

  it('leaves the corner of the canvas transparent', () => {
    expect(pixelAt(0, 0, SIZE)[3]).toBe(0);
    expect(pixelAt(SIZE - 1, SIZE - 1, SIZE)[3]).toBe(0);
  });

  it('rounds the corners of the tile', () => {
    expect(pixelAt(105, 105, SIZE)[3]).toBeLessThan(255);
  });

  it('renders every size as a PNG of that size', () => {
    const png = renderIcon(32);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(32);
    expect(png.readUInt32BE(20)).toBe(32);
  });

  it('ships the generated files', () => {
    const icns = readFileSync(resolve(assets, 'icon.icns'));
    expect(icns.subarray(0, 4).toString()).toBe('icns');
    expect(readFileSync(resolve(assets, 'icon.png')).readUInt32BE(16)).toBe(SIZE);
    expect(existsSync(resolve(assets, 'icon.svg'))).toBe(true);
  });
});
