import { createRequire } from 'node:module';
import { describe, it, expect, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface Detector {
  acceptWaveform(samples: Float32Array): void;
  isEmpty(): boolean;
  front(external: boolean): { start: number; samples: Float32Array };
  pop(): void;
  flush(): void;
}

interface VadModule {
  VAD_MODEL: { name: string; url: string; bytes: number; sha256: string };
  SEGMENT_GAP_SECONDS: number;
  vadModelPath(userDataPath: string): string;
  isVadModelInstalled(userDataPath: string, stat?: (path: string) => { size: number }): boolean;
  trimSilence(samples: Float32Array, detector: Detector): { samples: Float32Array; speech: boolean };
  downloadVadModel(options: {
    userDataPath: string;
    download: (options: { url: string; destination: string }) => Promise<void>;
    hashFile: (path: string) => Promise<string>;
    fileSystem: {
      mkdirSync: (path: string, options: unknown) => void;
      renameSync: (from: string, to: string) => void;
      unlinkSync: (path: string) => void;
    };
  }): Promise<{ ok: boolean; error?: string }>;
  createVadService(options: {
    getUserDataPath: () => string;
    isInstalled?: (userDataPath: string) => boolean;
    createDetector: (modelPath: string) => Detector;
  }): {
    isAvailable(): boolean;
    process(samples: Float32Array): { samples: Float32Array; speech: boolean; available: boolean };
  };
}

const vad = require('../../electron/vad.cjs') as VadModule;

const WINDOW = 512;

/** A detector that reports the given segments once enough audio has arrived. */
function scriptedDetector(segments: Float32Array[], emitAfterWindow = 3): Detector {
  const queue: Float32Array[] = [];
  let windows = 0;
  let pending = [...segments];
  return {
    acceptWaveform: () => {
      windows += 1;
      if (windows === emitAfterWindow && pending.length > 0) {
        queue.push(pending.shift() as Float32Array);
      }
    },
    isEmpty: () => queue.length === 0,
    front: () => ({ start: 0, samples: queue[0] }),
    pop: () => {
      queue.shift();
    },
    flush: () => {
      queue.push(...pending);
      pending = [];
    },
  };
}

describe('the voice detection model pin', () => {
  it('points at the official sherpa-onnx release with a SHA-256', () => {
    expect(vad.VAD_MODEL.name).toBe('silero_vad.onnx');
    expect(vad.VAD_MODEL.url).toBe(
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx'
    );
    expect(vad.VAD_MODEL.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(vad.VAD_MODEL.bytes).toBeGreaterThan(0);
  });

  it('lives in the models folder of the app', () => {
    expect(vad.vadModelPath('/data')).toBe('/data/models/silero-vad/silero_vad.onnx');
  });

  it('is installed only when the file has the pinned size', () => {
    expect(vad.isVadModelInstalled('/data', () => ({ size: vad.VAD_MODEL.bytes }))).toBe(true);
    expect(vad.isVadModelInstalled('/data', () => ({ size: 10 }))).toBe(false);
    expect(
      vad.isVadModelInstalled('/data', () => {
        throw new Error('ENOENT');
      })
    ).toBe(false);
  });
});

describe('trimming silence', () => {
  it('joins the speech segments with a short gap and drops the rest', () => {
    const first = new Float32Array(1000).fill(0.5);
    const second = new Float32Array(500).fill(0.25);
    const recording = new Float32Array(WINDOW * 10);

    const result = vad.trimSilence(recording, scriptedDetector([first, second], 3));

    const gap = Math.round(16000 * vad.SEGMENT_GAP_SECONDS);
    expect(result.speech).toBe(true);
    expect(result.samples).toHaveLength(1000 + gap + 500);
    expect(result.samples[0]).toBe(0.5);
    expect(result.samples[1000]).toBe(0);
    expect(result.samples[1000 + gap]).toBe(0.25);
  });

  it('keeps a segment the detector only releases on flush', () => {
    const tail = new Float32Array(300).fill(1);

    const result = vad.trimSilence(new Float32Array(WINDOW), scriptedDetector([tail], 99));

    expect(result.speech).toBe(true);
    expect(result.samples).toHaveLength(300);
  });

  it('reports no speech for a silent recording', () => {
    const result = vad.trimSilence(new Float32Array(WINDOW * 4), scriptedDetector([]));

    expect(result).toEqual({ samples: new Float32Array(0), speech: false });
  });

  it('feeds the detector whole windows and ignores a tail shorter than one', () => {
    const accept = vi.fn();
    const detector: Detector = {
      ...scriptedDetector([]),
      acceptWaveform: accept,
    };

    vad.trimSilence(new Float32Array(WINDOW * 2 + 100), detector);

    expect(accept).toHaveBeenCalledTimes(2);
    expect(accept.mock.calls[0][0]).toHaveLength(WINDOW);
  });

  it('reports no speech for a recording shorter than one window', () => {
    expect(vad.trimSilence(new Float32Array(100), scriptedDetector([])).speech).toBe(false);
  });
});

describe('the voice detection service', () => {
  const recording = new Float32Array(WINDOW * 4);

  it('lets the recording through untouched when the model is missing', () => {
    const createDetector = vi.fn();
    const service = vad.createVadService({
      getUserDataPath: () => '/data',
      isInstalled: () => false,
      createDetector,
    });

    expect(service.isAvailable()).toBe(false);
    expect(service.process(recording)).toEqual({ samples: recording, speech: true, available: false });
    expect(createDetector).not.toHaveBeenCalled();
  });

  it('trims with the installed model', () => {
    const segment = new Float32Array(200).fill(0.3);
    const createDetector = vi.fn(() => scriptedDetector([segment], 1));
    const service = vad.createVadService({
      getUserDataPath: () => '/data',
      isInstalled: () => true,
      createDetector,
    });

    const result = service.process(recording);

    expect(createDetector).toHaveBeenCalledWith('/data/models/silero-vad/silero_vad.onnx');
    expect(result.available).toBe(true);
    expect(result.speech).toBe(true);
    expect(result.samples).toHaveLength(200);
  });

  it('says there was no speech in silence', () => {
    const service = vad.createVadService({
      getUserDataPath: () => '/data',
      isInstalled: () => true,
      createDetector: () => scriptedDetector([]),
    });

    expect(service.process(recording)).toMatchObject({ speech: false, available: true });
  });

  it('notices a model that was installed after the service was created', () => {
    let installed = false;
    const service = vad.createVadService({
      getUserDataPath: () => '/data',
      isInstalled: () => installed,
      createDetector: () => scriptedDetector([]),
    });

    expect(service.isAvailable()).toBe(false);
    installed = true;
    expect(service.isAvailable()).toBe(true);
  });
});

describe('downloading the voice detection model', () => {
  function setup(digest: string, downloadError?: Error) {
    const fileSystem = {
      mkdirSync: vi.fn(),
      renameSync: vi.fn(),
      unlinkSync: vi.fn(),
    };
    const download = vi.fn(async () => {
      if (downloadError) throw downloadError;
    });
    const hashFile = vi.fn(async () => digest);
    return { fileSystem, download, hashFile };
  }

  it('moves the file into place once its digest matches the pin', async () => {
    const { fileSystem, download, hashFile } = setup(vad.VAD_MODEL.sha256);

    const result = await vad.downloadVadModel({ userDataPath: '/data', download, hashFile, fileSystem });

    expect(result).toEqual({ ok: true });
    expect(download).toHaveBeenCalledWith({
      url: vad.VAD_MODEL.url,
      destination: '/data/models/silero-vad/silero_vad.onnx.part',
    });
    expect(fileSystem.renameSync).toHaveBeenCalledWith(
      '/data/models/silero-vad/silero_vad.onnx.part',
      '/data/models/silero-vad/silero_vad.onnx'
    );
  });

  it('refuses a file with the wrong digest and keeps nothing', async () => {
    const { fileSystem, download, hashFile } = setup('0'.repeat(64));

    const result = await vad.downloadVadModel({ userDataPath: '/data', download, hashFile, fileSystem });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/checksum/);
    expect(fileSystem.renameSync).not.toHaveBeenCalled();
    expect(fileSystem.unlinkSync).toHaveBeenCalledWith('/data/models/silero-vad/silero_vad.onnx.part');
  });

  it('reports a failed download without installing anything', async () => {
    const { fileSystem, download, hashFile } = setup('', new Error('offline'));

    const result = await vad.downloadVadModel({ userDataPath: '/data', download, hashFile, fileSystem });

    expect(result).toEqual({ ok: false, error: 'offline' });
    expect(fileSystem.renameSync).not.toHaveBeenCalled();
  });
});
