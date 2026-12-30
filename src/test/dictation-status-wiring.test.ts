import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const electron = join(__dirname, '..', '..', 'electron');
const main = readFileSync(join(electron, 'main.cjs'), 'utf8');
const preload = readFileSync(join(electron, 'preload.cjs'), 'utf8');

const CHANNEL = "dictationSettingsChanged: 'dotanote:dictation-settings-changed'";

/** The source of one function or handler, up to the next top-level declaration. */
function bodyOf(source: string, start: string): string {
  const from = source.indexOf(start);
  expect(from, `${start} exists`).toBeGreaterThanOrEqual(0);
  const rest = source.slice(from + start.length);
  const end = rest.search(/\n(?:\}\)?;?|function |async function |const [a-zA-Z]+ = )/);
  return rest.slice(0, end === -1 ? undefined : end);
}

describe('the dictation settings pushed to the window', () => {
  it('declares the channel on both sides of the bridge', () => {
    expect(main).toContain(CHANNEL);
    expect(preload).toContain(CHANNEL);
  });

  it('lets the window listen and stop listening', () => {
    const listener = bodyOf(preload, 'onDictationSettings(listener) {');
    expect(listener).toContain('CHANNELS.dictationSettingsChanged');
    expect(listener).toContain('listener(settings)');
    expect(listener).toContain('removeListener');
  });

  it('sends the same state the window asks for', () => {
    const publish = bodyOf(main, 'function publishDictationState() {');
    expect(publish).toContain('sendToWindow(CHANNELS.dictationSettingsChanged, getDictationState())');
  });

  it('publishes after the Fn helper stops', () => {
    expect(bodyOf(main, 'const fnKeyMonitor = createFnKeyMonitor({')).toMatch(
      /handleFnExit\(reason\);\s*publishDictationState\(\)/
    );
  });

  it('publishes when the Fn key is lost and when the shortcut is applied at startup', () => {
    expect(bodyOf(main, 'const dictationController = createDictationController({')).toContain(
      'publishDictationState()'
    );
    expect(bodyOf(main, 'async function startDictation() {')).toContain('publishDictationState()');
  });

  it('publishes after a settings update, and not after a refused one', () => {
    const update = bodyOf(main, 'ipcMain.handle(CHANNELS.updateDictationSettings');
    const refused = update.indexOf('return { settings: getDictationState(), error: applied.error }');
    expect(update.indexOf('publishDictationState()')).toBeGreaterThan(refused);
    expect(update).toMatch(/writeDictationSettings\([^;]*\);\s*publishDictationState\(\);/);
  });
});
