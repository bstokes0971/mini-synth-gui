// Audio host: runs the engine in an AudioWorklet when possible, otherwise on the
// main thread through a ScriptProcessorNode. Either way the UI talks to it with
// the same small message protocol.
import { SynthEngine } from './dsp/engine.js';

export class AudioHost {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.analyser = null;
    this.mode = 'off';
    this.pending = [];
    this.onStatus = () => {};
    this.onState = () => {};
    this.starting = null;
  }

  get running() { return this.ctx && this.ctx.state === 'running'; }

  // Must be called from a user gesture the first time. getParams supplies the
  // full patch, which is sent before any notes queued while audio was starting.
  start(getParams) {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.unlock();
      return this.starting;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return Promise.reject(new Error('Web Audio is not supported in this browser.'));
    // iPhone: play through the ringer/silent switch like a music app would.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* not supported */ }
    this.ctx = new Ctx({ latencyHint: 'interactive' });
    this.ctx.addEventListener?.('statechange', () => this.onState(this.ctx.state));
    this.unlock();
    this.starting = this.connect().then(() => {
      this.send({ t: 'ps', v: getParams() });
      for (const m of this.pending) if (m.t !== 'p' && m.t !== 'ps') this.send(m);
      this.pending = [];
    });
    return this.starting;
  }

  // Resume the context and play one silent sample. Mobile Safari only lets audio
  // start inside a real gesture (finger lift / click), and older versions also
  // need a sound to be started in that same handler.
  unlock() {
    const ctx = this.ctx;
    if (!ctx) return;
    try { ctx.resume(); } catch { /* ignored */ }
    try {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
    } catch { /* ignored */ }
  }

  async connect() {
    const ctx = this.ctx;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0;
    this.analyser.connect(ctx.destination);

    let lastError = new Error('AudioWorklet is not supported');
    if (ctx.audioWorklet) {
      for (const url of workletUrls()) {
        try {
          await ctx.audioWorklet.addModule(url);
          this.node = new AudioWorkletNode(ctx, 'mini-synth', { numberOfInputs: 0, outputChannelCount: [2] });
          this.node.port.onmessage = (e) => { if (e.data.t === 'status') this.onStatus(e.data.s); };
          this.mode = 'worklet';
          break;
        } catch (err) {
          lastError = err;
        }
      }
    }
    if (this.mode !== 'worklet') {
      console.warn('AudioWorklet unavailable, using main-thread fallback:', lastError);
      this.startFallback();
    }
    this.node.connect(this.analyser);
  }

  startFallback() {
    const ctx = this.ctx;
    const engine = new SynthEngine(ctx.sampleRate);
    const node = ctx.createScriptProcessor(1024, 0, 2);
    let blocks = 0;
    node.onaudioprocess = (e) => {
      const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1);
      engine.process(L, R, L.length);
      if (++blocks >= 2) { blocks = 0; this.onStatus(engine.status()); }
    };
    this.fallbackEngine = engine;
    this.node = node;
    this.mode = 'fallback';
  }

  send(msg) {
    if (this.mode === 'worklet') this.node.port.postMessage(msg);
    else if (this.mode === 'fallback') this.fallbackEngine.handle(msg);
    else if (msg.t !== 'p' && msg.t !== 'ps') this.pending.push(msg);
  }

  get latencyMs() {
    if (!this.ctx) return 0;
    return Math.round(((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000);
  }
}

// In the single-file build the worklet source is inlined as a string and loaded
// from a blob (or data) URL; in development it is loaded as a module from disk.
function workletUrls() {
  // eslint-disable-next-line no-undef
  if (typeof __WORKLET_SOURCE__ !== 'undefined') {
    // eslint-disable-next-line no-undef
    const src = __WORKLET_SOURCE__;
    const urls = [];
    try { urls.push(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); } catch { /* no blob URLs */ }
    urls.push(`data:text/javascript;base64,${btoa(unescape(encodeURIComponent(src)))}`);
    return urls;
  }
  return [new URL('./dsp/worklet.js', import.meta.url).href];
}
