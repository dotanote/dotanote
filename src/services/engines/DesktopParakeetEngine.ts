import { AudioContextLike, decodeBlobToMono16k } from '../../lib/audio';
import { DesktopBridge, ModelMetadata, TranscriptionEngine } from '../../types';
import { modelNotReadyMessage } from './desktopStatus';

/** Name of the on-device model, as shown in the history metadata (S1). */
export const DESKTOP_MODEL_NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';

/** Provider name shown in the history metadata. */
export const DESKTOP_PROVIDER_NAME = 'Local (sherpa-onnx)';

/**
 * Raised when the desktop app is asked to transcribe before the local model
 * is ready. The orchestrator catches it and falls back to the cloud engines
 * when the user entered a key (S1, S8).
 */
export class DesktopModelNotReadyError extends Error {
  constructor(message = 'The local speech model is not ready yet.') {
    super(message);
    this.name = 'DesktopModelNotReadyError';
  }
}

/**
 * On-device transcription for the Electron build (task T5.2).
 *
 * The renderer decodes the recording, downmixes and resamples it to 16 kHz
 * mono (task T4.1) and sends the samples over IPC. The main process keeps a
 * single `sherpa-onnx` recognizer in memory and returns the transcript.
 */
export class DesktopParakeetEngine implements TranscriptionEngine {
  readonly name = 'Parakeet (Local)';

  constructor(
    private readonly bridge: DesktopBridge,
    private readonly createAudioContext?: () => AudioContextLike
  ) {}

  async transcribe(
    audioBlob: Blob,
    _languagePrompt: string
  ): Promise<{ text: string; metadata: ModelMetadata }> {
    const status = await this.bridge.getModelStatus();
    if (status.status !== 'ready') {
      // The orchestrator catches this and falls back to the cloud engines
      // when the user entered a key (S13).
      throw new DesktopModelNotReadyError(modelNotReadyMessage(status));
    }

    const samples = await decodeBlobToMono16k(audioBlob, this.createAudioContext);
    if (samples.length === 0) {
      throw new Error('The recording did not contain any audio samples.');
    }

    const result = await this.bridge.transcribe(samples);

    return {
      text: result.text,
      metadata: {
        modelName: result.metadata?.modelName ?? DESKTOP_MODEL_NAME,
        providerName: result.metadata?.providerName ?? DESKTOP_PROVIDER_NAME,
      },
    };
  }
}
