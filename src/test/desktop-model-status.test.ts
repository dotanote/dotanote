import { describe, expect, it } from 'vitest';

import { loadExperimentalCloud, saveExperimentalCloud } from '../desktop/experimental';
import { languageChips, megabytes, modelDescription } from '../desktop/model-copy';
import { footerStatus, hasNoModel } from '../desktop/model-status';
import { DesktopModelCatalog, DesktopModelCatalogEntry } from '../types';

const LICENSE = { id: 'MIT', name: 'MIT', url: 'https://example.com', attribution: 'x' };

function entry(
  modelId: string,
  status: DesktopModelCatalogEntry['status'],
  extra: Partial<DesktopModelCatalogEntry> = {}
): DesktopModelCatalogEntry {
  return {
    modelId,
    displayName: `Model ${modelId}`,
    kind: 'offline',
    status,
    license: LICENSE,
    ...extra,
  };
}

function catalog(
  activeModelId: string,
  models: DesktopModelCatalogEntry[]
): DesktopModelCatalog {
  return { defaultModelId: 'a', activeModelId, activeModelName: 'x', models };
}

describe('footer status', () => {
  it('says Ready for a loaded model', () => {
    expect(footerStatus(catalog('a', [entry('a', 'ready')]))).toEqual({
      modelName: 'Model a',
      text: 'Ready',
      tone: 'ok',
    });
  });

  it('shows the download percentage', () => {
    const status = footerStatus(catalog('a', [entry('a', 'downloading', { progress: 0.426 })]));

    expect(status).toMatchObject({ text: 'Downloading 43%', tone: 'busy' });
  });

  it.each(['extracting', 'verifying', 'loading'] as const)('says Loading model… while %s', (state) => {
    expect(footerStatus(catalog('a', [entry('a', state)])).text).toBe('Loading model…');
  });

  it('says Model unavailable when the active model failed', () => {
    const status = footerStatus(catalog('a', [entry('a', 'error')]));

    expect(status).toMatchObject({ text: 'Model unavailable', tone: 'error' });
  });

  it('asks for a download when no model is installed', () => {
    const status = footerStatus(catalog('a', [entry('a', 'not-installed'), entry('b', 'not-installed')]));

    expect(status.text).toBe('No model yet. Download one in Models.');
  });

  it('waits quietly until the catalog is known', () => {
    expect(footerStatus(null).text).toBe('Loading model…');
  });
});

describe('no model', () => {
  it('is false until the catalog is known', () => {
    expect(hasNoModel(null)).toBe(false);
  });

  it('is false when one model is installed, even if it is not the active one', () => {
    expect(hasNoModel(catalog('a', [entry('a', 'not-installed'), entry('b', 'installed')]))).toBe(
      false
    );
  });

  it('is false while a model downloads', () => {
    expect(hasNoModel(catalog('a', [entry('a', 'downloading')]))).toBe(false);
  });

  it('is true when every model is missing or failed', () => {
    expect(hasNoModel(catalog('a', [entry('a', 'error'), entry('b', 'not-installed')]))).toBe(true);
  });
});

describe('model copy', () => {
  it('lists only Spanish, English and Catalan, in that order', () => {
    expect(languageChips(['auto', 'ca', 'en', 'es', 'fr'])).toEqual(['Spanish', 'English', 'Catalan']);
    expect(languageChips(['auto', 'en'])).toEqual(['English']);
    expect(languageChips(undefined)).toEqual([]);
  });

  it('describes the models of the catalog and nothing else', () => {
    expect(modelDescription('parakeet-tdt-0.6b-v3-int8')).not.toBe('');
    expect(modelDescription('unknown')).toBe('');
  });

  it('rounds the size to whole megabytes', () => {
    expect(megabytes(670478772)).toBe(639);
    expect(megabytes(undefined)).toBe(0);
  });
});

describe('experimental flag', () => {
  it('is off by default and remembers the choice', () => {
    localStorage.clear();
    expect(loadExperimentalCloud()).toBe(false);

    saveExperimentalCloud(true);
    expect(loadExperimentalCloud()).toBe(true);

    saveExperimentalCloud(false);
    expect(loadExperimentalCloud()).toBe(false);
  });
});
