// Render every factory preset playing a short phrase to WAV files in ./renders,
// and print loudness so presets can be balanced against each other.
//   npm run render            -> all presets
//   npm run render -- "Pluck" -> one preset
import { mkdirSync, writeFileSync } from 'node:fs';
import { SynthEngine } from '../src/dsp/engine.js';
import { PRESETS, presetToEngine } from '../src/presets.js';

const SR = 48000;
const BLOCK = 128;
const only = process.argv[2];

// Phrase: [startBeat, lengthBeats, notes[]] at 100 BPM; arp presets get held chords.
const PHRASES = {
  default: [[0, 1.5, [48, 55, 60, 64]], [2, 1.5, [45, 52, 57, 60]], [4, 1.5, [41, 48, 53, 57]], [6, 1.5, [43, 50, 55, 59]]],
  Lead: [[0, 0.5, [72]], [0.5, 0.5, [74]], [1, 1, [76]], [2, 0.5, [79]], [2.5, 0.5, [76]], [3, 2, [74]], [5.5, 0.5, [72]], [6, 2, [71]]],
  Bass: [[0, 0.5, [36]], [0.75, 0.25, [36]], [1, 0.5, [48]], [1.5, 0.5, [39]], [2, 0.5, [41]], [3, 0.5, [43]], [3.5, 0.5, [46]], [4, 1, [36]], [5, 0.5, [43]], [6, 1.5, [41]]],
  Arp: [[0, 3.8, [48, 55, 60, 63]], [4, 3.8, [44, 51, 56, 60]]],
  FX: [[0, 6, [60]]],
};

function phraseFor(preset) {
  return PHRASES[preset.category] || PHRASES.default;
}

function render(preset) {
  const e = new SynthEngine(SR);
  e.setParams(presetToEngine(preset));
  const bpm = preset.params.bpm || 100;
  const beat = 60 / bpm;
  const events = [];
  for (const [start, len, notes] of phraseFor(preset)) {
    for (const n of notes) {
      events.push({ at: start * beat, on: true, n });
      events.push({ at: (start + len) * beat, on: false, n });
    }
  }
  events.sort((a, b) => a.at - b.at || (a.on ? 1 : -1));
  const end = Math.max(...events.map((x) => x.at)) + 2.5;
  const total = Math.ceil((end * SR) / BLOCK) * BLOCK;
  const L = new Float32Array(total), R = new Float32Array(total);
  let ei = 0;
  for (let off = 0; off < total; off += BLOCK) {
    const t = off / SR;
    while (ei < events.length && events[ei].at <= t) {
      const ev = events[ei++];
      if (ev.on) e.noteOn(ev.n, 0.85); else e.noteOff(ev.n);
    }
    e.process(L.subarray(off, off + BLOCK), R.subarray(off, off + BLOCK), BLOCK);
  }
  return { L, R };
}

function wav(L, R) {
  const n = L.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4);
  }
  return buf;
}

mkdirSync('renders', { recursive: true });
console.log('preset'.padEnd(16), 'peak dBFS', ' RMS dBFS (while playing)');
for (const preset of PRESETS) {
  if (only && preset.name !== only) continue;
  const { L, R } = render(preset);
  let pk = 0, s = 0, c = 0;
  for (let i = 0; i < L.length; i++) {
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > pk) pk = a;
    if (a > 1e-3) { s += L[i] * L[i] + R[i] * R[i]; c += 2; }
  }
  const db = (x) => (20 * Math.log10(Math.max(x, 1e-9))).toFixed(1).padStart(7);
  console.log(preset.name.padEnd(16), db(pk), '  ', db(Math.sqrt(s / Math.max(1, c))));
  const file = `renders/${preset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.wav`;
  writeFileSync(file, wav(L, R));
}
