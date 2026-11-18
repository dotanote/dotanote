import { describe, it, expect } from 'vitest';

import { rmsLevel, speechThreshold } from '../lib/voice-detection';

describe('voice detection threshold', () => {
  it('needs a lower level as sensitivity rises', () => {
    expect(speechThreshold(0)).toBeCloseTo(0.052);
    expect(speechThreshold(50)).toBeCloseTo(0.0145);
    expect(speechThreshold(100)).toBeCloseTo(0.002);
    expect(speechThreshold(80)).toBeLessThan(speechThreshold(20));
  });

  it('clamps values outside 0..100', () => {
    expect(speechThreshold(-10)).toBe(speechThreshold(0));
    expect(speechThreshold(150)).toBe(speechThreshold(100));
  });
});

describe('input level', () => {
  it('is the root mean square of the samples', () => {
    expect(rmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5);
    expect(rmsLevel(new Float32Array([]))).toBe(0);
  });
});
