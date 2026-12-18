'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SOUND_FILES = Object.freeze({ start: 'sound-start.wav', stop: 'sound-stop.wav' });

/**
 * A child process cannot read inside app.asar, so a packaged sound is copied
 * next to the app data once and played from there.
 */
function materializeSound(file, cacheDir) {
  if (!file.includes('.asar')) {
    return file;
  }

  const copy = path.join(cacheDir, path.basename(file));
  if (!fs.existsSync(copy)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.copyFileSync(file, copy);
  }

  return copy;
}

/**
 * Plays the start and stop blips with `afplay`, which does not take focus.
 *
 * Fire and forget: a missing player or file must never get in the way of
 * dictation, so every failure is swallowed.
 */
function createSoundPlayer({
  execFile,
  platform,
  soundsDir,
  isEnabled,
  resolvePlayable = (file) => file,
}) {
  function play(cue) {
    if (platform !== 'darwin' || !isEnabled() || !SOUND_FILES[cue]) {
      return;
    }

    try {
      const file = resolvePlayable(path.join(soundsDir, SOUND_FILES[cue]));
      execFile('afplay', [file], () => undefined);
    } catch {
      // The sound is a nicety.
    }
  }

  return { play };
}

/**
 * Turns the recorder's state changes into sounds.
 *
 * A recording that is cancelled ends silently: the stop blip would suggest
 * the text is on its way.
 */
function createSoundCues({ player }) {
  let previous = 'idle';
  let cancelled = false;

  function onState(state) {
    if (state !== 'idle' && state !== 'recording' && state !== 'transcribing') {
      return;
    }
    if (state === previous) {
      // A cancel that found nothing to end must not silence the next recording.
      if (state === 'idle') cancelled = false;
      return;
    }

    if (state === 'recording') {
      player.play('start');
    } else if (previous === 'recording') {
      if (!cancelled) player.play('stop');
      cancelled = false;
    } else if (state === 'idle') {
      cancelled = false;
    }

    previous = state;
  }

  function markCancel() {
    cancelled = true;
  }

  return { onState, markCancel };
}

module.exports = { SOUND_FILES, createSoundCues, createSoundPlayer, materializeSound };
