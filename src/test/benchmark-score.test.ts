import { describe, it, expect } from 'vitest';
import * as score from '../../tools/benchmark/score.mjs';

interface ScoreModule {
  normalizeText(text: string): string;
  wordErrorRate(reference: string, hypothesis: string): number;
  characterErrorRate(reference: string, hypothesis: string): number;
  editDistance(reference: readonly string[], hypothesis: readonly string[]): number;
  scoreClip(reference: string, hypothesis: string): ClipScore;
  aggregateScores(clips: readonly ClipScore[]): { wer: number; cer: number };
}

interface ClipScore {
  wer: number;
  cer: number;
  wordEdits: number;
  wordCount: number;
  characterEdits: number;
  characterCount: number;
}

const scoring = score as unknown as ScoreModule;

describe('normalizeText', () => {
  it('lowercases, strips punctuation and collapses whitespace', () => {
    expect(scoring.normalizeText('  Hello,   WORLD!  ')).toBe('hello world');
  });

  it('keeps accents and the inverted marks are treated as punctuation', () => {
    expect(scoring.normalizeText('¿Está listo, señor?')).toBe('está listo señor');
  });

  it('applies Unicode NFKC so composed and decomposed accents agree', () => {
    expect(scoring.normalizeText('é')).toBe(scoring.normalizeText('é'));
  });

  it('keeps digits and joins apostrophes and hyphens as separators', () => {
    expect(scoring.normalizeText("l'été 2024 -- c'est")).toBe('l été 2024 c est');
  });
});

describe('editDistance', () => {
  it('counts one substitution, insertion and deletion', () => {
    expect(scoring.editDistance(['a', 'b', 'c'], ['a', 'x', 'c'])).toBe(1);
    expect(scoring.editDistance(['a', 'b'], ['a', 'b', 'c'])).toBe(1);
    expect(scoring.editDistance(['a', 'b', 'c'], ['a', 'c'])).toBe(1);
  });
});

describe('wordErrorRate', () => {
  it('is 0 for identical strings', () => {
    expect(scoring.wordErrorRate('the cat sat', 'the cat sat')).toBe(0);
  });

  it('counts one substitution over the reference length', () => {
    expect(scoring.wordErrorRate('the cat sat', 'the dog sat')).toBeCloseTo(1 / 3);
  });

  it('counts one insertion', () => {
    expect(scoring.wordErrorRate('the cat sat', 'the big cat sat')).toBeCloseTo(1 / 3);
  });

  it('counts one deletion', () => {
    expect(scoring.wordErrorRate('the cat sat', 'the sat')).toBeCloseTo(1 / 3);
  });

  it('ignores punctuation and case', () => {
    expect(scoring.wordErrorRate('Hello, world!', 'hello world')).toBe(0);
  });

  it('counts a missing accent as an error', () => {
    expect(scoring.wordErrorRate('ya está listo', 'ya esta listo')).toBeCloseTo(1 / 3);
  });

  it('is 1 for an empty hypothesis', () => {
    expect(scoring.wordErrorRate('the cat sat', '')).toBe(1);
  });

  it('is 0 when both sides are empty and 1 when only the reference is', () => {
    expect(scoring.wordErrorRate('', '')).toBe(0);
    expect(scoring.wordErrorRate('', 'noise')).toBe(1);
  });

  it('can exceed 1 when the hypothesis has many insertions', () => {
    expect(scoring.wordErrorRate('a', 'a b c')).toBe(2);
  });
});

describe('characterErrorRate', () => {
  it('is 0 for identical strings', () => {
    expect(scoring.characterErrorRate('hola mundo', 'hola mundo')).toBe(0);
  });

  it('counts one character substitution over the reference length', () => {
    expect(scoring.characterErrorRate('gato', 'pato')).toBeCloseTo(1 / 4);
  });

  it('counts the space between words as a character', () => {
    expect(scoring.characterErrorRate('a b', 'ab')).toBeCloseTo(1 / 3);
  });

  it('counts a missing accent as an error', () => {
    expect(scoring.characterErrorRate('está', 'esta')).toBeCloseTo(1 / 4);
  });

  it('ignores punctuation and case', () => {
    expect(scoring.characterErrorRate('Hola, Mundo.', 'hola mundo')).toBe(0);
  });

  it('is 1 for an empty hypothesis', () => {
    expect(scoring.characterErrorRate('hola', '')).toBe(1);
  });
});

describe('scoreClip and aggregateScores', () => {
  it('reports the edits and the counts behind each rate', () => {
    expect(scoring.scoreClip('the cat sat', 'the dog sat')).toEqual({
      wer: 1 / 3,
      cer: 3 / 11,
      wordEdits: 1,
      wordCount: 3,
      characterEdits: 3,
      characterCount: 11,
    });
  });

  it('weights clips by their length instead of averaging their rates', () => {
    const short = scoring.scoreClip('a', 'b');
    const long = scoring.scoreClip('one two three four five six seven eight nine ten', 'one two three four five six seven eight nine ten');

    expect(scoring.aggregateScores([short, long]).wer).toBeCloseTo(1 / 11);
  });

  it('is 0 for no clips', () => {
    expect(scoring.aggregateScores([])).toEqual({ wer: 0, cer: 0 });
  });
});
