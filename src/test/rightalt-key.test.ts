import { createRequire } from 'node:module';
import { describe, it, expect, vi } from 'vitest';

const require = createRequire(import.meta.url);

type ShortcutMode = 'auto' | 'hold' | 'toggle';

interface FnKeyModule {
  createFnTapDetector(onTap: () => void): { feed(event: string): void };
  createFnShortcutMachine(options: {
    getMode?: () => ShortcutMode;
    onStart?: () => void;
    onStop?: () => void;
    onCancel?: () => void;
  }): { feed(event: string): void; sync(recording: boolean): void; isRecording(): boolean };
  parseHelperLine(line: string): { type: string; trusted?: boolean } | null;
  describeFnFailure(reason: string, key?: string): string;
}

const fnKey = require('../../electron/fn-key.cjs') as FnKeyModule;

function machineFor(mode: ShortcutMode) {
  const calls: string[] = [];
  const machine = fnKey.createFnShortcutMachine({
    getMode: () => mode,
    onStart: () => calls.push('start'),
    onStop: () => calls.push('stop'),
    onCancel: () => calls.push('cancel'),
  });

  return { machine, calls };
}

describe('the right Alt helper output', () => {
  it('reads a tap line, and still the Fn lines', () => {
    expect(fnKey.parseHelperLine('tap')).toEqual({ type: 'tap' });
    expect(fnKey.parseHelperLine(' tap \r')).toEqual({ type: 'tap' });
    expect(fnKey.parseHelperLine('fn-down')).toEqual({ type: 'fn-down' });
    expect(fnKey.parseHelperLine('ready trusted=true')).toEqual({ type: 'ready', trusted: true });
    expect(fnKey.parseHelperLine('taps')).toBeNull();
  });

  it('reports a tap to the detector callback', () => {
    const onTap = vi.fn();
    const detector = fnKey.createFnTapDetector(onTap);

    detector.feed('tap');
    detector.feed('tap');

    expect(onTap).toHaveBeenCalledTimes(2);
  });
});

describe('a right Alt tap in the shortcut machine', () => {
  it.each(['auto', 'hold', 'toggle'] as const)(
    'starts on the first tap and stops on the next in %s mode',
    (mode) => {
      const { machine, calls } = machineFor(mode);

      machine.feed('tap');
      expect(calls).toEqual(['start']);
      expect(machine.isRecording()).toBe(true);

      machine.feed('tap');
      expect(calls).toEqual(['start', 'stop']);
      expect(machine.isRecording()).toBe(false);
    }
  );

  it('stops a recording that was started elsewhere', () => {
    const { machine, calls } = machineFor('auto');

    machine.sync(true);
    machine.feed('tap');

    expect(calls).toEqual(['stop']);
  });

  it('follows the recorder after a start that failed', () => {
    const { machine, calls } = machineFor('toggle');

    machine.feed('tap');
    machine.sync(false);
    machine.feed('tap');

    expect(calls).toEqual(['start', 'start']);
  });
});

describe('the failure descriptions for right Alt', () => {
  it('names right Alt and Go, not the Fn key', () => {
    expect(fnKey.describeFnFailure('missing', 'RightAlt')).toMatch(/Right Alt helper is not built/);
    expect(fnKey.describeFnFailure('missing', 'RightAlt')).toMatch(/Go/);
    expect(fnKey.describeFnFailure('failed', 'RightAlt')).toMatch(/Right Alt helper could not start/);
  });

  it('keeps the Fn descriptions', () => {
    expect(fnKey.describeFnFailure('missing')).toMatch(/Fn key helper is not built/);
    expect(fnKey.describeFnFailure('missing', 'Fn')).toBe(fnKey.describeFnFailure('missing'));
  });
});
