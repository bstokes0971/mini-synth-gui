// Factory presets. Each preset only lists what differs from the default patch;
// loading a preset always starts from the defaults so results are repeatable.
import { PARAMS, PARAM_MAP, toEngineValue, defaultEngineValues, toPresetValue } from './params.js';

export const PRESETS = [
  {
    name: 'Init', category: 'Basic',
    params: {},
  },
  {
    name: 'Warm Pad', category: 'Pad',
    params: {
      volume: 0.62,
      osc2Wave: 'pulse', osc2Pw: 0.4, osc2Fine: 8, osc2Level: 0.55,
      unison: 2, uniDetune: 0.2, uniSpread: 0.8, analog: 0.3,
      cutoff: 1800, resonance: 0.15, filterEnvAmt: 0.2, keyTrack: 0.4,
      fAttack: 0.8, fDecay: 2, fSustain: 0.6, fRelease: 1.5,
      aAttack: 0.6, aDecay: 1, aSustain: 0.85, aRelease: 1.8,
      chorusMix: 0.7, chorusRate: 0.5, chorusDepth: 0.6, reverbMix: 0.35, reverbSize: 0.8,
    },
  },
  {
    name: 'PWM Pad', category: 'Pad',
    params: {
      volume: 0.56,
      osc1Wave: 'pulse', osc2Wave: 'pulse', osc2Fine: 10, osc2Level: 0.7,
      lfoWave: 'sine', lfoRate: 0.7, lfoPw: 0.7,
      cutoff: 2600, resonance: 0.1, filterEnvAmt: 0.1,
      aAttack: 0.3, aDecay: 0.8, aSustain: 0.9, aRelease: 1,
      chorusMix: 0.5, reverbMix: 0.4, reverbSize: 0.75, analog: 0.25,
    },
  },
  {
    name: 'Strings', category: 'Pad',
    params: {
      volume: 0.6,
      osc2Fine: -9, osc2Level: 0.7, unison: 3, uniDetune: 0.3, uniSpread: 0.9,
      cutoff: 2500, resonance: 0.05, filterEnvAmt: 0.1, fAttack: 0.5,
      aAttack: 0.45, aDecay: 0.5, aSustain: 0.9, aRelease: 1.2,
      lfoWave: 'sine', lfoRate: 5.5, lfoPitch: 0.08, lfoFade: 1.2,
      chorusMix: 0.6, reverbMix: 0.45, reverbSize: 0.85, analog: 0.35,
    },
  },
  {
    name: 'Supersaw Lead', category: 'Lead',
    params: {
      volume: 0.85,
      unison: 7, uniDetune: 0.45, uniSpread: 0.9, osc2Oct: 1, osc2Fine: 0, osc2Level: 0.4,
      cutoff: 6000, resonance: 0.1, filterEnvAmt: 0.2,
      aAttack: 0.005, aSustain: 0.9, aRelease: 0.3, glide: 0.05,
      chorusMix: 0.2, delayMix: 0.25, delayTime: '1/8D', delayFeedback: 0.35, reverbMix: 0.25,
    },
  },
  {
    name: 'Sync Lead', category: 'Lead',
    params: {
      volume: 0.88,
      voiceMode: 'legato', osc1Level: 0.3, osc2Oct: 1, osc2Semi: 5, osc2Fine: 0, osc2Level: 0.9, osc2Sync: true,
      cutoff: 5000, resonance: 0.2, filterEnvAmt: 0.15, glide: 0.06,
      lfoWave: 'sine', lfoRate: 5.5, lfoPitch: 0.1, lfoFade: 0.6,
      aAttack: 0.005, aSustain: 0.9, aRelease: 0.2,
      delayMix: 0.25, delayTime: '1/4', reverbMix: 0.2,
    },
  },
  {
    name: 'Chip Lead', category: 'Lead',
    params: {
      volume: 0.8,
      voiceMode: 'mono', osc1Wave: 'pulse', osc1Pw: 0.25, osc2Level: 0,
      cutoff: 8000, filterEnvAmt: 0, aAttack: 0.001, aDecay: 0.1, aSustain: 1, aRelease: 0.05,
      wheelVib: 0.6, delayMix: 0.2, delayTime: '1/8', reverbMix: 0.1, analog: 0,
    },
  },
  {
    name: 'Acid Bass', category: 'Bass',
    params: {
      volume: 0.82,
      voiceMode: 'legato', osc2Level: 0, cutoff: 300, resonance: 0.78, filterEnvAmt: 0.65,
      filterVel: 0.6, keyTrack: 0.3, filterDrive: 0.5,
      fAttack: 0.001, fDecay: 0.25, fSustain: 0, fRelease: 0.1,
      aAttack: 0.001, aDecay: 0.3, aSustain: 0.8, aRelease: 0.08, glide: 0.08,
      driveAmt: 0.3, delayMix: 0.15, delayTime: '1/8D', reverbMix: 0, analog: 0.1,
    },
  },
  {
    name: 'Fat Bass', category: 'Bass',
    params: {
      volume: 0.8,
      voiceMode: 'mono', osc1Oct: -1, osc2Wave: 'pulse', osc2Oct: -1, osc2Fine: -6, osc2Level: 0.6,
      subLevel: 0.7, cutoff: 400, resonance: 0.25, filterEnvAmt: 0.45, keyTrack: 0.3, filterDrive: 0.4,
      fAttack: 0.002, fDecay: 0.35, fSustain: 0.15, fRelease: 0.2,
      aAttack: 0.002, aDecay: 0.4, aSustain: 0.9, aRelease: 0.12, glide: 0.03,
      reverbMix: 0, analog: 0.2,
    },
  },
  {
    name: 'Reese Bass', category: 'Bass',
    params: {
      volume: 0.8,
      voiceMode: 'mono', osc1Oct: -1, osc2Oct: -1, osc2Fine: -12, osc2Level: 0.8,
      unison: 3, uniDetune: 0.35, uniSpread: 0.3, cutoff: 900, resonance: 0.2, filterEnvAmt: 0.15,
      lfoWave: 'sine', lfoRate: 0.3, lfoFilter: 0.15,
      aAttack: 0.005, aSustain: 1, aRelease: 0.2, driveAmt: 0.25, reverbMix: 0.05,
    },
  },
  {
    name: 'Wobble Bass', category: 'Bass',
    params: {
      volume: 0.72,
      voiceMode: 'mono', osc1Oct: -1, osc2Oct: -1, osc2Fine: 5, unison: 2, uniDetune: 0.2, uniSpread: 0.4,
      subLevel: 0.5, cutoff: 250, resonance: 0.55, filterEnvAmt: 0.1, filterDrive: 0.5,
      lfoWave: 'sine', lfoRate: 3, lfoFilter: 0.7,
      aAttack: 0.003, aSustain: 1, aRelease: 0.15, driveAmt: 0.45, reverbMix: 0.05,
    },
  },
  {
    name: 'Brass', category: 'Keys',
    params: {
      volume: 0.6,
      osc2Fine: 6, osc2Level: 0.8, cutoff: 900, resonance: 0.1, filterEnvAmt: 0.55, filterVel: 0.5,
      fAttack: 0.06, fDecay: 0.5, fSustain: 0.45, fRelease: 0.25,
      aAttack: 0.03, aDecay: 0.3, aSustain: 0.85, aRelease: 0.25, velAmp: 0.4,
      chorusMix: 0.25, reverbMix: 0.25, analog: 0.25,
    },
  },
  {
    name: 'Soft Keys', category: 'Keys',
    params: {
      volume: 0.8,
      osc1Wave: 'tri', osc2Wave: 'sine', osc2Oct: 1, osc2Fine: 0, osc2Level: 0.35,
      cutoff: 3500, filterEnvAmt: 0.2, filterVel: 0.5, fDecay: 1.2, fSustain: 0.3,
      aAttack: 0.002, aDecay: 1.8, aSustain: 0.25, aRelease: 0.5, velAmp: 0.8,
      lfoWave: 'sine', lfoRate: 4.5, lfoAmp: 0.1,
      chorusMix: 0.45, chorusRate: 0.8, chorusDepth: 0.4, reverbMix: 0.25,
    },
  },
  {
    name: 'Drawbar Organ', category: 'Keys',
    params: {
      volume: 0.54,
      osc1Wave: 'sine', osc2Wave: 'sine', osc2Oct: 1, osc2Fine: 0, osc2Level: 0.5,
      subWave: 'sine', subLevel: 0.5, cutoff: 20000, filterEnvAmt: 0, keyTrack: 0,
      aAttack: 0.002, aDecay: 0.1, aSustain: 1, aRelease: 0.05, velAmp: 0,
      lfoWave: 'sine', lfoRate: 6, lfoAmp: 0.08,
      chorusMix: 0.5, chorusRate: 4, chorusDepth: 0.3, reverbMix: 0.25, analog: 0.05,
    },
  },
  {
    name: 'Pluck', category: 'Pluck',
    params: {
      volume: 0.8,
      osc2Wave: 'tri', osc2Oct: 1, osc2Fine: 0, osc2Level: 0.4,
      cutoff: 400, resonance: 0.25, filterEnvAmt: 0.6,
      fAttack: 0.001, fDecay: 0.25, fSustain: 0, fRelease: 0.25,
      aAttack: 0.001, aDecay: 0.6, aSustain: 0, aRelease: 0.4,
      delayMix: 0.3, delayTime: '1/8D', delayFeedback: 0.4, reverbMix: 0.3,
    },
  },
  {
    name: 'Acid Arp', category: 'Arp',
    params: {
      volume: 0.85,
      osc2Level: 0, cutoff: 350, resonance: 0.7, filterEnvAmt: 0.55, filterVel: 0.4, filterDrive: 0.5,
      fAttack: 0.001, fDecay: 0.18, fSustain: 0, fRelease: 0.1,
      aAttack: 0.001, aDecay: 0.25, aSustain: 0.6, aRelease: 0.08,
      arpOn: true, arpMode: 'up', arpOctaves: 2, arpRate: '1/16', arpGate: 0.5, bpm: 124,
      driveAmt: 0.3, delayMix: 0.2, delayTime: '1/8D', delayFeedback: 0.4, reverbMix: 0.1,
    },
  },
  {
    name: 'Dream Arp', category: 'Arp',
    params: {
      volume: 0.82,
      osc1Wave: 'tri', osc2Fine: 5, osc2Level: 0.4, cutoff: 1800, resonance: 0.15, filterEnvAmt: 0.4,
      fAttack: 0.001, fDecay: 0.3, fSustain: 0.1,
      aAttack: 0.002, aDecay: 0.5, aSustain: 0.2, aRelease: 0.6,
      arpOn: true, arpMode: 'updown', arpOctaves: 3, arpRate: '1/16', arpGate: 0.35, bpm: 100,
      delayMix: 0.45, delayTime: '1/8D', delayFeedback: 0.55, reverbMix: 0.5, reverbSize: 0.85,
      chorusMix: 0.3,
    },
  },
  {
    name: 'Wind', category: 'FX',
    params: {
      volume: 0.95,
      osc1Level: 0, osc2Level: 0, noiseLevel: 1, filterType: 'bp12', cutoff: 500, resonance: 0.8,
      filterEnvAmt: 0, keyTrack: 1, lfoWave: 'sine', lfoRate: 0.15, lfoFilter: 0.8,
      aAttack: 1.5, aSustain: 1, aRelease: 3, reverbMix: 0.6, reverbSize: 0.9, delayMix: 0.3,
    },
  },
];

export function presetToEngine(preset) {
  const values = defaultEngineValues();
  for (const [id, v] of Object.entries(preset.params || {})) {
    const p = PARAM_MAP[id];
    if (p) values[id] = toEngineValue(p, v);
  }
  return values;
}

// Serialise current engine values to a compact preset (only non-default values).
export function engineToPreset(name, values) {
  const params = {};
  const defaults = defaultEngineValues();
  for (const p of PARAMS) {
    const v = values[p.id];
    if (v === undefined || v === defaults[p.id]) continue;
    params[p.id] = toPresetValue(p, typeof v === 'number' ? Number(v.toPrecision(6)) : v);
  }
  return { name, category: 'User', params };
}
