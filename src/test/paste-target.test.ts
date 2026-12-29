import { createRequire } from 'node:module';
import { describe, it, expect, vi, afterEach } from 'vitest';

const require = createRequire(import.meta.url);

interface HelperResult {
  stdout: string;
  exitCode: number;
}

type RunHelper = (args: string[], options: { timeoutMs: number }) => Promise<HelperResult>;

type PasteReason = 'no-accessibility' | 'target-gone' | 'helper-missing' | 'timeout' | 'error';

type PasteResult = { pasted: true } | { pasted: false; reason: PasteReason };

interface PasteTarget {
  remember(): Promise<{ pid: number; bundleId: string } | null>;
  pasteInto(): Promise<PasteResult>;
  forget(): void;
}

interface PasteTargetTracker {
  recordingRequested(state: string): void;
  stateChanged(state: string): void;
  cancelled(): void;
}

interface PasteTargetModule {
  createPasteTargetTracker(pasteTarget: Pick<PasteTarget, 'remember' | 'forget'>): PasteTargetTracker;
  createPasteTarget(deps: {
    runHelper: RunHelper;
    ownPid: number;
    timeoutMs?: number;
    fallbackPaste?: () => Promise<void>;
  }): PasteTarget;
  createHelperRunner(deps: {
    helperPath: string;
    execFile: (
      file: string,
      args: string[],
      options: { timeout: number },
      callback: (error: (Error & { code?: string | number; killed?: boolean }) | null, stdout: string) => void
    ) => unknown;
  }): RunHelper;
}

const pasteTargetModule = require('../../electron/paste-target.cjs') as PasteTargetModule;

const OWN_PID = 100;
const NOTES_PID = 200;
const MAIL_PID = 300;

function missingBinary(): Error & { code: string } {
  return Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' });
}

function timedOut(): Error & { code: string } {
  return Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' });
}

/** Answers each helper command from a table; every call is recorded. */
function fakeHelper(
  answers: {
    frontmost?: string[];
    activate?: string;
    paste?: string;
    failWith?: Error;
  } = {}
) {
  const calls: string[][] = [];
  const frontmost = [...(answers.frontmost ?? [`${NOTES_PID} com.apple.Notes`])];

  const runHelper = vi.fn(async (args: string[]): Promise<HelperResult> => {
    calls.push(args);
    if (answers.failWith) throw answers.failWith;

    switch (args[0]) {
      case 'frontmost':
        return { stdout: `${frontmost.length > 1 ? frontmost.shift() : frontmost[0]}\n`, exitCode: 0 };
      case 'activate':
        return { stdout: `${answers.activate ?? 'active'}\n`, exitCode: answers.activate ? 3 : 0 };
      case 'paste':
        return { stdout: `${answers.paste ?? 'pasted'}\n`, exitCode: answers.paste ? 1 : 0 };
      default:
        throw new Error(`unexpected ${args.join(' ')}`);
    }
  });

  return { runHelper, calls };
}

function target(helper: ReturnType<typeof fakeHelper>, extra: { fallbackPaste?: () => Promise<void> } = {}) {
  return pasteTargetModule.createPasteTarget({
    runHelper: helper.runHelper,
    ownPid: OWN_PID,
    timeoutMs: 1000,
    ...extra,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('remembering the app to paste into', () => {
  it('remembers the frontmost app with its pid and bundle id', async () => {
    const helper = fakeHelper();

    await expect(target(helper).remember()).resolves.toEqual({
      pid: NOTES_PID,
      bundleId: 'com.apple.Notes',
    });
    expect(helper.calls).toEqual([['frontmost']]);
  });

  it('accepts an app that has no bundle id', async () => {
    const helper = fakeHelper({ frontmost: [`${NOTES_PID}`] });

    await expect(target(helper).remember()).resolves.toEqual({ pid: NOTES_PID, bundleId: '' });
  });

  it('ignores dotanote itself, so the paste goes to whatever is frontmost then', async () => {
    const helper = fakeHelper({ frontmost: [`${OWN_PID} com.dotanote.app`, `${OWN_PID} com.dotanote.app`] });
    const pasteTarget = target(helper);

    await expect(pasteTarget.remember()).resolves.toBeNull();
    await pasteTarget.pasteInto();

    expect(helper.calls.map((call) => call[0])).toEqual(['frontmost', 'paste']);
    expect(helper.calls[1]).toEqual(['paste']);
  });

  it('drops the app of the previous recording when dotanote is frontmost this time', async () => {
    const helper = fakeHelper({ frontmost: [`${NOTES_PID} com.apple.Notes`, `${OWN_PID} x`] });
    const pasteTarget = target(helper);

    await pasteTarget.remember();
    await pasteTarget.remember();
    helper.calls.length = 0;
    await pasteTarget.pasteInto();

    expect(helper.calls.find((call) => call[0] === 'activate')).toBeUndefined();
    expect(helper.calls.find((call) => call[0] === 'paste')).toEqual(['paste']);
  });

  it('never throws, so a broken helper cannot block the recording', async () => {
    const missing = fakeHelper({ failWith: missingBinary() });
    await expect(target(missing).remember()).resolves.toBeNull();

    const garbage = fakeHelper({ frontmost: ['not a pid'] });
    await expect(target(garbage).remember()).resolves.toBeNull();

    const failing = fakeHelper({ failWith: new Error('boom') });
    await expect(target(failing).remember()).resolves.toBeNull();
  });

  it('gives up on a helper that never answers', async () => {
    vi.useFakeTimers();
    const runHelper = vi.fn(() => new Promise<HelperResult>(() => undefined));
    const pasteTarget = pasteTargetModule.createPasteTarget({ runHelper, ownPid: OWN_PID, timeoutMs: 500 });

    const remembered = pasteTarget.remember();
    await vi.advanceTimersByTimeAsync(500);

    await expect(remembered).resolves.toBeNull();
  });

  it('forgets the app on demand', async () => {
    const helper = fakeHelper({ frontmost: [`${NOTES_PID} a`, `${MAIL_PID} b`] });
    const pasteTarget = target(helper);

    await pasteTarget.remember();
    pasteTarget.forget();
    helper.calls.length = 0;
    await pasteTarget.pasteInto();

    expect(helper.calls.map((call) => call[0])).toEqual(['paste']);
  });
});

describe('pasting into the remembered app', () => {
  it('pastes straight away when the remembered app is still frontmost', async () => {
    const helper = fakeHelper();
    const pasteTarget = target(helper);
    await pasteTarget.remember();
    helper.calls.length = 0;

    await expect(pasteTarget.pasteInto()).resolves.toEqual({ pasted: true });

    expect(helper.calls).toEqual([['frontmost'], ['paste', '--pid', String(NOTES_PID)]]);
  });

  it('activates the remembered app first when another one is frontmost', async () => {
    const helper = fakeHelper({
      frontmost: [`${NOTES_PID} com.apple.Notes`, `${OWN_PID} com.dotanote.app`],
    });
    const pasteTarget = target(helper);
    await pasteTarget.remember();
    helper.calls.length = 0;

    await expect(pasteTarget.pasteInto()).resolves.toEqual({ pasted: true });

    expect(helper.calls).toEqual([
      ['frontmost'],
      ['activate', '--pid', String(NOTES_PID)],
      ['paste', '--pid', String(NOTES_PID)],
    ]);
  });

  it('pastes without a pid when no app was remembered', async () => {
    const helper = fakeHelper();

    await expect(target(helper).pasteInto()).resolves.toEqual({ pasted: true });

    expect(helper.calls).toEqual([['paste']]);
  });

  it('waits for a remember that is still running when the recording ends at once', async () => {
    let answer: (value: HelperResult) => void = () => undefined;
    const calls: string[][] = [];
    const runHelper = vi.fn((args: string[]) => {
      calls.push(args);
      if (args[0] === 'frontmost' && calls.filter((call) => call[0] === 'frontmost').length === 1) {
        return new Promise<HelperResult>((resolve) => {
          answer = resolve;
        });
      }
      return Promise.resolve({ stdout: args[0] === 'paste' ? 'pasted\n' : `${NOTES_PID} a\n`, exitCode: 0 });
    });
    const pasteTarget = pasteTargetModule.createPasteTarget({ runHelper, ownPid: OWN_PID, timeoutMs: 1000 });

    void pasteTarget.remember();
    const pasted = pasteTarget.pasteInto();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(calls.map((call) => call[0])).toEqual(['frontmost']);

    answer({ stdout: `${NOTES_PID} a\n`, exitCode: 0 });
    await expect(pasted).resolves.toEqual({ pasted: true });
    expect(calls.at(-1)).toEqual(['paste', '--pid', String(NOTES_PID)]);
  });

  it('uses the remembered app only once', async () => {
    const helper = fakeHelper();
    const pasteTarget = target(helper);
    await pasteTarget.remember();
    await pasteTarget.pasteInto();
    helper.calls.length = 0;

    await pasteTarget.pasteInto();

    expect(helper.calls).toEqual([['paste']]);
  });
});

describe('why a paste can fail', () => {
  it('reports no-accessibility when macOS has not allowed the keystroke', async () => {
    const helper = fakeHelper({ paste: 'no-accessibility' });

    await expect(target(helper).pasteInto()).resolves.toEqual({
      pasted: false,
      reason: 'no-accessibility',
    });
  });

  it('reports target-gone when the remembered app quit before the paste', async () => {
    const helper = fakeHelper({
      frontmost: [`${NOTES_PID} a`, `${OWN_PID} b`],
      activate: 'gone',
    });
    const pasteTarget = target(helper);
    await pasteTarget.remember();
    helper.calls.length = 0;

    await expect(pasteTarget.pasteInto()).resolves.toEqual({ pasted: false, reason: 'target-gone' });
    expect(helper.calls.find((call) => call[0] === 'paste')).toBeUndefined();
  });

  it('reports target-gone when the app quits between activating and pasting', async () => {
    const helper = fakeHelper({ paste: 'error:target-gone' });

    await expect(target(helper).pasteInto()).resolves.toEqual({ pasted: false, reason: 'target-gone' });
  });

  it('reports timeout, without pasting, when the app does not come to the front', async () => {
    const helper = fakeHelper({
      frontmost: [`${NOTES_PID} a`, `${OWN_PID} b`],
      activate: 'timeout',
    });
    const pasteTarget = target(helper);
    await pasteTarget.remember();
    helper.calls.length = 0;

    await expect(pasteTarget.pasteInto()).resolves.toEqual({ pasted: false, reason: 'timeout' });
    expect(helper.calls.find((call) => call[0] === 'paste')).toBeUndefined();
  });

  it('reports timeout when the helper itself hangs', async () => {
    vi.useFakeTimers();
    const runHelper = vi.fn(() => new Promise<HelperResult>(() => undefined));
    const pasteTarget = pasteTargetModule.createPasteTarget({ runHelper, ownPid: OWN_PID, timeoutMs: 500 });

    const pasted = pasteTarget.pasteInto();
    await vi.advanceTimersByTimeAsync(500);

    await expect(pasted).resolves.toEqual({ pasted: false, reason: 'timeout' });
  });

  it('reports timeout when the helper runner kills a slow helper', async () => {
    const helper = fakeHelper({ failWith: timedOut() });

    await expect(target(helper).pasteInto()).resolves.toEqual({ pasted: false, reason: 'timeout' });
  });

  it('reports error for any other helper answer', async () => {
    await expect(target(fakeHelper({ paste: 'error:event-failed' })).pasteInto()).resolves.toEqual({
      pasted: false,
      reason: 'error',
    });
    await expect(target(fakeHelper({ failWith: new Error('boom') })).pasteInto()).resolves.toEqual({
      pasted: false,
      reason: 'error',
    });
    await expect(target(fakeHelper({ paste: '' })).pasteInto()).resolves.toEqual({
      pasted: false,
      reason: 'error',
    });
  });

  it('asks every helper call for the timeout it was given', async () => {
    const helper = fakeHelper();
    await target(helper).pasteInto();

    expect(helper.runHelper).toHaveBeenCalledWith(['paste'], { timeoutMs: 1000 });
  });
});

describe('when the helper is not built', () => {
  it('falls back to the osascript keystroke', async () => {
    const helper = fakeHelper({ failWith: missingBinary() });
    const fallbackPaste = vi.fn(async () => undefined);

    await expect(target(helper, { fallbackPaste }).pasteInto()).resolves.toEqual({ pasted: true });
    expect(fallbackPaste).toHaveBeenCalledTimes(1);
  });

  it('reports a failing fallback as an error', async () => {
    const helper = fakeHelper({ failWith: missingBinary() });
    const fallbackPaste = vi.fn(() => Promise.reject(new Error('osascript failed')));

    await expect(target(helper, { fallbackPaste }).pasteInto()).resolves.toEqual({
      pasted: false,
      reason: 'error',
    });
  });

  it('reports helper-missing when there is no fallback', async () => {
    const helper = fakeHelper({ failWith: missingBinary() });

    await expect(target(helper).pasteInto()).resolves.toEqual({
      pasted: false,
      reason: 'helper-missing',
    });
  });

  it('does not use the fallback for any other failure', async () => {
    const fallbackPaste = vi.fn(async () => undefined);

    await target(fakeHelper({ paste: 'no-accessibility' }), { fallbackPaste }).pasteInto();
    await target(fakeHelper({ failWith: new Error('boom') }), { fallbackPaste }).pasteInto();
    await target(fakeHelper({ failWith: timedOut() }), { fallbackPaste }).pasteInto();

    expect(fallbackPaste).not.toHaveBeenCalled();
  });
});

describe('the helper runner', () => {
  type Callback = (error: (Error & { code?: string | number; killed?: boolean }) | null, stdout: string) => void;

  function runnerWith(outcome: (callback: Callback) => void) {
    const execFile = vi.fn((_file: string, _args: string[], _options: { timeout: number }, callback: Callback) => {
      outcome(callback);
    });
    const run = pasteTargetModule.createHelperRunner({ helperPath: '/bin/helper', execFile });
    return { run, execFile };
  }

  it('runs the helper with the timeout and returns its output', async () => {
    const { run, execFile } = runnerWith((callback) => callback(null, 'pasted\n'));

    await expect(run(['paste'], { timeoutMs: 800 })).resolves.toEqual({ stdout: 'pasted\n', exitCode: 0 });
    expect(execFile).toHaveBeenCalledWith('/bin/helper', ['paste'], { timeout: 800 }, expect.any(Function));
  });

  it('keeps the output of a helper that exits with a failure code', async () => {
    const { run } = runnerWith((callback) =>
      callback(Object.assign(new Error('exit 2'), { code: 2 }), 'no-accessibility\n')
    );

    await expect(run(['paste'], { timeoutMs: 800 })).resolves.toEqual({
      stdout: 'no-accessibility\n',
      exitCode: 2,
    });
  });

  it('reports a missing binary as ENOENT and a killed helper as ETIMEDOUT', async () => {
    const missing = runnerWith((callback) => callback(missingBinary(), ''));
    await expect(missing.run(['paste'], { timeoutMs: 800 })).rejects.toMatchObject({ code: 'ENOENT' });

    const slow = runnerWith((callback) =>
      callback(Object.assign(new Error('killed'), { killed: true, code: undefined }), '')
    );
    await expect(slow.run(['paste'], { timeoutMs: 800 })).rejects.toMatchObject({ code: 'ETIMEDOUT' });
  });
});

describe('the paste target tracker', () => {
  function tracked() {
    const target = {
      remember: vi.fn(() => Promise.resolve(null)),
      forget: vi.fn(),
    };
    return { target, tracker: pasteTargetModule.createPasteTargetTracker(target) };
  }

  it.each(['idle', 'transcribing'])('remembers the app when a recording is requested while %s', (state) => {
    const { target, tracker } = tracked();

    tracker.recordingRequested(state);

    expect(target.remember).toHaveBeenCalledTimes(1);
  });

  it('does not remember when the request is the one that stops a recording', () => {
    const { target, tracker } = tracked();

    tracker.recordingRequested('recording');

    expect(target.remember).not.toHaveBeenCalled();
  });

  it('does not remember again when the recording reports its state after the request', () => {
    const { target, tracker } = tracked();

    tracker.recordingRequested('idle');
    tracker.stateChanged('recording');

    expect(target.remember).toHaveBeenCalledTimes(1);
  });

  it('remembers a recording that started from the window, which had no request', () => {
    const { target, tracker } = tracked();

    tracker.stateChanged('recording');

    expect(target.remember).toHaveBeenCalledTimes(1);
  });

  it('remembers every new recording, and never when the state leaves recording', () => {
    const { target, tracker } = tracked();

    tracker.recordingRequested('idle');
    tracker.stateChanged('recording');
    tracker.stateChanged('transcribing');
    tracker.stateChanged('idle');
    expect(target.remember).toHaveBeenCalledTimes(1);

    tracker.recordingRequested('idle');
    tracker.stateChanged('recording');
    expect(target.remember).toHaveBeenCalledTimes(2);
  });

  it('forgets the app on cancel, and remembers again for the next recording', () => {
    const { target, tracker } = tracked();
    tracker.recordingRequested('idle');
    tracker.stateChanged('recording');

    tracker.cancelled();
    tracker.stateChanged('idle');
    tracker.recordingRequested('idle');

    expect(target.forget).toHaveBeenCalledTimes(1);
    expect(target.remember).toHaveBeenCalledTimes(2);
  });

  it('pastes into the app in front, not into dotanote, for a recording started from the window', async () => {
    // The click on the record button happens with dotanote in front, then the user moves on.
    const helper = fakeHelper({ frontmost: [`${OWN_PID} com.dotanote.app`, `${MAIL_PID} com.apple.mail`] });
    const pasteTarget = target(helper);
    const tracker = pasteTargetModule.createPasteTargetTracker(pasteTarget);

    tracker.stateChanged('recording');
    tracker.stateChanged('transcribing');
    const result = await pasteTarget.pasteInto();

    expect(result).toEqual({ pasted: true });
    // No app was remembered, so nothing is brought to the front: the paste goes to whatever is there.
    expect(helper.calls.map((call) => call[0])).toEqual(['frontmost', 'paste']);
    expect(helper.calls[1]).toEqual(['paste']);
  });

  it('never throws when the remembering fails', async () => {
    const target = { remember: vi.fn(() => Promise.reject(new Error('boom'))), forget: vi.fn() };
    const tracker = pasteTargetModule.createPasteTargetTracker(target);

    expect(() => tracker.recordingRequested('idle')).not.toThrow();
    await Promise.resolve();
  });
});
