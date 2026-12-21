import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { describe, it, expect, vi, afterEach } from 'vitest';

const require = createRequire(import.meta.url);

type HelperEvent = { type: 'fn-down' | 'fn-up' | 'key' | 'other-modifier' } | {
  type: 'ready';
  trusted: boolean;
};

type StartResult = { ok: true } | { ok: false; reason: 'missing' | 'accessibility' | 'failed' };

interface FakeChild extends EventEmitter {
  stdout: EventEmitter;
  kill: ReturnType<typeof vi.fn>;
}

interface FnKeyModule {
  createFnTapDetector(onTap: () => void): { feed(event: string): void };
  parseHelperLine(line: string): HelperEvent | null;
  describeFnFailure(reason: string): string;
  createFnKeyMonitor(options: {
    spawn: (...args: unknown[]) => FakeChild;
    binaryPath: string;
    exists?: (path: string) => boolean;
    onTap?: () => void;
    onEvent?: (event: string) => void;
    onExit?: (reason: string) => void;
    startTimeoutMs?: number;
  }): {
    start(): Promise<StartResult>;
    stop(): void;
    isRunning(): boolean;
  };
}

const fnKey = require('../../electron/fn-key.cjs') as FnKeyModule;

function feedAll(detector: { feed(event: string): void }, events: string[]) {
  for (const event of events) detector.feed(event);
}

describe('the Fn tap detector', () => {
  it('reports a tap when Fn goes down and up on its own', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'fn-up']);

    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('reports no tap until Fn is released', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down']);

    expect(onTap).not.toHaveBeenCalled();
  });

  it('reports every tap of a sequence', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'fn-up', 'fn-down', 'fn-up']);

    expect(onTap).toHaveBeenCalledTimes(2);
  });

  it('ignores Fn used as a modifier of a key', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'key', 'fn-up']);

    expect(onTap).not.toHaveBeenCalled();
  });

  it('ignores Fn held with another modifier', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'other-modifier', 'fn-up']);

    expect(onTap).not.toHaveBeenCalled();
  });

  it('ignores Fn when several keys were pressed while it was held', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'key', 'key', 'other-modifier', 'fn-up']);

    expect(onTap).not.toHaveBeenCalled();
  });

  it('counts a clean tap after a used one', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), [
      'fn-down',
      'key',
      'fn-up',
      'fn-down',
      'fn-up',
    ]);

    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('does not let a key released before Fn spoil the tap', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['key', 'fn-down', 'fn-up']);

    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('does not let a key pressed after the release count against the next tap', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'fn-up', 'key', 'fn-down', 'fn-up']);

    expect(onTap).toHaveBeenCalledTimes(2);
  });

  it('ignores a release that has no press', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-up', 'fn-up']);

    expect(onTap).not.toHaveBeenCalled();
  });

  it('treats a repeated press as the same tap', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'fn-down', 'fn-up']);

    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('does not tap again on a second release', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'fn-up', 'fn-up']);

    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('ignores events it does not know', () => {
    const onTap = vi.fn();
    feedAll(fnKey.createFnTapDetector(onTap), ['fn-down', 'whatever', '', 'fn-up']);

    expect(onTap).toHaveBeenCalledTimes(1);
  });
});

describe('the helper output', () => {
  it.each(['fn-down', 'fn-up', 'key', 'other-modifier'] as const)('parses %s', (type) => {
    expect(fnKey.parseHelperLine(type)).toEqual({ type });
  });

  it('parses the ready line with the trust flag', () => {
    expect(fnKey.parseHelperLine('ready trusted=true')).toEqual({ type: 'ready', trusted: true });
    expect(fnKey.parseHelperLine('ready trusted=false')).toEqual({
      type: 'ready',
      trusted: false,
    });
  });

  it('tolerates surrounding whitespace and a carriage return', () => {
    expect(fnKey.parseHelperLine('  fn-down\r')).toEqual({ type: 'fn-down' });
  });

  it.each([[''], ['hello'], ['ready'], ['ready trusted=maybe'], ['FN-DOWN']])(
    'returns null for %j',
    (line) => {
      expect(fnKey.parseHelperLine(line)).toBeNull();
    }
  );
});

describe('the failure descriptions', () => {
  it('names each reason in words the user can act on', () => {
    expect(fnKey.describeFnFailure('missing')).toMatch(/not built/i);
    expect(fnKey.describeFnFailure('accessibility')).toMatch(/Accessibility/);
    expect(fnKey.describeFnFailure('failed')).toMatch(/could not start/i);
  });
});

function createFakeChild(): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stdout = new EventEmitter();
  child.kill = vi.fn(() => {
    child.emit('exit', null, 'SIGTERM');
    return true;
  });
  return child;
}

function createMonitor(overrides: Partial<Parameters<FnKeyModule['createFnKeyMonitor']>[0]> = {}) {
  const child = createFakeChild();
  const spawn = vi.fn(() => child);
  const onTap = vi.fn();
  const onExit = vi.fn();
  const monitor = fnKey.createFnKeyMonitor({
    spawn,
    binaryPath: '/app/native/bin/fn-key-monitor',
    exists: () => true,
    onTap,
    onExit,
    ...overrides,
  });

  return { child, spawn, onTap, onExit, monitor };
}

function emitLines(child: FakeChild, text: string) {
  child.stdout.emit('data', Buffer.from(text));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the Fn key monitor', () => {
  it('spawns the helper with piped stdin so it exits when the app dies', async () => {
    const { child, spawn, monitor } = createMonitor();

    const started = monitor.start();
    emitLines(child, 'ready trusted=true\n');
    await started;

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledWith('/app/native/bin/fn-key-monitor', [], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
  });

  it('starts once the helper says it is trusted', async () => {
    const { child, monitor } = createMonitor();

    const started = monitor.start();
    expect(monitor.isRunning()).toBe(false);
    emitLines(child, 'ready trusted=true\n');

    expect(await started).toEqual({ ok: true });
    expect(monitor.isRunning()).toBe(true);
  });

  it('turns Fn taps into onTap calls, across chunk boundaries', async () => {
    const { child, onTap, monitor } = createMonitor();
    const started = monitor.start();
    emitLines(child, 'ready trusted=true\nfn-do');
    await started;

    emitLines(child, 'wn\nfn-up\nfn-down\nkey\nfn-up\n');
    expect(onTap).toHaveBeenCalledTimes(1);

    emitLines(child, 'fn-down\nfn-up\n');
    expect(onTap).toHaveBeenCalledTimes(2);
  });

  it('forwards every helper event to onEvent once it is ready, and none before', async () => {
    const onEvent = vi.fn();
    const { child, monitor } = createMonitor({ onEvent });
    const started = monitor.start();
    emitLines(child, 'fn-down\nready trusted=true\n');
    await started;

    emitLines(child, 'fn-down\nkey\nother-modifier\nfn-up\nnoise\n');

    expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
      'fn-down',
      'key',
      'other-modifier',
      'fn-up',
    ]);
  });

  it('works without an onTap callback', async () => {
    const { child, monitor } = createMonitor({ onTap: undefined });
    const started = monitor.start();
    emitLines(child, 'ready trusted=true\n');
    await started;

    expect(() => emitLines(child, 'fn-down\nfn-up\n')).not.toThrow();
  });

  it('ignores Fn used with another key', async () => {
    const { child, onTap, monitor } = createMonitor();
    const started = monitor.start();
    emitLines(child, 'ready trusted=true\n');
    await started;

    emitLines(child, 'fn-down\nother-modifier\nfn-up\n');

    expect(onTap).not.toHaveBeenCalled();
  });

  it('reports a missing helper without spawning anything', async () => {
    const { spawn, monitor } = createMonitor({ exists: () => false });

    expect(await monitor.start()).toEqual({ ok: false, reason: 'missing' });
    expect(spawn).not.toHaveBeenCalled();
    expect(monitor.isRunning()).toBe(false);
  });

  it('reports missing Accessibility and stops the helper', async () => {
    const { child, onExit, monitor } = createMonitor();

    const started = monitor.start();
    emitLines(child, 'ready trusted=false\n');

    expect(await started).toEqual({ ok: false, reason: 'accessibility' });
    expect(child.kill).toHaveBeenCalledTimes(1);
    expect(monitor.isRunning()).toBe(false);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('reports a helper that exits before it is ready', async () => {
    const { child, onExit, monitor } = createMonitor();

    const started = monitor.start();
    child.emit('exit', 1, null);

    expect(await started).toEqual({ ok: false, reason: 'failed' });
    expect(monitor.isRunning()).toBe(false);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('reports a helper that cannot be spawned', async () => {
    const { child, monitor } = createMonitor();

    const started = monitor.start();
    child.emit('error', new Error('spawn EACCES'));

    expect(await started).toEqual({ ok: false, reason: 'failed' });
    expect(monitor.isRunning()).toBe(false);
  });

  it('reports a spawn that throws', async () => {
    const { monitor } = createMonitor({
      spawn: () => {
        throw new Error('boom');
      },
    });

    expect(await monitor.start()).toEqual({ ok: false, reason: 'failed' });
    expect(monitor.isRunning()).toBe(false);
  });

  it('gives up on a helper that never becomes ready', async () => {
    vi.useFakeTimers();
    const { child, monitor } = createMonitor({ startTimeoutMs: 1000 });

    const started = monitor.start();
    await vi.advanceTimersByTimeAsync(1000);

    expect(await started).toEqual({ ok: false, reason: 'failed' });
    expect(child.kill).toHaveBeenCalledTimes(1);
    expect(monitor.isRunning()).toBe(false);
  });

  it('tells the owner when the helper dies after it started', async () => {
    const { child, onExit, monitor } = createMonitor();
    const started = monitor.start();
    emitLines(child, 'ready trusted=true\n');
    await started;

    child.emit('exit', 1, null);

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith('failed');
    expect(monitor.isRunning()).toBe(false);
  });

  it('kills the helper on stop without reporting it as a failure', async () => {
    const { child, onTap, onExit, monitor } = createMonitor();
    const started = monitor.start();
    emitLines(child, 'ready trusted=true\n');
    await started;

    monitor.stop();

    expect(child.kill).toHaveBeenCalledTimes(1);
    expect(monitor.isRunning()).toBe(false);
    expect(onExit).not.toHaveBeenCalled();

    emitLines(child, 'fn-down\nfn-up\n');
    expect(onTap).not.toHaveBeenCalled();
  });

  it('spawns once when start is called again while the helper is still starting', async () => {
    const { child, spawn, monitor } = createMonitor();

    const first = monitor.start();
    const second = monitor.start();
    emitLines(child, 'ready trusted=true\n');

    expect(await first).toEqual({ ok: true });
    expect(await second).toEqual({ ok: true });
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(child.kill).not.toHaveBeenCalled();
  });

  it('kills a helper that is still starting when stop is called', async () => {
    vi.useFakeTimers();
    const { child, monitor, onExit } = createMonitor();

    const started = monitor.start();
    monitor.stop();

    expect(child.kill).toHaveBeenCalledTimes(1);
    expect(await started).toEqual({ ok: false, reason: 'failed' });
    expect(monitor.isRunning()).toBe(false);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('does nothing on stop when it never started', () => {
    const { child, monitor } = createMonitor();

    monitor.stop();

    expect(child.kill).not.toHaveBeenCalled();
  });

  it('answers a second start while running without spawning again', async () => {
    const { child, spawn, monitor } = createMonitor();
    const started = monitor.start();
    emitLines(child, 'ready trusted=true\n');
    await started;

    expect(await monitor.start()).toEqual({ ok: true });
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it('can start again after a stop', async () => {
    const first = createFakeChild();
    const second = createFakeChild();
    const spawn = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const onTap = vi.fn();
    const monitor = fnKey.createFnKeyMonitor({
      spawn,
      binaryPath: '/bin/helper',
      exists: () => true,
      onTap,
    });

    const firstStart = monitor.start();
    emitLines(first, 'ready trusted=true\n');
    await firstStart;
    monitor.stop();

    const secondStart = monitor.start();
    emitLines(second, 'ready trusted=true\nfn-down\nfn-up\n');

    expect(await secondStart).toEqual({ ok: true });
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(onTap).toHaveBeenCalledTimes(1);
  });
});

type Mode = 'auto' | 'hold' | 'toggle';

interface Machine {
  feed(event: string): void;
  sync(recording: boolean): void;
  isRecording(): boolean;
  reset(): void;
}

const { createFnShortcutMachine, TAP_THRESHOLD_MS } = fnKey as unknown as {
  TAP_THRESHOLD_MS: number;
  createFnShortcutMachine(options: {
    getMode?: () => Mode;
    now?: () => number;
    onStart?: () => void;
    onStop?: () => void;
    onCancel?: () => void;
  }): Machine;
};

function setup(mode: Mode = 'auto') {
  const clock = { time: 1000 };
  const calls: string[] = [];
  const machine = createFnShortcutMachine({
    getMode: () => mode,
    now: () => clock.time,
    onStart: () => calls.push('start'),
    onStop: () => calls.push('stop'),
    onCancel: () => calls.push('cancel'),
  });
  const press = (heldMs: number, between: string[] = []) => {
    machine.feed('fn-down');
    for (const event of between) machine.feed(event);
    clock.time += heldMs;
    machine.feed('fn-up');
  };
  return { machine, calls, press, clock };
}

describe('the Fn shortcut machine without a configured mode', () => {
  it('behaves as auto: a long press records while held, a tap latches', () => {
    const calls: string[] = [];
    let time = 0;
    const machine = createFnShortcutMachine({
      now: () => time,
      onStart: () => calls.push('start'),
      onStop: () => calls.push('stop'),
      onCancel: () => calls.push('cancel'),
    });

    machine.feed('fn-down');
    expect(calls).toEqual(['start']);
    time += 1500;
    machine.feed('fn-up');
    expect(calls).toEqual(['start', 'stop']);

    machine.feed('fn-down');
    machine.feed('fn-up');
    expect(calls).toEqual(['start', 'stop', 'start']);
    expect(machine.isRecording()).toBe(true);
  });
});

describe('the Fn shortcut machine in auto mode', () => {
  it('uses 300 ms as the tap limit', () => {
    expect(TAP_THRESHOLD_MS).toBe(300);
  });

  it('starts on press and stops on release of a long hold', () => {
    const { machine, calls, clock } = setup();

    machine.feed('fn-down');
    expect(calls).toEqual(['start']);

    clock.time += 1500;
    machine.feed('fn-up');
    expect(calls).toEqual(['start', 'stop']);
    expect(machine.isRecording()).toBe(false);
  });

  it('treats a press of exactly the threshold as a hold', () => {
    const { calls, press } = setup();
    press(TAP_THRESHOLD_MS);
    expect(calls).toEqual(['start', 'stop']);
  });

  it('keeps recording after a short tap and stops on the next tap', () => {
    const { machine, calls, press } = setup();

    press(120);
    expect(calls).toEqual(['start']);
    expect(machine.isRecording()).toBe(true);

    press(90);
    expect(calls).toEqual(['start', 'stop']);
    expect(machine.isRecording()).toBe(false);
  });

  it('stops a latched recording on release even if the second press is long', () => {
    const { calls, press } = setup();
    press(100);
    press(2000);
    expect(calls).toEqual(['start', 'stop']);
  });

  it('cancels the recording when another key is used during the press', () => {
    const { machine, calls, press } = setup();

    press(500, ['key']);

    expect(calls).toEqual(['start', 'cancel']);
    expect(machine.isRecording()).toBe(false);
  });

  it('cancels when a modifier was already held (the helper reports it right after fn-down)', () => {
    const { calls, press } = setup();
    press(80, ['other-modifier']);
    expect(calls).toEqual(['start', 'cancel']);
  });

  it('cancels once even if several keys arrive in one press', () => {
    const { calls, press } = setup();
    press(500, ['key', 'key', 'other-modifier']);
    expect(calls).toEqual(['start', 'cancel']);
  });

  it('leaves a latched recording running when Fn is used as a modifier', () => {
    const { machine, calls, press } = setup();
    press(100);
    press(100, ['key']);

    expect(calls).toEqual(['start']);
    expect(machine.isRecording()).toBe(true);
  });

  it('ignores keys, releases and repeated presses outside a press', () => {
    const { machine, calls, clock } = setup();

    machine.feed('key');
    machine.feed('other-modifier');
    machine.feed('fn-up');
    machine.feed('fn-down');
    machine.feed('fn-down');
    clock.time += 1000;
    machine.feed('fn-up');
    machine.feed('fn-up');

    expect(calls).toEqual(['start', 'stop']);
  });

  it('does not count a key pressed before the press against it', () => {
    const { machine, calls, press } = setup();
    machine.feed('key');
    expect(calls).toEqual([]);
    press(400);
    expect(calls).toEqual(['start', 'stop']);
  });

  it('stops a recording that began elsewhere on the next tap', () => {
    const { machine, calls, press } = setup();

    machine.sync(true);
    press(60);

    expect(calls).toEqual(['stop']);
  });

  it('starts again after the recorder reports it is not recording', () => {
    const { machine, calls, press } = setup();

    press(100);
    machine.sync(false);
    press(100);

    expect(calls).toEqual(['start', 'start']);
  });

  it('ignores unknown events', () => {
    const { machine, calls } = setup();
    machine.feed('ready');
    machine.feed('');
    expect(calls).toEqual([]);
  });
});

describe('the Fn shortcut machine when the helper dies', () => {
  it('forgets a press that was still held, so the next press counts', () => {
    const { machine, calls, clock } = setup();

    machine.feed('fn-down');
    machine.reset();
    machine.sync(false);
    clock.time += 5000;
    machine.feed('fn-down');

    expect(calls).toEqual(['start', 'start']);
  });

  it('ignores the release of a press it forgot', () => {
    const { machine, calls } = setup();

    machine.feed('fn-down');
    machine.reset();
    machine.sync(false);
    machine.feed('fn-up');

    expect(calls).toEqual(['start']);
  });

  it('measures the hold with a clock that wall-clock jumps cannot move', () => {
    const wall = vi.spyOn(Date, 'now');
    wall.mockReturnValueOnce(0).mockReturnValue(10 * 60 * 1000);
    const calls: string[] = [];
    const machine = createFnShortcutMachine({
      onStart: () => calls.push('start'),
      onStop: () => calls.push('stop'),
    });

    machine.feed('fn-down');
    machine.feed('fn-up');
    wall.mockRestore();

    expect(calls).toEqual(['start']);
    expect(machine.isRecording()).toBe(true);
  });
});

describe('the Fn shortcut machine in toggle mode', () => {
  it('starts on a released press and stops on the next, whatever the duration', () => {
    const { machine, calls, press } = setup('toggle');

    press(2000);
    expect(calls).toEqual(['start']);
    expect(machine.isRecording()).toBe(true);

    press(40);
    expect(calls).toEqual(['start', 'stop']);
  });

  it('does nothing while Fn is held', () => {
    const { machine, calls } = setup('toggle');
    machine.feed('fn-down');
    expect(calls).toEqual([]);
  });

  it('ignores a press used with another key', () => {
    const { calls, press } = setup('toggle');
    press(100, ['key']);
    press(100, ['other-modifier']);
    expect(calls).toEqual([]);
  });

  it('follows the mode that was set when the press began', () => {
    let mode: Mode = 'auto';
    const calls: string[] = [];
    const clock = { time: 0 };
    const machine = createFnShortcutMachine({
      getMode: () => mode,
      now: () => clock.time,
      onStart: () => calls.push('start'),
      onStop: () => calls.push('stop'),
    });

    machine.feed('fn-down');
    mode = 'toggle';
    clock.time += 1000;
    machine.feed('fn-up');

    expect(calls).toEqual(['start', 'stop']);
  });

  it('keeps working with no callbacks other than the ones given', () => {
    const onStart = vi.fn();
    const machine = createFnShortcutMachine({ getMode: () => 'toggle', onStart });
    machine.feed('fn-down');
    machine.feed('fn-up');
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});

describe('the Fn shortcut machine in hold mode', () => {
  it('starts on press and stops on release of a long hold', () => {
    const { machine, calls, press } = setup('hold');

    press(1500);

    expect(calls).toEqual(['start', 'stop']);
    expect(machine.isRecording()).toBe(false);
  });

  it('treats a press of exactly the threshold as a hold', () => {
    const { calls, press } = setup('hold');
    press(TAP_THRESHOLD_MS);
    expect(calls).toEqual(['start', 'stop']);
  });

  it('ignores a short tap: the recording it started is discarded, not latched', () => {
    const { machine, calls, press } = setup('hold');

    press(TAP_THRESHOLD_MS - 1);

    expect(calls).toEqual(['start', 'cancel']);
    expect(machine.isRecording()).toBe(false);
  });

  it('records again on the next hold after an ignored tap', () => {
    const { calls, press } = setup('hold');

    press(100);
    press(800);

    expect(calls).toEqual(['start', 'cancel', 'start', 'stop']);
  });

  it('cancels the recording when another key is used during the press', () => {
    const { machine, calls, press } = setup('hold');

    press(500, ['key']);

    expect(calls).toEqual(['start', 'cancel']);
    expect(machine.isRecording()).toBe(false);
  });

  it('stops a recording that began elsewhere on release, even after a short press', () => {
    const { machine, calls, press } = setup('hold');

    machine.sync(true);
    press(60);

    expect(calls).toEqual(['stop']);
  });
});
