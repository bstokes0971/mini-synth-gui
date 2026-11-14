// CPU benchmark: how much faster than real time the engine renders under load.
// A realtime factor of 10x means one second of audio takes 100 ms of one CPU core.
import { SynthEngine } from '../src/dsp/engine.js';

const sr = 48000;
const block = 128;
const seconds = 5;

function bench(label, params, notes) {
  const e = new SynthEngine(sr);
  e.setParams(params);
  const L = new Float32Array(block), R = new Float32Array(block);
  // warm up the JIT
  notes.forEach((n) => e.noteOn(n, 0.9));
  for (let i = 0; i < 200; i++) e.process(L, R, block);
  const t0 = performance.now();
  const blocks = Math.round((sr * seconds) / block);
  for (let i = 0; i < blocks; i++) e.process(L, R, block);
  const ms = performance.now() - t0;
  const rtf = (seconds * 1000) / ms;
  const load = 100 / rtf;
  console.log(`${label.padEnd(42)} ${rtf.toFixed(1).padStart(6)}x realtime  (~${load.toFixed(1)}% of one core)`);
  return rtf;
}

const chord8 = [48, 52, 55, 59, 60, 64, 67, 71];
const chord16 = [36, 40, 43, 47, 48, 52, 55, 59, 60, 64, 67, 71, 72, 76, 79, 83];

bench('8 voices, default patch', {}, chord8);
bench('8 voices, 2-pole filter + all FX', { filterType: 1, chorusMix: 0.5, delayMix: 0.3, reverbMix: 0.3 }, chord8);
bench('8 voices x 7 unison, all FX', { unison: 7, chorusMix: 0.5, delayMix: 0.3, reverbMix: 0.3 }, chord8);
const worst = bench('16 voices x 7 unison, all FX, noise, sub', {
  polyphony: 16, unison: 7, subLevel: 0.5, noiseLevel: 0.2, osc2Sync: 1,
  chorusMix: 0.5, delayMix: 0.3, reverbMix: 0.3, driveAmt: 0.5, lfoFilter: 0.5, lfoPitch: 0.3,
}, chord16);

if (worst < 3) {
  console.error('Worst case is under 3x realtime; risk of audio dropouts.');
  process.exitCode = 1;
}
