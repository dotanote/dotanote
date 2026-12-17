import { createRequire } from 'node:module';
import { describe, it, expect, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface EscapeCancel {
  sync(state: string): void;
  dispose(): void;
  isRegistered(): boolean;
}

interface GlobalShortcutLike {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

const { createEscapeCancel } = require('../../electron/dictation.cjs') as {
  createEscapeCancel: (options: {
    globalShortcut: GlobalShortcutLike;
    onCancel: () => void;
  }) => EscapeCancel;
};

function setup(registerResult = true) {
  const handlers = new Map<string, () => void>();
  const register = vi.fn((accelerator: string, callback: () => void) => {
    if (!registerResult) return false;
    handlers.set(accelerator, callback);
    return true;
  });
  const unregister = vi.fn((accelerator: string) => {
    handlers.delete(accelerator);
  });
  const onCancel = vi.fn();
  const escape = createEscapeCancel({ globalShortcut: { register, unregister }, onCancel });

  return { escape, register, unregister, onCancel, handlers };
}

describe('Escape cancels a recording', () => {
  it('registers nothing while idle, transcribing or before any state arrives', () => {
    const { escape, register } = setup();

    escape.sync('idle');
    escape.sync('transcribing');

    expect(register).not.toHaveBeenCalled();
    expect(escape.isRegistered()).toBe(false);
  });

  it('registers Escape when a recording starts, once', () => {
    const { escape, register } = setup();

    escape.sync('recording');
    escape.sync('recording');

    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith('Escape', expect.any(Function));
    expect(escape.isRegistered()).toBe(true);
  });

  it('unregisters when the recording stops and moves on to transcribing', () => {
    const { escape, unregister, handlers } = setup();

    escape.sync('recording');
    escape.sync('transcribing');

    expect(unregister).toHaveBeenCalledTimes(1);
    expect(unregister).toHaveBeenCalledWith('Escape');
    expect(handlers.size).toBe(0);
    expect(escape.isRegistered()).toBe(false);
  });

  it('unregisters when the recording is cancelled and the recorder goes idle', () => {
    const { escape, unregister } = setup();

    escape.sync('recording');
    escape.sync('idle');

    expect(unregister).toHaveBeenCalledWith('Escape');
    expect(escape.isRegistered()).toBe(false);
  });

  it('does not unregister again for repeated non-recording states', () => {
    const { escape, unregister } = setup();

    escape.sync('recording');
    escape.sync('idle');
    escape.sync('idle');

    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('registers again for the next recording', () => {
    const { escape, register } = setup();

    escape.sync('recording');
    escape.sync('idle');
    escape.sync('recording');

    expect(register).toHaveBeenCalledTimes(2);
    expect(escape.isRegistered()).toBe(true);
  });

  it('unregisters on quit while recording', () => {
    const { escape, unregister } = setup();

    escape.sync('recording');
    escape.dispose();

    expect(unregister).toHaveBeenCalledWith('Escape');
    expect(escape.isRegistered()).toBe(false);
  });

  it('does nothing on quit when Escape was never registered', () => {
    const { escape, unregister } = setup();

    escape.dispose();

    expect(unregister).not.toHaveBeenCalled();
  });

  it('asks for the cancel when Escape is pressed', () => {
    const { escape, handlers, onCancel } = setup();

    escape.sync('recording');
    handlers.get('Escape')?.();

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('survives another app owning Escape and tries again at the next recording', () => {
    const { escape, register, unregister } = setup(false);

    escape.sync('recording');
    expect(escape.isRegistered()).toBe(false);

    escape.sync('idle');
    escape.sync('recording');

    expect(register).toHaveBeenCalledTimes(2);
    expect(unregister).not.toHaveBeenCalled();
  });
});
