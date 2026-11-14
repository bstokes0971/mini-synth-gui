// Parameter registry shared by the DSP engine and the UI.
// Every sound-shaping control is defined once here: range, default, curve and display.

export const WAVES = ['saw', 'pulse', 'tri', 'sine'];
export const SUB_WAVES = ['square', 'sine'];
export const FILTER_TYPES = ['lp24', 'lp12', 'bp12', 'hp12'];
export const VOICE_MODES = ['poly', 'mono', 'legato'];
export const LFO_WAVES = ['sine', 'tri', 'saw', 'square', 's&h'];
export const ARP_MODES = ['up', 'down', 'updown', 'random', 'order'];
export const ARP_RATES = ['1/4', '1/8', '1/8T', '1/16', '1/16T', '1/32'];
export const DELAY_TIMES = ['1/32', '1/16T', '1/16', '1/8T', '1/16D', '1/8', '1/4T', '1/8D', '1/4', '1/4D', '1/2'];

// Beat length (in quarter notes) of a note division string such as "1/8D" or "1/16T".
export function divisionBeats(div) {
  const m = /^1\/(\d+)([TD]?)$/.exec(div);
  if (!m) return 0.5;
  let beats = 4 / Number(m[1]);
  if (m[2] === 'T') beats *= 2 / 3;
  if (m[2] === 'D') beats *= 1.5;
  return beats;
}

const P = (id, label, section, min, max, def, curve = 'lin', unit = '', extra = {}) =>
  ({ id, label, section, min, max, def, curve, unit, ...extra });
const E = (id, label, section, options, def) =>
  ({ id, label, section, min: 0, max: options.length - 1, def, curve: 'enum', options });
const B = (id, label, section, def) =>
  ({ id, label, section, min: 0, max: 1, def, curve: 'bool' });

export const PARAMS = [
  // Oscillator 1
  E('osc1Wave', 'Wave', 'osc1', WAVES, 'saw'),
  P('osc1Oct', 'Octave', 'osc1', -2, 2, 0, 'int'),
  P('osc1Pw', 'Width', 'osc1', 0.05, 0.95, 0.5, 'lin', '%'),
  P('osc1Level', 'Level', 'osc1', 0, 1, 0.8, 'lin', '%'),

  // Oscillator 2
  E('osc2Wave', 'Wave', 'osc2', WAVES, 'saw'),
  P('osc2Oct', 'Octave', 'osc2', -2, 2, 0, 'int'),
  P('osc2Semi', 'Semi', 'osc2', -12, 12, 0, 'int', 'st'),
  P('osc2Fine', 'Fine', 'osc2', -50, 50, 7, 'lin', 'ct'),
  P('osc2Pw', 'Width', 'osc2', 0.05, 0.95, 0.5, 'lin', '%'),
  P('osc2Level', 'Level', 'osc2', 0, 1, 0.6, 'lin', '%'),
  B('osc2Sync', 'Sync', 'osc2', 0),

  // Sub, noise
  E('subWave', 'Sub wave', 'mixer', SUB_WAVES, 'square'),
  P('subLevel', 'Sub', 'mixer', 0, 1, 0, 'lin', '%'),
  P('noiseLevel', 'Noise', 'mixer', 0, 1, 0, 'lin', '%'),

  // Voicing
  E('voiceMode', 'Mode', 'voice', VOICE_MODES, 'poly'),
  P('polyphony', 'Voices', 'voice', 1, 16, 8, 'int'),
  P('unison', 'Unison', 'voice', 1, 7, 1, 'int'),
  P('uniDetune', 'Detune', 'voice', 0, 1, 0.25, 'lin', '%'),
  P('uniSpread', 'Spread', 'voice', 0, 1, 0.6, 'lin', '%'),
  P('glide', 'Glide', 'voice', 0, 2, 0, 'pow', 's', { exp: 3 }),
  P('bendRange', 'Bend', 'voice', 0, 12, 2, 'int', 'st'),
  P('velAmp', 'Vel amp', 'voice', 0, 1, 0.6, 'lin', '%'),
  P('analog', 'Analog', 'voice', 0, 1, 0.15, 'lin', '%'),

  // Filter
  E('filterType', 'Type', 'filter', FILTER_TYPES, 'lp24'),
  P('cutoff', 'Cutoff', 'filter', 20, 20000, 2500, 'log', 'Hz'),
  P('resonance', 'Reso', 'filter', 0, 1, 0.2, 'lin', '%'),
  P('filterEnvAmt', 'Env amt', 'filter', -1, 1, 0.35, 'lin', '%'),
  P('keyTrack', 'Key trk', 'filter', 0, 1, 0.5, 'lin', '%'),
  P('filterVel', 'Vel', 'filter', 0, 1, 0.3, 'lin', '%'),
  P('filterDrive', 'Drive', 'filter', 0, 1, 0.15, 'lin', '%'),

  // Filter envelope
  P('fAttack', 'A', 'fenv', 0.001, 10, 0.005, 'log', 's'),
  P('fDecay', 'D', 'fenv', 0.001, 10, 0.4, 'log', 's'),
  P('fSustain', 'S', 'fenv', 0, 1, 0.2, 'lin', '%'),
  P('fRelease', 'R', 'fenv', 0.001, 10, 0.4, 'log', 's'),

  // Amp envelope
  P('aAttack', 'A', 'aenv', 0.001, 10, 0.003, 'log', 's'),
  P('aDecay', 'D', 'aenv', 0.001, 10, 0.5, 'log', 's'),
  P('aSustain', 'S', 'aenv', 0, 1, 0.75, 'lin', '%'),
  P('aRelease', 'R', 'aenv', 0.001, 10, 0.35, 'log', 's'),

  // LFO
  E('lfoWave', 'Wave', 'lfo', LFO_WAVES, 'tri'),
  P('lfoRate', 'Rate', 'lfo', 0.05, 30, 5, 'log', 'Hz'),
  P('lfoFade', 'Fade in', 'lfo', 0, 3, 0, 'pow', 's', { exp: 2 }),
  P('lfoPitch', 'Pitch', 'lfo', 0, 12, 0, 'pow', 'st', { exp: 3 }),
  P('lfoFilter', 'Filter', 'lfo', 0, 1, 0, 'lin', '%'),
  P('lfoPw', 'Width', 'lfo', 0, 1, 0, 'lin', '%'),
  P('lfoAmp', 'Amp', 'lfo', 0, 1, 0, 'lin', '%'),
  P('wheelVib', 'Wheel vib', 'lfo', 0, 2, 0.5, 'lin', 'st'),
  P('wheelCutoff', 'Wheel cut', 'lfo', 0, 1, 0, 'lin', '%'),

  // Effects
  P('driveAmt', 'Drive', 'fx', 0, 1, 0, 'lin', '%'),
  P('chorusMix', 'Chorus', 'fx', 0, 1, 0, 'lin', '%'),
  P('chorusRate', 'Rate', 'fx', 0.05, 5, 0.6, 'log', 'Hz'),
  P('chorusDepth', 'Depth', 'fx', 0, 1, 0.5, 'lin', '%'),
  P('delayMix', 'Delay', 'fx', 0, 1, 0, 'lin', '%'),
  E('delayTime', 'Time', 'fx', DELAY_TIMES, '1/8D'),
  P('delayFeedback', 'Feedback', 'fx', 0, 0.95, 0.35, 'lin', '%'),
  P('delayTone', 'Tone', 'fx', 0, 1, 0.5, 'lin', '%'),
  B('delayPingPong', 'Ping-pong', 'fx', 1),
  P('reverbMix', 'Reverb', 'fx', 0, 1, 0.15, 'lin', '%'),
  P('reverbSize', 'Size', 'fx', 0, 1, 0.6, 'lin', '%'),
  P('reverbDamp', 'Damp', 'fx', 0, 1, 0.5, 'lin', '%'),

  // Arpeggiator and clock
  B('arpOn', 'Arp', 'arp', 0),
  E('arpMode', 'Mode', 'arp', ARP_MODES, 'up'),
  P('arpOctaves', 'Octaves', 'arp', 1, 4, 1, 'int'),
  E('arpRate', 'Rate', 'arp', ARP_RATES, '1/16'),
  P('arpGate', 'Gate', 'arp', 0.05, 1, 0.6, 'lin', '%'),
  B('arpLatch', 'Latch', 'arp', 0),
  P('bpm', 'BPM', 'arp', 40, 240, 120, 'int'),

  // Master
  P('volume', 'Volume', 'master', 0, 1, 0.7, 'lin', '%'),
];

export const PARAM_MAP = Object.fromEntries(PARAMS.map((p) => [p.id, p]));

// Numeric value used by the engine. Enums are stored by option string in presets
// and converted to their index here; booleans become 0/1.
export function toEngineValue(p, value) {
  if (p.curve === 'enum') {
    if (typeof value === 'number') return clamp(Math.round(value), 0, p.options.length - 1);
    const i = p.options.indexOf(value);
    return i < 0 ? p.options.indexOf(p.def) : i;
  }
  if (p.curve === 'bool') return value ? 1 : 0;
  const v = Number(value);
  if (!Number.isFinite(v)) return toEngineValue(p, p.def);
  const c = clamp(v, p.min, p.max);
  return p.curve === 'int' ? Math.round(c) : c;
}

// Preset-facing value (enum option string, boolean, or number).
export function toPresetValue(p, engineValue) {
  if (p.curve === 'enum') return p.options[clamp(Math.round(engineValue), 0, p.options.length - 1)];
  if (p.curve === 'bool') return !!engineValue;
  return engineValue;
}

export function defaultEngineValues() {
  const out = {};
  for (const p of PARAMS) out[p.id] = toEngineValue(p, p.def);
  return out;
}

// Knob position (0..1) <-> engine value.
export function toNorm(p, v) {
  switch (p.curve) {
    case 'log': return Math.log(v / p.min) / Math.log(p.max / p.min);
    case 'pow': return Math.pow((v - p.min) / (p.max - p.min), 1 / (p.exp || 3));
    default: return (v - p.min) / (p.max - p.min);
  }
}

export function fromNorm(p, n) {
  n = clamp(n, 0, 1);
  switch (p.curve) {
    case 'log': return p.min * Math.pow(p.max / p.min, n);
    case 'pow': return p.min + (p.max - p.min) * Math.pow(n, p.exp || 3);
    case 'int': case 'enum': case 'bool': return Math.round(p.min + n * (p.max - p.min));
    default: return p.min + n * (p.max - p.min);
  }
}

export function formatValue(p, v) {
  if (p.curve === 'enum') return p.options[v];
  if (p.curve === 'bool') return v ? 'On' : 'Off';
  switch (p.unit) {
    case 'Hz': return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} kHz` : `${v >= 100 ? Math.round(v) : v.toFixed(v >= 10 ? 1 : 2)} Hz`;
    case 's': return v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`;
    case '%': return p.min < 0 ? `${v > 0 ? '+' : ''}${Math.round(v * 100)}%` : `${Math.round(v * 100)}%`;
    case 'st': return p.curve === 'int' ? `${v > 0 ? '+' : ''}${v} st` : `${v.toFixed(2)} st`;
    case 'ct': return `${v > 0 ? '+' : ''}${Math.round(v)} ct`;
    default: return p.curve === 'int' ? `${v > 0 && p.min < 0 ? '+' : ''}${v}` : v.toFixed(2);
  }
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
