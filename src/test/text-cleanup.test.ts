import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);

interface CleanupModule {
  removeFillerWords(text: string): string;
  applyCustomWords(text: string, entries: string[]): string;
  normalizeCustomWords(entries: unknown): string[];
  parseCustomWord(
    entry: unknown
  ): { type: 'replace'; from: string; to: string } | { type: 'word'; word: string } | null;
  cleanTranscript(text: string, options?: { removeFillers?: boolean; customWords?: string[] }): string;
}

const cleanup = require('../../electron/text-cleanup.cjs') as CleanupModule;

describe('removing filler words', () => {
  it.each([
    ['Eh, hola, mmm, creo que vamos', 'Hola creo que vamos'],
    ['Yo, eh, creo que sí.', 'Yo creo que sí.'],
    ['Entonces ehm necesito ayuda', 'Entonces necesito ayuda'],
    ['Hmm, no sé qué decir', 'No sé qué decir'],
    ['I was, uh, going to the store', 'I was going to the store'],
    ['Um, so the plan is simple', 'So the plan is simple'],
    ['It works, um.', 'It works.'],
    ['Um. Hello there.', 'Hello there.'],
    ['Well uhm I think umm so', 'Well I think so'],
    ['Ah, that makes sense', 'That makes sense'],
    ['Ehhh bueno', 'Bueno'],
    ['¿Eh, qué pasó?', '¿Qué pasó?'],
    ['Um... I think so', 'I think so'],
  ])('cleans %j', (input, expected) => {
    expect(cleanup.removeFillerWords(input)).toBe(expected);
  });

  it.each([
    'Este es el plan, pues vamos a empezar',
    'I like it, like really like it',
    'The umbrella is by the hum of the heater',
    'Como esto, em... no',
    "Give 'em a minute",
    'An uh-huh from the crowd',
    'Ohm and ahead and mummy',
  ])('leaves the real words of %j alone', (input) => {
    const cleaned = cleanup.removeFillerWords(input);
    for (const word of ['Este', 'pues', 'like', 'umbrella', 'hum', "'em", 'uh-huh', 'Ohm', 'ahead', 'mummy']) {
      if (input.includes(word)) expect(cleaned).toContain(word);
    }
  });

  it('collapses repeated short words and letter stutters', () => {
    expect(cleanup.removeFillerWords('I I think we we should go')).toBe('I think we should go');
    expect(cleanup.removeFillerWords('Yo yo creo que que sí')).toBe('Yo creo que sí');
    expect(cleanup.removeFillerWords('It was w-w-wonderful')).toBe('It was wonderful');
  });

  it('keeps legitimate repetition that is not a stutter', () => {
    expect(cleanup.removeFillerWords('It was very very good')).toBe('It was very very good');
    expect(cleanup.removeFillerWords('No, no, no, stop')).toBe('No, no, no, stop');
    expect(cleanup.removeFillerWords('We re-read the re-release notes')).toBe(
      'We re-read the re-release notes'
    );
  });

  it.each([
    'He had had enough',
    'muy muy bien',
    'bye bye',
    'no no no',
    'Ana Ana',
    'ha ha ha',
  ])('keeps the repeated words of %j', (input) => {
    expect(cleanup.removeFillerWords(input)).toBe(input);
  });

  it('collapses stutters of Spanish function words', () => {
    expect(cleanup.removeFillerWords('El el perro de de Ana y y yo')).toBe('El perro de Ana y yo');
    expect(cleanup.removeFillerWords('Voy a a la la casa')).toBe('Voy a la casa');
  });

  it('keeps one pause mark when a filler sat between two', () => {
    expect(cleanup.removeFillerWords('Hola, eh, ¿qué tal?')).toBe('Hola, ¿qué tal?');
    expect(cleanup.removeFillerWords('Bueno, eh, ¡vamos!')).toBe('Bueno, ¡vamos!');
    expect(cleanup.removeFillerWords('Yo, eh, creo que sí.')).toBe('Yo creo que sí.');
  });

  it('keeps punctuation tidy and the text unchanged when there is nothing to remove', () => {
    expect(cleanup.removeFillerWords('Hola, ¿cómo estás? Bien.')).toBe('Hola, ¿cómo estás? Bien.');
    expect(cleanup.removeFillerWords('First. Eh, second. Third')).toBe('First. Second. Third');
  });

  it('returns an empty string when only fillers were said', () => {
    expect(cleanup.removeFillerWords('Um, eh, mmm.')).toBe('');
    expect(cleanup.removeFillerWords('')).toBe('');
  });
});

describe('parsing custom words', () => {
  it('reads a plain word and a replacement', () => {
    expect(cleanup.parseCustomWord('  Kubernetes ')).toEqual({ type: 'word', word: 'Kubernetes' });
    expect(cleanup.parseCustomWord('dota note -> dotanote')).toEqual({
      type: 'replace',
      from: 'dota note',
      to: 'dotanote',
    });
  });

  it('ignores entries that say nothing', () => {
    expect(cleanup.parseCustomWord('')).toBeNull();
    expect(cleanup.parseCustomWord('   ')).toBeNull();
    expect(cleanup.parseCustomWord('-> right')).toBeNull();
    expect(cleanup.parseCustomWord('wrong ->')).toBeNull();
    expect(cleanup.parseCustomWord(42)).toBeNull();
  });

  it('normalizes a list: trims, drops empty and repeated entries, rejects non-arrays', () => {
    expect(cleanup.normalizeCustomWords([' Parakeet ', 'parakeet', '', 'a->b', 7])).toEqual([
      'Parakeet',
      'a -> b',
    ]);
    expect(cleanup.normalizeCustomWords('Parakeet')).toEqual([]);
  });

  it('refuses entries that are too long and lists that are too big', () => {
    expect(cleanup.normalizeCustomWords(['x'.repeat(81)])).toEqual([]);
    const many = Array.from({ length: 300 }, (_, index) => `word${index}`);
    expect(cleanup.normalizeCustomWords(many)).toHaveLength(200);
  });
});

describe('applying custom words', () => {
  it('fixes the casing of a plain word, whole word and case-insensitive', () => {
    expect(cleanup.applyCustomWords('we use kubernetes and KUBERNETES', ['Kubernetes'])).toBe(
      'we use Kubernetes and Kubernetes'
    );
    expect(cleanup.applyCustomWords('Usamos parakeet hoy.', ['Parakeet'])).toBe(
      'Usamos Parakeet hoy.'
    );
  });

  it('fixes near spellings of longer words', () => {
    expect(cleanup.applyCustomWords('deploy to kubernets now', ['Kubernetes'])).toBe(
      'deploy to Kubernetes now'
    );
    expect(cleanup.applyCustomWords('el paraket es rápido', ['Parakeet'])).toBe(
      'el Parakeet es rápido'
    );
  });

  it('joins a name the recognizer split in two', () => {
    expect(cleanup.applyCustomWords('open dota note please', ['dotanote'])).toBe(
      'open dotanote please'
    );
  });

  it('keeps the possessive and the punctuation around the word', () => {
    expect(cleanup.applyCustomWords("parakeet's speed, kubernetes.", ['Parakeet', 'Kubernetes'])).toBe(
      "Parakeet's speed, Kubernetes."
    );
  });

  it('does not rewrite short words or longer real words', () => {
    expect(cleanup.applyCustomWords('he said hello to the whispers', ['Hola', 'Whisper'])).toBe(
      'he said hello to the whispers'
    );
    expect(cleanup.applyCustomWords('the cat sat', ['Cap'])).toBe('the cat sat');
  });

  it('applies wrong -> right replacements on whole words, ignoring case', () => {
    expect(cleanup.applyCustomWords('Dota Note y dota note', ['dota note -> dotanote'])).toBe(
      'dotanote y dotanote'
    );
    expect(cleanup.applyCustomWords('el catalan es', ['catalan -> català'])).toBe('el català es');
    expect(cleanup.applyCustomWords('scatalan stays', ['catalan -> català'])).toBe('scatalan stays');
  });

  it('inserts the replacement literally, even with special characters', () => {
    expect(cleanup.applyCustomWords('price is cash', ['cash -> $&$1'])).toBe('price is $&$1');
  });

  it('leaves text alone with no entries', () => {
    expect(cleanup.applyCustomWords('nothing to do', [])).toBe('nothing to do');
    expect(cleanup.applyCustomWords('', ['Kubernetes'])).toBe('');
  });
});

describe('cleaning a transcript', () => {
  it('applies fillers first and custom words after', () => {
    expect(
      cleanup.cleanTranscript('Eh, usamos kubernets en dota note', {
        removeFillers: true,
        customWords: ['Kubernetes', 'dota note -> dotanote'],
      })
    ).toBe('Usamos Kubernetes en dotanote');
  });

  it('does nothing without options', () => {
    expect(cleanup.cleanTranscript('Eh, hola')).toBe('Eh, hola');
  });
});
