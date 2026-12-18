import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const main = readFileSync(join(__dirname, '..', '..', 'electron', 'main.cjs'), 'utf8');

/** The body of a top-level function of main.cjs. */
function bodyOf(name: string): string {
  const start = main.indexOf(`function ${name}(`);
  expect(start).toBeGreaterThan(-1);
  const end = main.indexOf('\n}\n', start);
  return main.slice(start, end);
}

describe('window behaviour of the main process', () => {
  it('restores a minimized window before it shows and focuses it', () => {
    const body = bodyOf('showWindow');

    expect(body).toContain('mainWindow.isMinimized()');
    expect(body.indexOf('mainWindow.restore()')).toBeGreaterThan(-1);
    expect(body.indexOf('mainWindow.restore()')).toBeLessThan(body.indexOf('mainWindow.show()'));
    expect(body).toContain('mainWindow.focus()');
  });

  it('opens the window only from the menu bar, a second launch or a Dock click', () => {
    const sites = main
      .split('\n')
      .filter((line) => /\bshowWindow\b/.test(line) && !/function showWindow/.test(line))
      .map((line) => line.trim());

    expect(sites).toEqual([
      'onOpen: showWindow,',
      "app.on('second-instance', showWindow);",
      "app.on('activate', showWindow);",
    ]);
  });

  it('never shows or focuses the window while it handles a dictation, a notice or the history', () => {
    for (const name of ['sendNotice', 'sendToWindow', 'cancelRecording', 'cancelDictation']) {
      const body = bodyOf(name);
      expect(body).not.toMatch(/\.(show|showInactive|focus|restore|moveTop)\(/);
      expect(body).not.toContain('app.focus');
    }

    const handlers = main.slice(main.indexOf('function registerAppSettingsHandlers'));
    const dictationState = handlers.slice(
      handlers.indexOf('CHANNELS.dictationState'),
      handlers.indexOf('function getTrayState')
    );
    expect(dictationState).not.toMatch(/\.(show|focus|restore)\(/);
  });

  it('keeps the Dock icon while the window is minimized and drops it only when the window hides', () => {
    expect(main).toMatch(/on\('minimize', \(\) => void app\.dock\?\.show\(\)\)/);
    expect(main).toMatch(/on\('hide', \(\) => \{\s*if \(!isQuitting && !mainWindow\?\.isMinimized\(\)\) app\.dock\?\.hide\(\);/);
  });

  it('copies text in the main process after checking it', () => {
    expect(main).toMatch(/CHANNELS\.copyText, \(_event, text\) => \{\s*if \(typeof text !== 'string' \|\| text\.length > MAX_INSERT_TEXT_LENGTH\)/);
    expect(main).toContain('clipboard.writeText(text);');
  });
});
