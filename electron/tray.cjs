'use strict';

const path = require('node:path');

const STATES = ['idle', 'recording', 'transcribing', 'loading', 'inactive'];

const STATUS_LABELS = {
  idle: 'Ready',
  recording: 'Recording...',
  transcribing: 'Transcribing...',
  loading: 'Loading model...',
  inactive: 'Not ready',
};

const LANGUAGE_LABELS = [
  ['auto', 'Auto-detect'],
  ['es', 'Spanish'],
  ['en', 'English'],
  ['ca', 'Catalan'],
];

const RECENT_LABEL_LENGTH = 48;

/**
 * Collapses a transcript to one line short enough for a menu item.
 *
 * A menu label that held a whole paragraph would make the menu unusable.
 */
function recentLabel(text) {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > RECENT_LABEL_LENGTH
    ? `${oneLine.slice(0, RECENT_LABEL_LENGTH - 3)}...`
    : oneLine;
}

const MAC_KEY_LABELS = { CommandOrControl: 'Cmd', Command: 'Cmd', Control: 'Ctrl', Alt: 'Option' };
const OTHER_KEY_LABELS = { CommandOrControl: 'Ctrl', Command: 'Meta', Control: 'Ctrl' };

/** The shortcut as the window names it, so the menu bar and the window agree. */
function describeShortcut(accelerator, mac) {
  if (accelerator === 'RightAlt') return 'Right Alt';
  const labels = mac ? MAC_KEY_LABELS : OTHER_KEY_LABELS;
  return accelerator
    .split('+')
    .map((part) => labels[part] ?? part)
    .join(' + ');
}

/**
 * The icon state: a model that is loading hides what the recorder is doing,
 * because dictation cannot start before it is ready. A shortcut that is not
 * active only shows while nothing is recording, since the recording itself
 * is what the user needs to see then.
 */
function resolveTrayState({ dictation, modelStatus, shortcutActive = true }) {
  if (modelStatus === 'loading' || modelStatus === 'verifying') return 'loading';
  if (dictation === 'recording') return 'recording';
  if (dictation === 'transcribing') return 'transcribing';
  return shortcutActive ? 'idle' : 'inactive';
}

/**
 * Everything the menu shows, from the pieces the main process owns.
 *
 * An inactive shortcut comes before a missing Accessibility permission,
 * because dictation cannot start at all; the permission only turns the paste
 * into a copy, which is why the status line must not hide it either.
 */
function buildTrayState({
  dictation,
  modelStatus,
  modelMessage,
  catalog,
  settings,
  vadNote,
  recent,
  historyCount = 0,
  accessibilityMissing,
  shortcutActive = true,
  accelerator = 'Fn',
  mac = process.platform === 'darwin',
}) {
  const status = resolveTrayState({ dictation, modelStatus, shortcutActive });

  let note = null;
  if (modelStatus === 'error') note = modelMessage || 'The model has an error';
  else if (modelStatus === 'downloading') note = 'Downloading the model';
  else if (!shortcutActive) note = `${describeShortcut(accelerator, mac)} is not active`;
  else if (accessibilityMissing) note = 'Allow Accessibility to paste';

  return {
    status,
    // `status` hides the recorder while the model loads, but a recording or
    // transcription in progress can still be cancelled.
    canCancel: dictation === 'recording' || dictation === 'transcribing',
    note,
    vadNote,
    settings,
    recent,
    historyCount: Math.max(historyCount, recent.length),
    languages: catalog.models.find((model) => model.modelId === catalog.activeModelId)
      ?.languages ?? ['auto'],
    models: catalog.models.map((model) => ({
      id: model.modelId,
      label: model.displayName,
      installed: model.status === 'installed' || model.status === 'ready',
      active: model.modelId === catalog.activeModelId,
      selectable: model.kind === 'offline',
    })),
  };
}

function modelItems(models, onSelectModel) {
  return models.map((model) => ({
    label: model.installed ? model.label : `${model.label} (downloads on first use)`,
    type: 'radio',
    checked: model.active,
    enabled: model.selectable,
    click: () => onSelectModel(model.id),
  }));
}

/**
 * The menu as a template for `Menu.buildFromTemplate`.
 *
 * Kept free of Electron so the content can be tested; the actions are the
 * only way the menu changes anything.
 */
function buildTrayMenu(state, actions) {
  const statusText = state.note
    ? `${STATUS_LABELS[state.status]} - ${state.note}`
    : STATUS_LABELS[state.status];

  const recent = state.recent.length
    ? state.recent.map((entry) => ({
        label: recentLabel(entry.text),
        click: () => actions.onCopyRecent(entry.text),
      }))
    : [{ label: 'No transcriptions yet', enabled: false }];

  const template = [
    { label: statusText, enabled: false },
    { type: 'separator' },
    ...(state.canCancel ? [{ label: 'Cancel', click: actions.onCancel }] : []),
    {
      label: 'Copy Last Transcript',
      enabled: state.recent.length > 0,
      click: () => actions.onCopyRecent(state.recent[0].text),
    },
    { label: 'Open dotanote', click: actions.onOpen },
    { type: 'separator' },
    { label: 'Model', submenu: modelItems(state.models, actions.onSelectModel) },
    {
      label: 'Language',
      submenu: LANGUAGE_LABELS.filter(([code]) => state.languages.includes(code)).map(
        ([code, label]) => ({
          label,
          type: 'radio',
          checked: state.settings.language === code,
          click: () => actions.onSelectLanguage(code),
        })
      ),
    },
    { type: 'separator' },
    {
      label: 'Voice detection (VAD)',
      type: 'checkbox',
      checked: state.settings.vad,
      click: (item) => actions.onToggle('vad', item.checked),
    },
  ];

  if (state.settings.vad && state.vadNote) {
    template.push({ label: state.vadNote, enabled: false });
  }

  template.push(
    {
      label: 'Remove filler words',
      type: 'checkbox',
      checked: state.settings.removeFillers,
      click: (item) => actions.onToggle('removeFillers', item.checked),
    },
    {
      label: 'Unload model after 5 min idle',
      type: 'checkbox',
      checked: state.settings.unloadAfterIdle,
      click: (item) => actions.onToggle('unloadAfterIdle', item.checked),
    },
    {
      label: 'Show recording pill',
      type: 'checkbox',
      checked: state.settings.showRecordingPill,
      click: (item) => actions.onToggle('showRecordingPill', item.checked),
    },
    { label: 'Move recording pill\u2026', click: actions.onMovePill },
    { type: 'separator' },
    { label: 'Recent transcriptions', submenu: recent },
    {
      label: 'Clear all history\u2026',
      enabled: (state.historyCount ?? 0) > 0,
      click: actions.onClearHistory,
    },
    { type: 'separator' },
    { label: 'Quit dotanote', click: actions.onQuit }
  );

  return template;
}

/** The menu bar item. Electron objects are injected so the wiring can be tested. */
function createTray({ Tray, Menu, nativeImage, assetsDir, getState, actions }) {
  let tray = null;

  function iconFor(status) {
    const image = nativeImage.createFromPath(path.join(assetsDir, `tray-${status}Template.png`));
    // Without this, a file name that lost its "Template" suffix would draw a black icon on a dark bar.
    image.setTemplateImage?.(true);
    return image;
  }

  function refresh() {
    const state = getState();
    if (tray === null) {
      tray = new Tray(iconFor(state.status));
    } else {
      tray.setImage(iconFor(state.status));
    }

    tray.setToolTip(`dotanote - ${STATUS_LABELS[state.status]}`);
    tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenu(state, actions)));
  }

  return {
    refresh,
    destroy() {
      tray?.destroy();
      tray = null;
    },
    isCreated: () => tray !== null,
  };
}

module.exports = {
  RECENT_LABEL_LENGTH,
  STATES,
  STATUS_LABELS,
  buildTrayMenu,
  buildTrayState,
  createTray,
  recentLabel,
  resolveTrayState,
};
