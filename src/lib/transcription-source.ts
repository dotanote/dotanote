/**
 * Copy for the badge that says where the transcription runs.
 *
 * The app is free and has no accounts, so the badge never names a plan: it
 * only tells the user which engine does the transcription right now.
 */
export interface TranscriptionSource {
  /** The on-device model is loaded and does the transcription. */
  localModelReady: boolean;
  /** The user entered a key, so the cloud can do it. */
  hasCloudKeys: boolean;
}

export interface TranscriptionSourceCopy {
  title: string;
  subtitle: string;
}

export function describeTranscriptionSource(source: TranscriptionSource): TranscriptionSourceCopy {
  if (source.localModelReady) {
    return { title: 'Local model', subtitle: 'On this device' };
  }

  if (source.hasCloudKeys) {
    return { title: 'Your API keys', subtitle: 'In the cloud' };
  }

  return { title: 'No API keys', subtitle: 'Add one in Settings' };
}
