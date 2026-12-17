import { createRequire } from 'node:module';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const require = createRequire(import.meta.url);

interface Unloader {
  markBusy(): void;
  markIdle(): void;
  setEnabled(value: boolean): void;
  isPending(): boolean;
  dispose(): void;
}

const idle = require('../../electron/idle-unload.cjs') as {
  IDLE_UNLOAD_MS: number;
  createIdleUnloader(options: {
    delayMs?: number;
    enabled?: boolean;
    onUnload: () => void;
  }): Unloader;
};

const FIVE_MINUTES = 5 * 60 * 1000;

describe('the idle unloader', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits five minutes by default', () => {
    expect(idle.IDLE_UNLOAD_MS).toBe(FIVE_MINUTES);
  });

  it('unloads once, five minutes after the model became idle', () => {
    const onUnload = vi.fn();
    const unloader = idle.createIdleUnloader({ onUnload });

    unloader.markIdle();
    vi.advanceTimersByTime(FIVE_MINUTES - 1);
    expect(onUnload).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onUnload).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(FIVE_MINUTES * 2);
    expect(onUnload).toHaveBeenCalledTimes(1);
    expect(unloader.isPending()).toBe(false);
  });

  it('restarts the clock when the model is used again', () => {
    const onUnload = vi.fn();
    const unloader = idle.createIdleUnloader({ onUnload });

    unloader.markIdle();
    vi.advanceTimersByTime(FIVE_MINUTES - 1000);
    unloader.markBusy();
    unloader.markIdle();
    vi.advanceTimersByTime(FIVE_MINUTES - 1);

    expect(onUnload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onUnload).toHaveBeenCalledTimes(1);
  });

  it('never unloads while a dictation is in progress', () => {
    const onUnload = vi.fn();
    const unloader = idle.createIdleUnloader({ onUnload });

    unloader.markIdle();
    unloader.markBusy();
    vi.advanceTimersByTime(FIVE_MINUTES * 3);

    expect(onUnload).not.toHaveBeenCalled();
    expect(unloader.isPending()).toBe(false);
  });

  it('does nothing when the setting is off', () => {
    const onUnload = vi.fn();
    const unloader = idle.createIdleUnloader({ onUnload, enabled: false });

    unloader.markIdle();
    vi.advanceTimersByTime(FIVE_MINUTES * 2);

    expect(onUnload).not.toHaveBeenCalled();
  });

  it('cancels a pending unload when the setting is turned off, and arms it when turned on', () => {
    const onUnload = vi.fn();
    const unloader = idle.createIdleUnloader({ onUnload });

    unloader.markIdle();
    unloader.setEnabled(false);
    vi.advanceTimersByTime(FIVE_MINUTES * 2);
    expect(onUnload).not.toHaveBeenCalled();

    unloader.setEnabled(true);
    vi.advanceTimersByTime(FIVE_MINUTES);
    expect(onUnload).toHaveBeenCalledTimes(1);
  });

  it('does not start a clock when turned on while busy', () => {
    const onUnload = vi.fn();
    const unloader = idle.createIdleUnloader({ onUnload, enabled: false });

    unloader.markBusy();
    unloader.setEnabled(true);
    vi.advanceTimersByTime(FIVE_MINUTES * 2);

    expect(onUnload).not.toHaveBeenCalled();
  });

  it('honours a custom delay and cancels on dispose', () => {
    const onUnload = vi.fn();
    const unloader = idle.createIdleUnloader({ onUnload, delayMs: 1000 });

    unloader.markIdle();
    unloader.dispose();
    vi.advanceTimersByTime(5000);

    expect(onUnload).not.toHaveBeenCalled();
  });
});
