'use strict';

class PcmRecorderProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const channels = inputs[0];
    if (!channels || channels.length === 0 || channels[0].length === 0) {
      return true;
    }

    const frameCount = channels[0].length;
    const mono = new Float32Array(frameCount);

    for (const channel of channels) {
      for (let frame = 0; frame < frameCount; frame += 1) {
        mono[frame] += channel[frame] / channels.length;
      }
    }

    this.port.postMessage(mono.buffer, [mono.buffer]);
    return true;
  }
}

registerProcessor('pcm-recorder', PcmRecorderProcessor);
