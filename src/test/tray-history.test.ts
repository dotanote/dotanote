import { createRequire } from 'node:module';
import { describe, it, expect, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface Recent {
  add(text: unknown, now?: number): void;
  list(): { text: string; at: number }[];
  clear(): void;
}

interface HistoryControl {
  setStoredCount(count: unknown): void;
  count(): number;
  clear(options?: { fromWindow?: boolean }): void;
  confirmAndClear(): Promise<boolean>;
  windowUnloaded(): void;
}

interface DialogWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
}

interface MessageBoxOptions {
  type: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  message: string;
  detail: string;
}

const trayHistory = require('../../electron/tray-history.cjs') as {
  RECENT_LIMIT: number;
  createRecentHistory(options?: { limit?: number }): Recent;
  createHistoryControl(deps: {
    recent: Recent;
    confirm: (count: number) => Promise<boolean>;
    notifyWindow: () => void;
    onCleared: () => void;
  }): HistoryControl;
  dialogParent(window: DialogWindow | null): DialogWindow | null;
  createClearConfirm(deps: {
    dialog: { showMessageBox: (...args: unknown[]) => Promise<{ response: number }> };
    getWindow: () => unknown;
  }): (count: number) => Promise<boolean>;
};

describe('the recent transcriptions of the tray', () => {
  it('keeps five entries', () => {
    expect(trayHistory.RECENT_LIMIT).toBe(5);
  });

  it('lists the newest first and drops the oldest beyond five', () => {
    const recent = trayHistory.createRecentHistory();

    for (let index = 1; index <= 7; index += 1) recent.add(`text ${index}`, index);

    expect(recent.list().map((entry) => entry.text)).toEqual([
      'text 7',
      'text 6',
      'text 5',
      'text 4',
      'text 3',
    ]);
  });

  it('records the time of each entry', () => {
    const recent = trayHistory.createRecentHistory();
    recent.add('hola', 1234);
    expect(recent.list()).toEqual([{ text: 'hola', at: 1234 }]);
  });

  it.each([[''], ['  \n'], [null], [undefined], [12]])('ignores %j', (value) => {
    const recent = trayHistory.createRecentHistory();
    recent.add(value);
    expect(recent.list()).toEqual([]);
  });

  it('returns copies, so the menu cannot change the history', () => {
    const recent = trayHistory.createRecentHistory();
    recent.add('hola', 1);
    recent.list()[0].text = 'changed';
    expect(recent.list()[0].text).toBe('hola');
  });

  it('can be cleared and honours another limit', () => {
    const recent = trayHistory.createRecentHistory({ limit: 2 });
    recent.add('a', 1);
    recent.add('b', 2);
    recent.add('c', 3);
    expect(recent.list().map((entry) => entry.text)).toEqual(['c', 'b']);

    recent.clear();
    expect(recent.list()).toEqual([]);
  });
});

describe('clearing all history from the menu bar', () => {
  function setup(confirmAnswer = true) {
    const recent = trayHistory.createRecentHistory();
    recent.add('one', 1);
    recent.add('two', 2);
    const confirm = vi.fn().mockResolvedValue(confirmAnswer);
    const onCleared = vi.fn();
    const notifyWindow = vi.fn();
    const control = trayHistory.createHistoryControl({ recent, confirm, notifyWindow, onCleared });
    return { recent, confirm, onCleared, notifyWindow, control };
  }

  it('counts the stored history reported by the window, never fewer than the recent list', () => {
    const { control } = setup();
    expect(control.count()).toBe(2);

    control.setStoredCount(40);
    expect(control.count()).toBe(40);

    control.setStoredCount(0);
    expect(control.count()).toBe(2);
  });

  it('ignores a count that is not a non-negative integer', () => {
    const { control } = setup();
    control.setStoredCount(7);

    for (const bad of [-1, 1.5, Number.NaN, '9', null, undefined]) control.setStoredCount(bad);

    expect(control.count()).toBe(7);
  });

  it('asks with the number of transcriptions and clears everything on confirm', async () => {
    const { control, recent, confirm, onCleared } = setup(true);
    control.setStoredCount(9);

    await expect(control.confirmAndClear()).resolves.toBe(true);

    expect(confirm).toHaveBeenCalledWith(9);
    expect(recent.list()).toEqual([]);
    expect(control.count()).toBe(0);
    expect(onCleared).toHaveBeenCalledTimes(1);
  });

  it('changes nothing on cancel', async () => {
    const { control, recent, onCleared } = setup(false);
    control.setStoredCount(9);

    await expect(control.confirmAndClear()).resolves.toBe(false);

    expect(recent.list()).toHaveLength(2);
    expect(control.count()).toBe(9);
    expect(onCleared).not.toHaveBeenCalled();
  });

  it('does not ask when there is nothing to clear', async () => {
    const recent = trayHistory.createRecentHistory();
    const confirm = vi.fn().mockResolvedValue(true);
    const onCleared = vi.fn();
    const control = trayHistory.createHistoryControl({
      recent,
      confirm,
      notifyWindow: vi.fn(),
      onCleared,
    });

    await expect(control.confirmAndClear()).resolves.toBe(false);

    expect(confirm).not.toHaveBeenCalled();
    expect(onCleared).not.toHaveBeenCalled();
  });

  it('clears without asking when the window already confirmed', () => {
    const { control, recent, confirm, onCleared } = setup();
    control.setStoredCount(5);

    control.clear();

    expect(confirm).not.toHaveBeenCalled();
    expect(recent.list()).toEqual([]);
    expect(control.count()).toBe(0);
    expect(onCleared).toHaveBeenCalledTimes(1);
  });
});

describe('clearing from the menu bar while the window is open', () => {
  function readyControl() {
    const parts = (() => {
      const recent = trayHistory.createRecentHistory();
      recent.add('one', 1);
      const confirm = vi.fn().mockResolvedValue(true);
      const notifyWindow = vi.fn();
      const onCleared = vi.fn();
      const control = trayHistory.createHistoryControl({ recent, confirm, notifyWindow, onCleared });
      return { control, notifyWindow, onCleared };
    })();
    parts.control.setStoredCount(4);
    return parts;
  }

  it('tells the window to empty itself', async () => {
    const { control, notifyWindow } = readyControl();

    await control.confirmAndClear();

    expect(notifyWindow).toHaveBeenCalledTimes(1);
  });

  it('does not echo a clear the window started back to it', () => {
    const { control, notifyWindow, onCleared } = readyControl();

    control.clear({ fromWindow: true });

    expect(notifyWindow).not.toHaveBeenCalled();
    expect(control.count()).toBe(0);
    expect(onCleared).toHaveBeenCalledTimes(1);
  });

  it('does not clear the window again when it reports its count afterwards', async () => {
    const { control, notifyWindow } = readyControl();
    await control.confirmAndClear();
    notifyWindow.mockClear();

    control.setStoredCount(0);
    control.setStoredCount(2);

    expect(notifyWindow).not.toHaveBeenCalled();
    expect(control.count()).toBe(2);
  });
});

describe('clearing from the menu bar while the window is not loaded', () => {
  function awayControl() {
    const recent = trayHistory.createRecentHistory();
    recent.add('one', 1);
    const notifyWindow = vi.fn();
    const control = trayHistory.createHistoryControl({
      recent,
      confirm: vi.fn().mockResolvedValue(true),
      notifyWindow,
      onCleared: vi.fn(),
    });
    return { control, notifyWindow };
  }

  it('holds the clear back instead of sending it into the void', async () => {
    const { control, notifyWindow } = awayControl();

    await control.confirmAndClear();

    expect(notifyWindow).not.toHaveBeenCalled();
  });

  it('clears the stored history when the window reports its count, and does not trust that count', async () => {
    const { control, notifyWindow } = awayControl();
    await control.confirmAndClear();

    control.setStoredCount(40);

    expect(notifyWindow).toHaveBeenCalledTimes(1);
    expect(control.count()).toBe(0);
  });

  it('delivers the held clear only once', async () => {
    const { control, notifyWindow } = awayControl();
    await control.confirmAndClear();

    control.setStoredCount(40);
    control.setStoredCount(0);
    control.setStoredCount(1);

    expect(notifyWindow).toHaveBeenCalledTimes(1);
    expect(control.count()).toBe(1);
  });

  it('drops the held clear when the window reports an already empty history', async () => {
    const { control, notifyWindow } = awayControl();
    await control.confirmAndClear();

    control.setStoredCount(0);
    control.setStoredCount(3);

    expect(notifyWindow).not.toHaveBeenCalled();
    expect(control.count()).toBe(3);
  });

  it('holds the clear again when the window goes away after reporting', () => {
    const { control, notifyWindow } = awayControl();
    control.setStoredCount(6);
    control.windowUnloaded();
    control.setStoredCount(6);
    expect(notifyWindow).not.toHaveBeenCalled();

    control.windowUnloaded();
    control.clear();
    expect(notifyWindow).not.toHaveBeenCalled();

    control.setStoredCount(6);
    expect(notifyWindow).toHaveBeenCalledTimes(1);
  });

  it('forgets a held clear when the window clears itself', () => {
    const { control, notifyWindow } = awayControl();
    control.clear();

    control.clear({ fromWindow: true });
    control.setStoredCount(5);

    expect(notifyWindow).not.toHaveBeenCalled();
    expect(control.count()).toBe(5);
  });
});

describe('asking twice from the menu bar', () => {
  it('shows one dialog and ignores the second click while it is open', async () => {
    let answer: (value: boolean) => void = () => undefined;
    const confirm = vi.fn().mockImplementation(
      () => new Promise<boolean>((resolve) => (answer = resolve))
    );
    const onCleared = vi.fn();
    const recent = trayHistory.createRecentHistory();
    recent.add('one', 1);
    const control = trayHistory.createHistoryControl({
      recent,
      confirm,
      notifyWindow: vi.fn(),
      onCleared,
    });

    const first = control.confirmAndClear();
    const second = control.confirmAndClear();

    await expect(second).resolves.toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);

    answer(true);
    await expect(first).resolves.toBe(true);
    expect(onCleared).toHaveBeenCalledTimes(1);
  });

  it('asks again once the first dialog is closed, also after an error', async () => {
    const confirm = vi
      .fn()
      .mockRejectedValueOnce(new Error('dialog failed'))
      .mockResolvedValueOnce(false);
    const recent = trayHistory.createRecentHistory();
    recent.add('one', 1);
    const control = trayHistory.createHistoryControl({
      recent,
      confirm,
      notifyWindow: vi.fn(),
      onCleared: vi.fn(),
    });

    await expect(control.confirmAndClear()).rejects.toThrow('dialog failed');
    await expect(control.confirmAndClear()).resolves.toBe(false);

    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

describe('the window that parents the confirmation dialog', () => {
  const alive = (visible: boolean): DialogWindow => ({ isDestroyed: () => false, isVisible: () => visible });

  it('is the window when it is visible', () => {
    const window = alive(true);
    expect(trayHistory.dialogParent(window)).toBe(window);
  });

  it('is none when the window is hidden, because a sheet on a hidden window never shows', () => {
    expect(trayHistory.dialogParent(alive(false))).toBeNull();
  });

  it('is none when the window is destroyed or missing', () => {
    expect(trayHistory.dialogParent({ isDestroyed: () => true, isVisible: () => true })).toBeNull();
    expect(trayHistory.dialogParent(null)).toBeNull();
  });
});

describe('the confirmation dialog of the menu bar', () => {
  function dialogWith(response: number) {
    const showMessageBox = vi.fn().mockResolvedValue({ response });
    const window = { id: 'window' };
    const confirm = trayHistory.createClearConfirm({ dialog: { showMessageBox }, getWindow: () => window });
    return { confirm, showMessageBox, window };
  }

  it('offers Delete and Cancel with Cancel as the default, and says it cannot be undone', async () => {
    const { confirm, showMessageBox } = dialogWith(1);
    await confirm(12);

    const options = showMessageBox.mock.calls[0].find(
      (arg: unknown) => typeof arg === 'object' && arg !== null && 'buttons' in arg
    ) as MessageBoxOptions;
    expect(options.buttons).toEqual(['Delete', 'Cancel']);
    expect(options.defaultId).toBe(1);
    expect(options.cancelId).toBe(1);
    expect(options.type).toBe('warning');
    expect(options.detail).toBe(
      'This deletes all 12 transcriptions, pinned ones included. It cannot be undone.'
    );
  });

  it('uses the singular for one transcription', async () => {
    const { confirm, showMessageBox } = dialogWith(1);
    await confirm(1);

    const options = showMessageBox.mock.calls[0].find(
      (arg: unknown) => typeof arg === 'object' && arg !== null && 'buttons' in arg
    ) as MessageBoxOptions;
    expect(options.detail).toBe(
      'This deletes the 1 transcription, pinned ones included. It cannot be undone.'
    );
  });

  it('answers true only for Delete', async () => {
    await expect(dialogWith(0).confirm(3)).resolves.toBe(true);
    await expect(dialogWith(1).confirm(3)).resolves.toBe(false);
  });

  it('shows the dialog without a parent window when the window is gone', async () => {
    const showMessageBox = vi.fn().mockResolvedValue({ response: 1 });
    const confirm = trayHistory.createClearConfirm({ dialog: { showMessageBox }, getWindow: () => null });

    await confirm(3);

    expect(showMessageBox).toHaveBeenCalledTimes(1);
    expect(showMessageBox.mock.calls[0]).toHaveLength(1);
  });
});
