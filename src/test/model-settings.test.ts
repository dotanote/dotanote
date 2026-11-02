import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);

interface ModelSettingsModule {
  SETTINGS_FILE_PATH: string[];
  resolveSettingsPath(userDataPath: string): string;
  readSelectedModelId(userDataPath: string): string;
  writeSelectedModelId(userDataPath: string, modelId: string): string;
}

const modelSettings = require('../../electron/model-settings.cjs') as ModelSettingsModule;

const V3_ID = 'parakeet-tdt-0.6b-v3-int8';
const ULTRA_ID = 'parakeet-ultra-int8';
const NEMOTRON_ID = 'nemotron-3.5-streaming-560ms-int8';

function createScratchDirectory(): string {
  return mkdtempSync(join(tmpdir(), 'dotanote-settings-'));
}

describe('the chosen model', () => {
  it('remembers the model the user chose', () => {
    const scratch = createScratchDirectory();
    try {
      const filePath = modelSettings.writeSelectedModelId(scratch, ULTRA_ID);

      expect(filePath).toBe(join(scratch, 'settings', 'local-model.json'));
      expect(modelSettings.readSelectedModelId(scratch)).toBe(ULTRA_ID);
      expect(JSON.parse(readFileSync(filePath, 'utf8'))).toEqual({ modelId: ULTRA_ID });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('falls back to the default model when nothing was chosen yet', () => {
    const scratch = createScratchDirectory();
    try {
      expect(modelSettings.readSelectedModelId(scratch)).toBe(V3_ID);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('falls back to the default model when the file is broken', () => {
    const scratch = createScratchDirectory();
    try {
      mkdirSync(join(scratch, 'settings'), { recursive: true });
      writeFileSync(join(scratch, 'settings', 'local-model.json'), 'not json');

      expect(modelSettings.readSelectedModelId(scratch)).toBe(V3_ID);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('falls back to the default model when the id is unknown', () => {
    const scratch = createScratchDirectory();
    try {
      modelSettings.writeSelectedModelId(scratch, 'a-model-that-does-not-exist');

      expect(modelSettings.readSelectedModelId(scratch)).toBe(V3_ID);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('falls back to the default model when the adapter cannot run the model', () => {
    const scratch = createScratchDirectory();
    try {
      modelSettings.writeSelectedModelId(scratch, NEMOTRON_ID);

      expect(modelSettings.readSelectedModelId(scratch)).toBe(V3_ID);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('falls back to the default model when the file holds no id', () => {
    const scratch = createScratchDirectory();
    try {
      mkdirSync(join(scratch, 'settings'), { recursive: true });
      writeFileSync(join(scratch, 'settings', 'local-model.json'), JSON.stringify({ other: 1 }));

      expect(modelSettings.readSelectedModelId(scratch)).toBe(V3_ID);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
