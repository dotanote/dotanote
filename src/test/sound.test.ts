import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';

const require = createRequire(import.meta.url);

type Exec = (file: string, args: string[], callback: (error: Error | null) => void) => unknown;

interface Player {
  play(cue: 'start' | 'stop'): void;
}

interface Cues {
  onState(state: string): void;
  markCancel(): void;
}

interface SoundModule {
  SOUND_FILES: { start: string; stop: string };
  createSoundPlayer(deps: {
    execFile: Exec;
    platform: string;
    soundsDir: string;
    isEnabled: () => boolean;
    resolvePlayable?: (file: string) => string;
  }): Player;
  createSoundCues(deps: { player: Player }): Cues;
  materializeSound(file: string, cacheDir: string): string;
}

const sound = require('../../electron/sound.cjs') as SoundModule;

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function scratch() {
  const directory = mkdtempSync(join(tmpdir(), 'dotanote-sound-'));
  directories.push(directory);
  return directory;
}

function player(overrides: Partial<Parameters<SoundModule['createSoundPlayer']>[0]> = {}) {
  const execFile = vi.fn<Exec>((_file, _args, callback) => callback(null));
  const instance = sound.createSoundPlayer({
    execFile,
    platform: 'darwin',
    soundsDir: '/sounds',
    isEnabled: () => true,
    ...overrides,
  });
  return { instance, execFile };
}

describe('the sound player', () => {
  it('plays the start and stop files with afplay', () => {
    const { instance, execFile } = player();

    instance.play('start');
    instance.play('stop');

    expect(execFile).toHaveBeenNthCalledWith(
      1,
      'afplay',
      [join('/sounds', sound.SOUND_FILES.start)],
      expect.any(Function)
    );
    expect(execFile).toHaveBeenNthCalledWith(
      2,
      'afplay',
      [join('/sounds', sound.SOUND_FILES.stop)],
      expect.any(Function)
    );
  });

  it('plays nothing while the setting is off', () => {
    const { instance, execFile } = player({ isEnabled: () => false });
    instance.play('start');
    instance.play('stop');
    expect(execFile).not.toHaveBeenCalled();
  });

  it('plays nothing outside macOS', () => {
    const { instance, execFile } = player({ platform: 'linux' });
    instance.play('start');
    expect(execFile).not.toHaveBeenCalled();
  });

  it('follows the setting as it changes', () => {
    let enabled = false;
    const { instance, execFile } = player({ isEnabled: () => enabled });

    instance.play('start');
    enabled = true;
    instance.play('start');

    expect(execFile).toHaveBeenCalledTimes(1);
  });

  it('ignores a failing player and a throwing exec', () => {
    const failing = player({
      execFile: vi.fn<Exec>((_file, _args, callback) => callback(new Error('no afplay'))),
    });
    const throwing = player({
      execFile: vi.fn<Exec>(() => {
        throw new Error('spawn failed');
      }),
    });

    expect(() => failing.instance.play('start')).not.toThrow();
    expect(() => throwing.instance.play('stop')).not.toThrow();
  });

  it('plays the file the resolver gives, so a packaged archive path can be replaced', () => {
    const { instance, execFile } = player({ resolvePlayable: () => '/cache/start.wav' });
    instance.play('start');
    expect(execFile).toHaveBeenCalledWith('afplay', ['/cache/start.wav'], expect.any(Function));
  });

  it('does not play when the resolver fails', () => {
    const { instance, execFile } = player({
      resolvePlayable: () => {
        throw new Error('no copy');
      },
    });
    expect(() => instance.play('start')).not.toThrow();
    expect(execFile).not.toHaveBeenCalled();
  });
});

describe('the sound cues', () => {
  function cues() {
    const calls: string[] = [];
    const instance = sound.createSoundCues({ player: { play: (cue) => calls.push(cue) } });
    return { instance, calls };
  }

  it('plays start when recording begins and stop when it ends', () => {
    const { instance, calls } = cues();

    instance.onState('recording');
    instance.onState('transcribing');
    instance.onState('idle');

    expect(calls).toEqual(['start', 'stop']);
  });

  it('plays stop when a recording ends straight to idle', () => {
    const { instance, calls } = cues();
    instance.onState('recording');
    instance.onState('idle');
    expect(calls).toEqual(['start', 'stop']);
  });

  it('does not repeat a cue for a repeated state', () => {
    const { instance, calls } = cues();
    instance.onState('recording');
    instance.onState('recording');
    expect(calls).toEqual(['start']);
  });

  it('plays no stop sound for a cancelled recording', () => {
    const { instance, calls } = cues();

    instance.onState('recording');
    instance.markCancel();
    instance.onState('idle');

    expect(calls).toEqual(['start']);
  });

  it('plays the stop sound of the next recording after a cancel', () => {
    const { instance, calls } = cues();

    instance.onState('recording');
    instance.markCancel();
    instance.onState('idle');
    instance.onState('recording');
    instance.onState('transcribing');

    expect(calls).toEqual(['start', 'start', 'stop']);
  });

  it('forgets a cancel that arrived with no recording to end', () => {
    const { instance, calls } = cues();

    instance.markCancel();
    instance.onState('idle');
    instance.onState('recording');
    instance.onState('idle');

    expect(calls).toEqual(['start', 'stop']);
  });

  it('ignores states it does not know', () => {
    const { instance, calls } = cues();
    instance.onState('weird');
    expect(calls).toEqual([]);
  });
});

describe('materializing a sound from an archive path', () => {
  it('leaves an ordinary path alone', () => {
    expect(sound.materializeSound('/plain/start.wav', scratch())).toBe('/plain/start.wav');
  });

  it('copies a file inside app.asar into the cache and returns the copy', () => {
    const root = scratch();
    const inside = join(root, 'app.asar', 'electron', 'assets');
    mkdirSync(inside, { recursive: true });
    writeFileSync(join(inside, 'start.wav'), 'RIFF');
    const cache = join(root, 'cache');

    const copy = sound.materializeSound(join(inside, 'start.wav'), cache);

    expect(copy).toBe(join(cache, 'start.wav'));
    expect(existsSync(copy)).toBe(true);
    expect(readFileSync(copy, 'utf8')).toBe('RIFF');
  });
});
