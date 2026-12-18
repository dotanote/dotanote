import { createRequire } from 'node:module';
import { describe, it, expect, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface Plan {
  apply: boolean;
  settings?: { openAtLogin: boolean; openAsHidden: boolean };
  note?: string;
}

interface FakeApp {
  setLoginItemSettings: (settings: unknown) => void;
  getLoginItemSettings: () => { openAtLogin: boolean };
}

interface LoginItemModule {
  planLoginItem(input: { openAtLogin: boolean; platform: string; isPackaged: boolean }): Plan;
  createLoginItem(deps: { app: FakeApp; platform: string; isPackaged: boolean }): {
    apply(openAtLogin: boolean): { applied: boolean; note?: string };
    effective(stored: boolean): boolean;
  };
}

const loginItem = require('../../electron/login-item.cjs') as LoginItemModule;

function fakeApp(openAtLogin = false) {
  return {
    setLoginItemSettings: vi.fn(),
    getLoginItemSettings: vi.fn(() => ({ openAtLogin })),
  };
}

describe('planning the login item call', () => {
  it.each([true, false])('registers %s as hidden on a packaged Mac', (openAtLogin) => {
    expect(loginItem.planLoginItem({ openAtLogin, platform: 'darwin', isPackaged: true })).toEqual({
      apply: true,
      settings: { openAtLogin, openAsHidden: true },
    });
  });

  it('skips the repository build, which would register Electron itself, and says why', () => {
    const plan = loginItem.planLoginItem({ openAtLogin: true, platform: 'darwin', isPackaged: false });

    expect(plan.apply).toBe(false);
    expect(plan.note).toMatch(/installed app/i);
  });

  it('skips other platforms', () => {
    const plan = loginItem.planLoginItem({ openAtLogin: true, platform: 'linux', isPackaged: true });

    expect(plan.apply).toBe(false);
    expect(plan.note).toMatch(/macOS/);
  });
});

describe('the login item', () => {
  it('calls setLoginItemSettings with hidden launch when packaged on a Mac', () => {
    const app = fakeApp();
    const item = loginItem.createLoginItem({ app, platform: 'darwin', isPackaged: true });

    expect(item.apply(true)).toEqual({ applied: true });
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true, openAsHidden: true });
  });

  it('does not touch the system when not packaged, and returns the note', () => {
    const app = fakeApp();
    const item = loginItem.createLoginItem({ app, platform: 'darwin', isPackaged: false });
    const result = item.apply(true);

    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
    expect(result.applied).toBe(false);
    expect(result.note).toMatch(/installed app/i);
  });

  it('reports a system failure instead of throwing', () => {
    const app = fakeApp();
    app.setLoginItemSettings.mockImplementation(() => {
      throw new Error('denied');
    });
    const item = loginItem.createLoginItem({ app, platform: 'darwin', isPackaged: true });

    const result = item.apply(true);

    expect(result.applied).toBe(false);
    expect(result.note).toMatch(/denied/);
  });

  it('reflects the real system state over the stored one when packaged on a Mac', () => {
    const item = loginItem.createLoginItem({
      app: fakeApp(true),
      platform: 'darwin',
      isPackaged: true,
    });
    expect(item.effective(false)).toBe(true);

    const off = loginItem.createLoginItem({ app: fakeApp(false), platform: 'darwin', isPackaged: true });
    expect(off.effective(true)).toBe(false);
  });

  it('keeps the stored value when the system cannot be asked', () => {
    const app = fakeApp(true);
    const item = loginItem.createLoginItem({ app, platform: 'darwin', isPackaged: false });

    expect(item.effective(false)).toBe(false);
    expect(app.getLoginItemSettings).not.toHaveBeenCalled();
  });

  it('keeps the stored value when reading the system fails', () => {
    const app = fakeApp();
    app.getLoginItemSettings.mockImplementation(() => {
      throw new Error('nope');
    });
    const item = loginItem.createLoginItem({ app, platform: 'darwin', isPackaged: true });

    expect(item.effective(true)).toBe(true);
  });
});
