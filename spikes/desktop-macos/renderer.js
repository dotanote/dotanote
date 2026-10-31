'use strict';

const TARGET_SAMPLE_RATE = 16000;

let isRecording = false;
let mediaStream = null;
let audioContext = null;
let sourceNode = null;
let workletNode = null;
let outputGain = null;
let recordedChunks = [];

function updateStatus(message) {
  document.getElementById('status').textContent = message;
  window.desktopDictation.reportStatus(message);
}

function concatenateChunks(chunks) {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const samples = new Float32Array(totalLength);
  let offset = 0;

  for (const chunk of chunks) {
    samples.set(chunk, offset);
    offset += chunk.length;
  }

  return samples;
}

async function resampleTo16k(samples, inputSampleRate) {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    return samples;
  }

  const outputLength = Math.max(
    1,
    Math.ceil((samples.length * TARGET_SAMPLE_RATE) / inputSampleRate),
  );
  const offlineContext = new OfflineAudioContext(
    1,
    outputLength,
    TARGET_SAMPLE_RATE,
  );
  const inputBuffer = offlineContext.createBuffer(
    1,
    samples.length,
    inputSampleRate,
  );
  inputBuffer.copyToChannel(samples, 0);

  const offlineSource = offlineContext.createBufferSource();
  offlineSource.buffer = inputBuffer;
  offlineSource.connect(offlineContext.destination);
  offlineSource.start();

  const rendered = await offlineContext.startRendering();
  return new Float32Array(rendered.getChannelData(0));
}

async function startRecording() {
  if (isRecording) {
    return;
  }

  isRecording = true;
  recordedChunks = [];

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: { ideal: 1 },
        sampleRate: { ideal: TARGET_SAMPLE_RATE },
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    audioContext = new AudioContext();
    await audioContext.resume();
    await audioContext.audioWorklet.addModule('./recorder-worklet.js');

    sourceNode = audioContext.createMediaStreamSource(mediaStream);
    workletNode = new AudioWorkletNode(audioContext, 'pcm-recorder', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    outputGain = audioContext.createGain();
    outputGain.gain.value = 0;

    workletNode.port.onmessage = (event) => {
      recordedChunks.push(new Float32Array(event.data));
    };

    sourceNode.connect(workletNode);
    workletNode.connect(outputGain);
    outputGain.connect(audioContext.destination);
    updateStatus(
      `Recording (${audioContext.sampleRate} Hz, ${mediaStream.getAudioTracks().length} track)`,
    );
  } catch (error) {
    isRecording = false;
    updateStatus(`Microphone error: ${error.message}`);
  }
}

async function stopRecording() {
  if (!isRecording) {
    return;
  }

  isRecording = false;
  updateStatus('Transcribing');

  try {
    sourceNode?.disconnect();
    workletNode?.disconnect();
    outputGain?.disconnect();
    for (const track of mediaStream?.getAudioTracks() ?? []) {
      track.stop();
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    await audioContext?.close();

    const recordedSamples = concatenateChunks(recordedChunks);
    const normalizedSamples = await resampleTo16k(
      recordedSamples,
      audioContext?.sampleRate ?? TARGET_SAMPLE_RATE,
    );

    if (normalizedSamples.length === 0) {
      throw new Error('No audio samples were captured');
    }

    const result = await window.desktopDictation.transcribe(
      normalizedSamples.buffer,
    );
    updateStatus(`Pasted: ${result.text}`);
  } catch (error) {
    updateStatus(`Dictation error: ${error.message}`);
  } finally {
    mediaStream = null;
    audioContext = null;
    sourceNode = null;
    workletNode = null;
    outputGain = null;
    recordedChunks = [];
  }
}

async function toggleRecording() {
  if (isRecording) {
    await stopRecording();
  } else {
    await startRecording();
  }
}

window.desktopDictation.onToggle(() => {
  void toggleRecording();
});

updateStatus('Idle');
