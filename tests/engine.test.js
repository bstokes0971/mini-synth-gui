import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SynthEngine } from '../src/dsp/engine.js';
import { PARAMS, PARAM_MAP, toEngineValue, toNorm, fromNorm, divisionBeats } from '../src/params.js';
import { PRESETS, presetToEngine } from '../src/presets.js';

const SR = 48000;
const BLOCK = 128;

// A clean patch for measurement: one sine, open filter, no effects or drift.
const CLEAN = {
  osc1Wave: 3, osc2Level: 0, subLevel: 0, noiseLevel: 0, analog: 0,
  cutoff: 20000, filterEnvAmt: 0, keyTrack: 0, resonance: 0, filterDrive: 0,
  reverbMix: 0, delayMix: 0, chorusMix: 0, driveAmt: 0, aAttack: 0.001, aSustain: 1,
};

function engine(params = {}) {
  const e = new SynthEngine(SR);
  e.setParams(params);
  return e;
}

function render(e, seconds, onBlock) {
  const total = Math.round(seconds * SR / BLOCK) * BLOCK;
  const L = new Float32Array(total), R = new Float32Array(total);
  for (let off = 0, b = 0; off < total; off += BLOCK, b++) {
    if (onBlock) onBlock(b, off / SR);
    e.process(L.subarray(off, off + BLOCK), R.subarray(off, off + BLOCK), BLOCK);
  }
  return { L, R };
}

const rms = (x, a = 0, b = x.length) => {
  let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
};

// Average frequency from positive-going zero crossings.
function frequency(x, a, b) {
  let first = -1, last = -1, count = 0;
  for (let i = a + 1; i < b; i++) {
    if (x[i - 1] <= 0 && x[i] > 0) {
      const frac = -x[i - 1] / (x[i] - x[i - 1]);
      const pos = i - 1 + frac;
      if (first < 0) first = pos; else count++;
      last = pos;
    }
  }
  return count / ((last - first) / SR);
}

// Ratio of derivative energy to signal energy: rises with spectral brightness.
function brightness(x, a, b) {
  let d = 0, s = 0;
  for (let i = a + 1; i < b; i++) { const dx = x[i] - x[i - 1]; d += dx * dx; s += x[i] * x[i]; }
  return Math.sqrt(d / s);
}

function allFinite(...arrs) {
  for (const x of arrs) for (let i = 0; i < x.length; i++) if (!Number.isFinite(x[i])) return false;
  return true;
}

function peak(...arrs) {
  let m = 0;
  for (const x of arrs) for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  return m;
}

test('silent when no notes are playing', () => {
  const { L, R } = render(engine(), 0.5);
  assert.equal(peak(L, R), 0);
});

test('a note produces bounded, finite stereo audio', () => {
  const e = engine();
  e.noteOn(60, 0.9);
  const { L, R } = render(e, 1);
  assert.ok(allFinite(L, R));
  assert.ok(rms(L) > 0.02, `rms ${rms(L)}`);
  assert.ok(peak(L, R) <= 1);
});

test('A4 plays at 440 Hz', () => {
  const e = engine(CLEAN);
  e.noteOn(69, 1);
  const { L } = render(e, 1.2);
  const f = frequency(L, SR * 0.2, SR * 1.2);
  assert.ok(Math.abs(f - 440) < 0.5, `got ${f}`);
});

test('octave and semitone controls transpose correctly', () => {
  const e = engine({ ...CLEAN, osc1Oct: 1 });
  e.noteOn(57, 1); // A3 + 1 octave = A4
  const { L } = render(e, 1.2);
  assert.ok(Math.abs(frequency(L, SR * 0.2, SR * 1.2) - 440) < 0.5);

  const e2 = engine({ ...CLEAN, osc1Level: 0, osc2Wave: 3, osc2Level: 1, osc2Semi: 7, osc2Fine: 0 });
  e2.noteOn(62, 1); // D4 + 7 semitones = A4
  const r2 = render(e2, 1.2);
  assert.ok(Math.abs(frequency(r2.L, SR * 0.2, SR * 1.2) - 440) < 0.5);
});

test('pitch bend follows the bend range', () => {
  const e = engine({ ...CLEAN, bendRange: 2 });
  e.noteOn(69, 1);
  e.setBend(1);
  const { L } = render(e, 1.5);
  const f = frequency(L, SR * 0.5, SR * 1.5);
  assert.ok(Math.abs(f - 493.88) < 1, `got ${f}`);
});

test('glide moves pitch smoothly between notes in mono mode', () => {
  const e = engine({ ...CLEAN, voiceMode: 1, glide: 0.3 });
  e.noteOn(57, 1);
  let mid = 0;
  const { L } = render(e, 1.5, (b, t) => {
    if (b === Math.round(0.5 * SR / BLOCK)) e.noteOn(69, 1);
  });
  mid = frequency(L, SR * 0.52, SR * 0.58);
  const end = frequency(L, SR * 1.2, SR * 1.5);
  assert.ok(mid > 225 && mid < 430, `mid-glide ${mid}`);
  assert.ok(Math.abs(end - 440) < 1, `end ${end}`);
});

test('release ends the voice', () => {
  const e = engine({ aRelease: 0.2 });
  e.noteOn(60, 1);
  render(e, 0.3);
  assert.equal(e.status().voices, 1);
  e.noteOff(60);
  render(e, 1.5);
  assert.equal(e.status().voices, 0);
});

test('polyphony limit is enforced with voice stealing', () => {
  const e = engine({ polyphony: 4, aRelease: 2 });
  for (let n = 60; n < 72; n++) { e.noteOn(n, 0.8); render(e, 0.02); }
  render(e, 0.05);
  const s = e.status();
  assert.ok(s.voices <= 4, `voices ${s.voices}`);
  assert.deepEqual(s.notes.sort((a, b) => a - b), [68, 69, 70, 71]);
});

test('re-pressing a sounding note reuses its voice', () => {
  const e = engine();
  e.noteOn(60, 1); render(e, 0.1);
  e.noteOff(60); render(e, 0.05);
  e.noteOn(60, 1); render(e, 0.05);
  assert.equal(e.status().voices, 1);
});

test('legato mode keeps one voice and does not retrigger', () => {
  const e = engine({ voiceMode: 2, fSustain: 0, fDecay: 0.05 });
  e.noteOn(60, 1); render(e, 0.3);
  const v = e.voices[0];
  const level = v.filt.v;
  e.noteOn(64, 1); render(e, 0.01);
  assert.equal(e.status().voices, 1);
  assert.equal(v.note, 64);
  assert.ok(v.filt.v <= level + 1e-6, 'filter envelope should not restart');
  e.noteOff(64); render(e, 0.01);
  assert.equal(v.note, 60, 'returns to the held note');
});

test('sustain pedal holds notes until released', () => {
  const e = engine({ aRelease: 0.05 });
  e.setSustain(true);
  e.noteOn(60, 1); render(e, 0.1);
  e.noteOff(60); render(e, 0.5);
  assert.deepEqual(e.status().notes, [60]);
  e.setSustain(false); render(e, 0.5);
  assert.equal(e.status().voices, 0);
});

test('lower cutoff makes the sound darker', () => {
  const play = (cutoff) => {
    const e = engine({ ...CLEAN, osc1Wave: 0, cutoff });
    e.noteOn(48, 1);
    const { L } = render(e, 0.6);
    return brightness(L, SR * 0.2, SR * 0.6);
  };
  const open = play(18000), mid = play(1500), closed = play(300);
  assert.ok(open > mid && mid > closed, `${open} > ${mid} > ${closed}`);
});

test('every filter type is stable at full resonance', () => {
  for (let t = 0; t < 4; t++) {
    const e = engine({ filterType: t, resonance: 1, filterDrive: 1, cutoff: 800 });
    e.noteOn(36, 1); e.noteOn(60, 1);
    const { L, R } = render(e, 1);
    assert.ok(allFinite(L, R), `type ${t}`);
    assert.ok(peak(L, R) <= 1, `type ${t}`);
    assert.ok(rms(L) > 0.005, `type ${t} should not be silent`);
  }
});

test('velocity scales loudness', () => {
  const play = (vel) => {
    const e = engine({ ...CLEAN, velAmp: 1 });
    e.noteOn(60, vel);
    return rms(render(e, 0.5).L, SR * 0.1);
  };
  const loud = play(1), soft = play(0.3);
  assert.ok(soft < loud * 0.5, `${soft} vs ${loud}`);
});

test('unison widens the stereo image', () => {
  const play = (unison) => {
    const e = engine({ unison, uniSpread: 1, uniDetune: 0.5, reverbMix: 0, chorusMix: 0 });
    e.noteOn(60, 1);
    const { L, R } = render(e, 0.5);
    let diff = 0; for (let i = SR * 0.1; i < L.length; i++) diff += (L[i] - R[i]) ** 2;
    return Math.sqrt(diff / (L.length - SR * 0.1));
  };
  assert.ok(play(1) < 1e-4);
  assert.ok(play(5) > 0.01);
});

test('arpeggiator steps up through held notes in time', () => {
  const e = engine({ arpOn: 1, arpMode: 0, arpRate: 3, bpm: 120, arpGate: 0.5 }); // 1/16 at 120 = 6000 samples
  const events = [];
  const orig = e.playNote.bind(e);
  e.playNote = (n, v) => { events.push({ n, at: e.clock }); orig(n, v); };
  e.noteOn(60, 0.8); e.noteOn(64, 0.8); e.noteOn(67, 0.8);
  render(e, 1.05);
  assert.deepEqual(events.slice(0, 7).map((x) => x.n), [60, 64, 67, 60, 64, 67, 60]);
  const gaps = events.slice(1, 8).map((x, i) => x.at - events[i].at);
  for (const g of gaps) assert.ok(Math.abs(g - 6000) <= 32, `step ${g}`);
});

test('arp modes and octaves build the right pattern', () => {
  const seqFor = (params) => {
    const e = engine({ arpOn: 1, ...params });
    e.noteOn(60, 1); e.noteOn(64, 1);
    return e.arpSequence().map((x) => x.note);
  };
  assert.deepEqual(seqFor({ arpMode: 0, arpOctaves: 2 }), [60, 64, 72, 76]);
  assert.deepEqual(seqFor({ arpMode: 1, arpOctaves: 2 }), [76, 72, 64, 60]);
  assert.deepEqual(seqFor({ arpMode: 2, arpOctaves: 2 }), [60, 64, 72, 76, 72, 64]);
});

test('arp latch keeps playing after keys are released', () => {
  const e = engine({ arpOn: 1, arpLatch: 1 });
  e.noteOn(60, 1); e.noteOff(60);
  render(e, 0.5);
  assert.ok(e.status().voices >= 1);
  e.noteOn(72, 1); // a fresh press replaces the latched chord
  assert.deepEqual(e.arp.notes.map((x) => x.note), [72]);
});

test('turning the arp off plays held keys normally', () => {
  const e = engine({ arpOn: 1 });
  e.noteOn(60, 1); e.noteOn(64, 1);
  render(e, 0.2);
  e.setParam('arpOn', 0);
  render(e, 0.05);
  assert.deepEqual(e.status().notes.sort(), [60, 64]);
});

test('extreme settings stay finite and within full scale', () => {
  const e = engine({
    polyphony: 16, unison: 7, uniDetune: 1, osc2Sync: 1, subLevel: 1, noiseLevel: 1,
    resonance: 1, filterDrive: 1, driveAmt: 1, lfoPitch: 12, lfoFilter: 1, lfoPw: 1, lfoAmp: 1,
    lfoWave: 4, lfoRate: 30, chorusMix: 1, delayMix: 1, delayFeedback: 0.95, reverbMix: 1,
    reverbSize: 1, volume: 1, glide: 0.1,
  });
  for (let n = 24; n < 120; n += 6) e.noteOn(n, 1);
  e.setModWheel(1); e.setBend(-1);
  const { L, R } = render(e, 3);
  assert.ok(allFinite(L, R));
  assert.ok(peak(L, R) <= 1);
});

test('panic silences everything immediately', () => {
  const e = engine({ aRelease: 5 });
  for (let n = 60; n < 66; n++) e.noteOn(n, 1);
  render(e, 0.2);
  e.panic(true);
  assert.equal(e.status().voices, 0);
});

test('bad parameter input is ignored or clamped', () => {
  const e = engine();
  e.setParam('nope', 1);
  e.setParam('cutoff', NaN);
  assert.equal(e.p.cutoff, PARAM_MAP.cutoff.def);
  e.setParam('cutoff', 1e9);
  assert.equal(e.p.cutoff, 20000);
  e.setParam('unison', 3.7);
  assert.equal(e.p.unison, 4);
});

test('knob mapping round-trips for every continuous parameter', () => {
  for (const p of PARAMS) {
    if (['enum', 'bool', 'int'].includes(p.curve)) continue;
    for (const n of [0, 0.25, 0.5, 0.9, 1]) {
      const v = fromNorm(p, n);
      assert.ok(Math.abs(toNorm(p, v) - n) < 1e-9, `${p.id} @ ${n}`);
    }
  }
});

test('note divisions convert to beats', () => {
  assert.equal(divisionBeats('1/4'), 1);
  assert.equal(divisionBeats('1/16'), 0.25);
  assert.equal(divisionBeats('1/8D'), 0.75);
  assert.ok(Math.abs(divisionBeats('1/8T') - 1 / 3) < 1e-12);
});

test('every factory preset is valid and makes sound', () => {
  assert.ok(PRESETS.length >= 12);
  const names = new Set();
  for (const preset of PRESETS) {
    assert.ok(!names.has(preset.name), `duplicate ${preset.name}`);
    names.add(preset.name);
    for (const id of Object.keys(preset.params)) assert.ok(PARAM_MAP[id], `${preset.name}: unknown param ${id}`);
    for (const [id, v] of Object.entries(preset.params)) {
      const p = PARAM_MAP[id];
      if (p.curve === 'enum') assert.ok(p.options.includes(v), `${preset.name}: ${id}=${v}`);
    }
    const e = new SynthEngine(SR);
    e.setParams(presetToEngine(preset));
    e.noteOn(48, 0.9); e.noteOn(55, 0.8); e.noteOn(60, 0.8);
    const { L, R } = render(e, 1.5);
    assert.ok(allFinite(L, R), preset.name);
    assert.ok(rms(L) > 0.01, `${preset.name} too quiet: ${rms(L)}`);
    assert.ok(peak(L, R) <= 1, preset.name);
  }
});

test('engine values from preset strings', () => {
  assert.equal(toEngineValue(PARAM_MAP.osc1Wave, 'pulse'), 1);
  assert.equal(toEngineValue(PARAM_MAP.osc1Wave, 'bogus'), 0);
  assert.equal(toEngineValue(PARAM_MAP.arpOn, true), 1);
});
