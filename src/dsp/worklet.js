// AudioWorklet wrapper around the synth engine. Runs on the browser's audio thread.
import { SynthEngine } from './engine.js';

class MiniSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = new SynthEngine(sampleRate);
    this.blocks = 0;
    this.port.onmessage = (e) => this.engine.handle(e.data);
  }

  process(inputs, outputs) {
    const out = outputs[0];
    if (!out || !out[0]) return true;
    this.engine.process(out[0], out[1] || out[0], out[0].length);
    // ~30 status updates per second for meters and key highlights.
    if (++this.blocks >= Math.round(sampleRate / 128 / 30)) {
      this.blocks = 0;
      this.port.postMessage({ t: 'status', s: this.engine.status() });
    }
    return true;
  }
}

registerProcessor('mini-synth', MiniSynthProcessor);
