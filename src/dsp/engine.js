// Mini Synth DSP engine.
// Pure JavaScript with no DOM or Web Audio dependencies, so the same code runs inside
// an AudioWorklet, a ScriptProcessor fallback, and Node (tests and offline rendering).

import {
  PARAMS, PARAM_MAP, defaultEngineValues, divisionBeats, ARP_RATES, DELAY_TIMES,
} from '../params.js';

const TWO_PI = Math.PI * 2;
const MAX_VOICES = 24;      // pool size; polyphony param caps how many sound at once
const MAX_UNI = 7;
const SUB = 32;             // control sub-block length in samples
const VOICE_GAIN = 0.3;
const ENV_RATIO_A = 0.3;    // attack curve (slightly convex, analog-style)
const ENV_RATIO_DR = 0.0001; // decay/release curve (exponential)

const STAGE_IDLE = 0, STAGE_ATTACK = 1, STAGE_DECAY = 2, STAGE_SUSTAIN = 3, STAGE_RELEASE = 4, STAGE_KILL = 5;

// --- helpers ---------------------------------------------------------------

function polyblep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}

// Band-limited oscillator sample at phase t (0..1), phase increment dt.
function oscVal(w, t, dt, pw) {
  switch (w) {
    case 0: return 2 * t - 1 - polyblep(t, dt); // saw
    case 1: { // pulse, DC removed so width changes don't shift the offset
      let v = t < pw ? 1 : -1;
      v += polyblep(t, dt);
      let t2 = t - pw; if (t2 < 0) t2 += 1;
      v -= polyblep(t2, dt);
      return v - (2 * pw - 1);
    }
    case 2: return t < 0.5 ? 4 * t - 1 : 3 - 4 * t; // triangle
    default: return Math.sin(TWO_PI * t); // sine
  }
}

function fastTanh(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return x * (27 + x2) / (27 + 9 * x2);
}

function envCoef(rateSamples, ratio) {
  return rateSamples <= 0 ? 0 : Math.exp(-Math.log((1 + ratio) / ratio) / rateSamples);
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

const CR = 4; // control rate divisor for pitch/cutoff (power of two)

// 2^x with ~0.1 cent accuracy; much cheaper than Math.pow in the voice loop.
const POW2 = new Float64Array(129);
for (let i = 0; i < 129; i++) POW2[i] = Math.pow(2, i - 64);
export function exp2(x) {
  if (x > 63) x = 63; else if (x < -63) x = -63;
  const xi = Math.floor(x);
  const f = x - xi;
  const p = 1 + f * (0.6931471805599453 + f * (0.2402265069591007 + f * (0.0555041086648216
    + f * (0.009618129107628477 + f * (0.0013333558146428443 + f * 0.00015403530393381606)))));
  return p * POW2[xi + 64];
}

// Pade approximant of tan(x), accurate to well under 0.1% for 0 <= x <= 0.45*pi.
export function fastTan(x) {
  const x2 = x * x;
  return x * (135135 - x2 * (17325 - x2 * (378 - x2))) / (135135 - x2 * (62370 - x2 * (3150 - 28 * x2)));
}

// --- envelope ----------------------------------------------------------------

class EnvCoefs {
  constructor() { this.aC = 0; this.aB = 0; this.dC = 0; this.dB = 0; this.rC = 0; this.rB = 0; this.kC = 0; this.kB = 0; this.sus = 0; }
  set(sr, a, d, s, r) {
    this.aC = envCoef(a * sr, ENV_RATIO_A);
    this.aB = (1 + ENV_RATIO_A) * (1 - this.aC);
    this.dC = envCoef(d * sr, ENV_RATIO_DR);
    this.dB = (s - ENV_RATIO_DR) * (1 - this.dC);
    this.rC = envCoef(r * sr, ENV_RATIO_DR);
    this.rB = -ENV_RATIO_DR * (1 - this.rC);
    this.kC = envCoef(0.004 * sr, ENV_RATIO_DR);
    this.kB = -ENV_RATIO_DR * (1 - this.kC);
    this.sus = s;
  }
}

class Envelope {
  constructor() { this.stage = STAGE_IDLE; this.v = 0; }
  gateOn() { this.stage = STAGE_ATTACK; }
  gateOff() { if (this.stage !== STAGE_IDLE && this.stage !== STAGE_KILL) this.stage = STAGE_RELEASE; }
  kill() { if (this.stage !== STAGE_IDLE) this.stage = STAGE_KILL; }
  reset() { this.stage = STAGE_IDLE; this.v = 0; }
  next(c) {
    switch (this.stage) {
      case STAGE_ATTACK:
        this.v = c.aB + this.v * c.aC;
        if (this.v >= 1) { this.v = 1; this.stage = STAGE_DECAY; }
        break;
      case STAGE_DECAY:
        this.v = c.dB + this.v * c.dC;
        if (this.v <= c.sus) { this.v = c.sus; this.stage = STAGE_SUSTAIN; }
        break;
      case STAGE_SUSTAIN:
        this.v += (c.sus - this.v) * 0.0005;
        break;
      case STAGE_RELEASE:
        this.v = c.rB + this.v * c.rC;
        if (this.v <= 0) { this.v = 0; this.stage = STAGE_IDLE; }
        break;
      case STAGE_KILL:
        this.v = c.kB + this.v * c.kC;
        if (this.v <= 0) { this.v = 0; this.stage = STAGE_IDLE; }
        break;
    }
    return this.v;
  }
}

// --- voice -------------------------------------------------------------------

class Voice {
  constructor() {
    this.active = false;
    this.gate = false;
    this.killing = false;
    this.sustained = false;
    this.note = 60;
    this.vel = 1;
    this.pitch = 60;
    this.target = 60;
    this.age = 0;
    this.startedAt = 0;
    this.drift = 0;
    this.cutDrift = 0;
    this.ph1 = new Float64Array(MAX_UNI);
    this.ph2 = new Float64Array(MAX_UNI);
    this.phSub = 0;
    this.fs = new Float64Array(12); // filter states: ladder L[0..3] R[4..7], svf L[8,9] R[10,11]
    this.amp = new Envelope();
    this.filt = new Envelope();
  }

  start(e, note, vel, fromPitch) {
    const fresh = !this.active || this.killing;
    if (fresh) {
      for (let u = 0; u < MAX_UNI; u++) {
        this.ph1[u] = u === 0 ? 0 : e.rand01();
        this.ph2[u] = u === 0 ? 0 : e.rand01();
      }
      this.phSub = 0;
      this.fs.fill(0);
      this.amp.reset();
      this.filt.reset();
      this.age = 0;
    }
    this.active = true;
    this.gate = true;
    this.killing = false;
    this.sustained = false;
    this.note = note;
    this.vel = vel;
    this.target = note;
    this.pitch = fromPitch === undefined ? note : fromPitch;
    this.startedAt = e.clock;
    const analog = e.p.analog;
    this.drift = (e.rand01() * 2 - 1) * analog * 0.12;
    this.cutDrift = (e.rand01() * 2 - 1) * analog * 0.3;
    this.amp.gateOn();
    this.filt.gateOn();
  }

  release() {
    this.gate = false;
    this.sustained = false;
    this.amp.gateOff();
    this.filt.gateOff();
  }

  kill() {
    this.gate = false;
    this.killing = true;
    this.amp.kill();
    this.filt.gateOff();
  }

  render(e, L, R, n) {
    const p = e.p, sr = e.sr, invSr = 1 / sr, sm = e.sm;
    const N = e.uniN, detR = e.uniDet, pl1 = e.panL1, pr1 = e.panR1, pl2 = e.panL2, pr2 = e.panR2;
    const r1 = e.osc1Ratio, r2 = e.osc2Ratio;
    const w1 = p.osc1Wave, w2 = p.osc2Wave, subSine = p.subWave === 1;
    const lev1 = sm.osc1Level, lev2 = sm.osc2Level, levSub = sm.subLevel, levNoise = sm.noiseLevel;
    const uniNorm = 1 / Math.sqrt(N);
    const sync = p.osc2Sync > 0;
    const ftype = p.filterType;
    const res = sm.resonance;
    const kLad = res * 4.1;
    const ladComp = 1 + kLad * 0.45;
    const kSvf = 2 - 1.9 * res;
    const drv = 0.5 * (1 + 3 * p.filterDrive);
    const drvOut = 2 / (1 + 1.6 * p.filterDrive);
    const glideC = e.glideCoef;
    const ampC = e.ampC, filtC = e.filtC;
    const velGain = (1 - p.velAmp + p.velAmp * this.vel) * VOICE_GAIN;
    const fenvAmt = p.filterEnvAmt * 7 * (1 - p.filterVel + p.filterVel * this.vel);
    const keyTrk = p.keyTrack / 12;
    const lfoFilt = p.lfoFilter * 3;
    const lfoPitch = p.lfoPitch + e.wheel * p.wheelVib;
    const lfoPw = p.lfoPw * 0.45;
    const lfoAmp = p.lfoAmp;
    const wheelCut = e.wheel * p.wheelCutoff * 4;
    const fadeLen = p.lfoFade * sr;
    const cutLog = sm.cutoffLog2 + this.cutDrift;
    const fMax = sr * 0.45;
    const lfoBuf = e.lfoBuf, bendBuf = e.bendBuf;
    const fs = this.fs, ph1 = this.ph1, ph2 = this.ph2;

    const amp = this.amp, filt = this.filt, target = this.target, drift = this.drift;
    const osc1Pw = p.osc1Pw, osc2Pw = p.osc2Pw, isLadder = ftype === 0;
    let pitchNow = this.pitch, age = this.age, phSub = this.phSub;
    // Control-rate values, refreshed every CR samples.
    let f1 = 0, f2 = 0, pw1 = 0.5, pw2 = 0.5, dtS = 0;
    let G = 0, G2 = 0, G3 = 0, G4 = 0, b = 0, den = 0, a1 = 0, a2 = 0, a3 = 0;
    let fade = 1, finished = false;

    for (let i = 0; i < n; i++) {
      pitchNow += (target - pitchNow) * glideC;
      const aenv = amp.next(ampC);
      const fenv = filt.next(filtC);
      if (amp.stage === STAGE_IDLE) { finished = true; break; }

      if ((i & (CR - 1)) === 0) {
        fade = fadeLen > 0 ? (age < fadeLen ? age / fadeLen : 1) : 1;
        const lfoC = lfoBuf[i] * fade;
        const baseF = 440 * exp2((pitchNow + bendBuf[i] + lfoC * lfoPitch + drift - 69) * (1 / 12));
        f1 = baseF * r1 * invSr; f2 = baseF * r2 * invSr; dtS = f1 * 0.5;
        pw1 = clamp(osc1Pw + lfoC * lfoPw, 0.03, 0.97);
        pw2 = clamp(osc2Pw + lfoC * lfoPw, 0.03, 0.97);
        // Filter cutoff in octaves around the base cutoff.
        const oct = fenv * fenvAmt + (pitchNow - 60) * keyTrk + lfoC * lfoFilt + wheelCut;
        let fc = exp2(cutLog + oct);
        if (fc > fMax) fc = fMax; else if (fc < 15) fc = 15;
        const g = fastTan(Math.PI * fc * invSr);
        if (isLadder) {
          G = g / (1 + g); G2 = G * G; G3 = G2 * G; G4 = G3 * G; b = 1 - G;
          den = 1 / (1 + kLad * G4);
        } else {
          a1 = 1 / (1 + g * (g + kSvf)); a2 = g * a1; a3 = g * a2;
        }
      }
      age++;

      let sL = 0, sR = 0;
      for (let u = 0; u < N; u++) {
        const dt1 = f1 * detR[u];
        const dt2 = f2 * detR[u];
        const t1 = ph1[u], t2 = ph2[u];
        const o1 = oscVal(w1, t1, dt1, pw1) * lev1;
        const o2 = oscVal(w2, t2, dt2, pw2) * lev2;
        sL += o1 * pl1[u] + o2 * pl2[u];
        sR += o1 * pr1[u] + o2 * pr2[u];
        let n1 = t1 + dt1;
        let n2 = t2 + dt2;
        if (n1 >= 1) {
          n1 -= 1;
          if (sync) n2 = (n1 / dt1) * dt2;
        }
        if (n2 >= 1) n2 -= 1;
        ph1[u] = n1; ph2[u] = n2;
      }
      sL *= uniNorm; sR *= uniNorm;

      // Sub oscillator one octave under osc 1, plus noise; both centred.
      let sub = 0;
      if (levSub > 0) sub = (subSine ? Math.sin(TWO_PI * phSub) : oscVal(1, phSub, dtS, 0.5)) * levSub;
      phSub += dtS; if (phSub >= 1) phSub -= 1;
      const noise = levNoise > 0 ? e.randBi() * levNoise * 0.7 : 0;
      const xL = (sL + sub + noise) * drv;
      const xR = (sR + sub + noise) * drv;

      let yL, yR;
      if (isLadder) {
        yL = ladder(xL, fs, 0, G, G2, G3, G4, b, kLad, den) * ladComp;
        yR = ladder(xR, fs, 4, G, G2, G3, G4, b, kLad, den) * ladComp;
      } else {
        yL = svf(fastTanh(xL), fs, 8, a1, a2, a3, kSvf, ftype);
        yR = svf(fastTanh(xR), fs, 10, a1, a2, a3, kSvf, ftype);
      }

      const trem = lfoAmp > 0 ? 1 - lfoAmp * fade * (0.5 - 0.5 * lfoBuf[i]) : 1;
      const gain = aenv * velGain * trem * drvOut * 0.6667;
      L[i] += 1.5 * fastTanh(yL * gain);
      R[i] += 1.5 * fastTanh(yR * gain);
    }

    this.pitch = pitchNow; this.age = age; this.phSub = phSub;
    if (finished) { this.active = false; this.killing = false; this.gate = false; }
  }
}

// Zero-delay-feedback 4-pole ladder (Zavalishin TPT form) with a saturating input stage.
function ladder(x, s, o, G, G2, G3, G4, b, k, den) {
  const S = G3 * b * s[o] + G2 * b * s[o + 1] + G * b * s[o + 2] + b * s[o + 3];
  const y4 = (G4 * x + S) * den;
  const u = fastTanh(x - k * y4);
  let v = (u - s[o]) * G; const y1 = v + s[o]; s[o] = y1 + v;
  v = (y1 - s[o + 1]) * G; const y2 = v + s[o + 1]; s[o + 1] = y2 + v;
  v = (y2 - s[o + 2]) * G; const y3 = v + s[o + 2]; s[o + 2] = y3 + v;
  v = (y3 - s[o + 3]) * G; const y = v + s[o + 3]; s[o + 3] = y + v;
  return y;
}

// Cytomic state-variable filter: type 1 = LP12, 2 = BP12, 3 = HP12.
function svf(x, s, o, a1, a2, a3, k, type) {
  const ic1 = s[o], ic2 = s[o + 1];
  const v3 = x - ic2;
  const v1 = a1 * ic1 + a2 * v3;
  const v2 = ic2 + a2 * ic1 + a3 * v3;
  s[o] = 2 * v1 - ic1;
  s[o + 1] = 2 * v2 - ic2;
  if (type === 1) return v2;
  if (type === 2) return v1 * k;
  return x - k * v1 - v2;
}

// --- effects -----------------------------------------------------------------

class Chorus {
  constructor(sr) {
    this.sr = sr;
    this.size = 8192; this.mask = 8191;
    this.bL = new Float32Array(this.size); this.bR = new Float32Array(this.size);
    this.w = 0; this.ph = 0;
  }
  process(L, R, n, mix, rate, depth) {
    if (mix < 1e-4) return;
    const sr = this.sr, base = 0.0075 * sr, dep = (0.0005 + depth * 0.0045) * sr;
    const inc = rate / sr, mask = this.mask, bL = this.bL, bR = this.bR;
    const dry = 1 - 0.35 * mix, wet = mix * 0.85;
    for (let i = 0; i < n; i++) {
      this.ph += inc; if (this.ph >= 1) this.ph -= 1;
      const tri = this.ph < 0.5 ? 4 * this.ph - 1 : 3 - 4 * this.ph;
      bL[this.w] = L[i]; bR[this.w] = R[i];
      const wl = readFrac(bL, this.w - (base + dep * tri), mask);
      const wr = readFrac(bR, this.w - (base - dep * tri), mask);
      this.w = (this.w + 1) & mask;
      L[i] = L[i] * dry + wl * wet;
      R[i] = R[i] * dry + wr * wet;
    }
  }
}

function readFrac(buf, pos, mask) {
  const i0 = Math.floor(pos);
  const f = pos - i0;
  const a = buf[i0 & mask], b = buf[(i0 + 1) & mask];
  return a + (b - a) * f;
}

class Delay {
  constructor(sr) {
    this.sr = sr;
    let size = 1; while (size < sr * 3.2) size <<= 1;
    this.size = size; this.mask = size - 1;
    this.bL = new Float32Array(size); this.bR = new Float32Array(size);
    this.w = 0; this.dt = 0; this.lpL = 0; this.lpR = 0; this.tail = 0;
  }
  process(L, R, n, mix, seconds, fb, tone, pingPong) {
    if (mix < 1e-4 && this.tail <= 0) return;
    const sr = this.sr, mask = this.mask, bL = this.bL, bR = this.bR;
    const target = clamp(seconds * sr, 16, this.size - 4);
    if (this.dt === 0) this.dt = target;
    const lpc = 1 - Math.exp(-TWO_PI * (700 * Math.pow(22, tone)) / sr);
    for (let i = 0; i < n; i++) {
      this.dt += (target - this.dt) * 0.0004;
      const pos = this.w - this.dt;
      const dL = readFrac(bL, pos, mask), dR = readFrac(bR, pos, mask);
      this.lpL += (dL - this.lpL) * lpc;
      this.lpR += (dR - this.lpR) * lpc;
      let inL, inR;
      if (pingPong) {
        inL = (L[i] + R[i]) * 0.5 + this.lpR * fb;
        inR = this.lpL * fb;
      } else {
        inL = L[i] + this.lpL * fb;
        inR = R[i] + this.lpR * fb;
      }
      bL[this.w] = fastTanh(inL);
      bR[this.w] = fastTanh(inR);
      this.w = (this.w + 1) & mask;
      L[i] += dL * mix;
      R[i] += dR * mix;
    }
    // Keep processing for a while after mix goes to zero so the buffer drains cleanly.
    this.tail = mix >= 1e-4 ? sr * 4 : this.tail - n;
  }
}

const COMB_TUNING = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASS_TUNING = [556, 441, 341, 225];

class Reverb {
  // Freeverb-style stereo reverb (8 damped combs + 4 allpasses per side).
  constructor(sr) {
    const s = sr / 44100;
    const mk = (len) => ({ buf: new Float32Array(Math.max(8, Math.round(len * s))), i: 0, st: 0 });
    this.cL = COMB_TUNING.map((t) => mk(t)); this.cR = COMB_TUNING.map((t) => mk(t + 23));
    this.aL = ALLPASS_TUNING.map((t) => mk(t)); this.aR = ALLPASS_TUNING.map((t) => mk(t + 23));
    this.tail = 0; this.sr = sr;
  }
  process(L, R, n, mix, size, damp) {
    if (mix < 1e-4 && this.tail <= 0) return;
    const fb = 0.7 + size * 0.28, d1 = 0.05 + damp * 0.4, d2 = 1 - d1;
    const dry = 1 - 0.45 * mix, wet = mix * 2.2;
    const cL = this.cL, cR = this.cR, aL = this.aL, aR = this.aR;
    for (let i = 0; i < n; i++) {
      const inp = (L[i] + R[i]) * 0.015;
      let oL = 0, oR = 0;
      for (let c = 0; c < 8; c++) {
        oL += comb(cL[c], inp, fb, d1, d2);
        oR += comb(cR[c], inp, fb, d1, d2);
      }
      for (let a = 0; a < 4; a++) { oL = allpass(aL[a], oL); oR = allpass(aR[a], oR); }
      L[i] = L[i] * dry + oL * wet;
      R[i] = R[i] * dry + oR * wet;
    }
    this.tail = mix >= 1e-4 ? this.sr * 8 : this.tail - n;
  }
}

function comb(c, x, fb, d1, d2) {
  const out = c.buf[c.i];
  c.st = out * d2 + c.st * d1;
  c.buf[c.i] = x + c.st * fb;
  if (++c.i >= c.buf.length) c.i = 0;
  return out;
}

function allpass(a, x) {
  const b = a.buf[a.i];
  a.buf[a.i] = x + b * 0.5;
  if (++a.i >= a.buf.length) a.i = 0;
  return b - x;
}

// --- engine ------------------------------------------------------------------

export class SynthEngine {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.p = defaultEngineValues();
    this.voices = Array.from({ length: MAX_VOICES }, () => new Voice());
    this.clock = 0;
    this.rng = 0x9e3779b9;

    // Performance state
    this.held = [];        // physically held keys, in press order: {note, vel}
    this.sustainPedal = false;
    this.pedalHeld = new Set();
    this.stack = [];       // notes currently "on" for mono voicing
    this.lastPitch = -1;
    this.bendTarget = 0; this.bendSm = 0;
    this.wheel = 0;

    // Arpeggiator
    this.arp = { notes: [], counter: 0, idx: 0, cur: -1, gateLeft: 0, lastRand: -1 };

    // LFO
    this.lfoPh = 0; this.sh = 0;

    // Smoothed params
    this.sm = {
      cutoffLog2: Math.log2(this.p.cutoff), resonance: this.p.resonance,
      osc1Level: this.p.osc1Level, osc2Level: this.p.osc2Level, subLevel: this.p.subLevel,
      noiseLevel: this.p.noiseLevel, volume: this.p.volume, drive: this.p.driveAmt,
      chorusMix: this.p.chorusMix, delayMix: this.p.delayMix, reverbMix: this.p.reverbMix,
      delayFeedback: this.p.delayFeedback,
    };

    // Per-block derived values
    this.ampC = new EnvCoefs(); this.filtC = new EnvCoefs();
    this.uniN = 1;
    this.uniDet = new Float64Array(MAX_UNI);
    this.panL1 = new Float64Array(MAX_UNI); this.panR1 = new Float64Array(MAX_UNI);
    this.panL2 = new Float64Array(MAX_UNI); this.panR2 = new Float64Array(MAX_UNI);
    this.osc1Ratio = 1; this.osc2Ratio = 1; this.glideCoef = 1;
    this.lfoBuf = new Float64Array(SUB); this.bendBuf = new Float64Array(SUB);
    this.busL = new Float32Array(SUB); this.busR = new Float32Array(SUB);

    // Effects and master
    this.chorus = new Chorus(sampleRate);
    this.delay = new Delay(sampleRate);
    this.reverb = new Reverb(sampleRate);
    this.dcL = { x: 0, y: 0 }; this.dcR = { x: 0, y: 0 };
    this.limEnv = 0;
    this.peakL = 0; this.peakR = 0;

    this.dirty = true;
    this.updateDerived();
  }

  // --- randomness ---
  rand01() {
    let x = this.rng;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rng = x >>> 0;
    return this.rng / 4294967296;
  }
  randBi() { return this.rand01() * 2 - 1; }

  // --- parameters ---
  setParam(id, value) {
    const def = PARAM_MAP[id];
    if (!def) return;
    let v = Number(value);
    if (!Number.isFinite(v)) return;
    v = clamp(v, def.min, def.max);
    if (def.curve === 'int' || def.curve === 'enum' || def.curve === 'bool') v = Math.round(v);
    const old = this.p[id];
    this.p[id] = v;
    this.dirty = true;
    if (old === v) return;
    if (id === 'voiceMode') this.panic(false);
    else if (id === 'arpOn') this.toggleArp(v > 0);
    else if (id === 'arpLatch' && !v) {
      this.arp.notes = this.arp.notes.filter((a) => this.held.some((h) => h.note === a.note));
    }
  }

  setParams(obj) {
    // Apply mode-changing params last so they see the rest of the preset.
    const late = ['voiceMode', 'arpOn'];
    for (const id of Object.keys(obj)) if (!late.includes(id)) this.setParam(id, obj[id]);
    for (const id of late) if (id in obj) this.setParam(id, obj[id]);
  }

  updateDerived() {
    const p = this.p, sr = this.sr;
    this.ampC.set(sr, p.aAttack, p.aDecay, p.aSustain, p.aRelease);
    this.filtC.set(sr, p.fAttack, p.fDecay, p.fSustain, p.fRelease);
    const N = this.uniN = p.unison;
    const spreadSemis = p.uniDetune * 0.5;
    for (let u = 0; u < MAX_UNI; u++) {
      const pos = N > 1 ? (u / (N - 1)) * 2 - 1 : 0;
      // Slightly curved spread like classic supersaws: outer voices detune further.
      const det = Math.sign(pos) * Math.pow(Math.abs(pos), 1.3) * spreadSemis;
      this.uniDet[u] = Math.pow(2, det / 12);
      const pan = pos * p.uniSpread;
      const a = (pan + 1) * Math.PI / 4;
      this.panL1[u] = Math.cos(a) * Math.SQRT2; this.panR1[u] = Math.sin(a) * Math.SQRT2;
      const a2 = (-pan + 1) * Math.PI / 4;
      this.panL2[u] = Math.cos(a2) * Math.SQRT2; this.panR2[u] = Math.sin(a2) * Math.SQRT2;
    }
    this.osc1Ratio = Math.pow(2, p.osc1Oct);
    this.osc2Ratio = Math.pow(2, p.osc2Oct + (p.osc2Semi + p.osc2Fine / 100) / 12);
    this.glideCoef = p.glide < 0.001 ? 1 : 1 - Math.exp(-1 / (p.glide * 0.25 * sr));
    this.dirty = false;
  }

  // --- note input (from keyboard / MIDI) ---
  noteOn(note, velocity = 0.8) {
    note = clamp(Math.round(note), 0, 127);
    const vel = clamp(velocity, 0, 1);
    if (vel <= 0) { this.noteOff(note); return; }
    this.held = this.held.filter((h) => h.note !== note);
    this.held.push({ note, vel });
    this.pedalHeld.delete(note);
    if (this.p.arpOn) {
      const a = this.arp;
      if (this.p.arpLatch && this.held.length === 1) a.notes = [];
      if (!a.notes.some((x) => x.note === note)) a.notes.push({ note, vel });
      return;
    }
    this.playNote(note, vel);
  }

  noteOff(note) {
    note = clamp(Math.round(note), 0, 127);
    const wasHeld = this.held.some((h) => h.note === note);
    this.held = this.held.filter((h) => h.note !== note);
    if (this.p.arpOn) {
      if (!this.p.arpLatch) this.arp.notes = this.arp.notes.filter((x) => x.note !== note);
      return;
    }
    if (!wasHeld) return;
    if (this.sustainPedal) { this.pedalHeld.add(note); return; }
    this.stopNote(note);
  }

  setSustain(on) {
    this.sustainPedal = !!on;
    if (!on) {
      for (const n of this.pedalHeld) if (!this.held.some((h) => h.note === n)) this.stopNote(n);
      this.pedalHeld.clear();
    }
  }

  setBend(v) { this.bendTarget = clamp(v, -1, 1); }
  setModWheel(v) { this.wheel = clamp(v, 0, 1); }

  panic(hard = true) {
    for (const v of this.voices) {
      if (!v.active) continue;
      if (hard) { v.active = false; v.amp.reset(); v.filt.reset(); v.gate = false; v.killing = false; }
      else v.kill();
    }
    this.held = []; this.stack = []; this.pedalHeld.clear();
    this.arp.notes = []; this.arp.cur = -1; this.arp.counter = 0; this.arp.idx = 0;
  }

  toggleArp(on) {
    const a = this.arp;
    if (on) {
      for (const h of this.held) this.stopNote(h.note);
      for (const n of this.pedalHeld) this.stopNote(n);
      this.pedalHeld.clear();
      a.notes = this.held.map((h) => ({ note: h.note, vel: h.vel }));
      a.counter = 0; a.idx = 0; a.cur = -1;
    } else {
      if (a.cur >= 0) this.stopNote(a.cur);
      a.cur = -1; a.notes = [];
      for (const h of this.held) this.playNote(h.note, h.vel);
    }
  }

  // --- voicing ---
  playNote(note, vel) {
    const mode = this.p.voiceMode;
    if (mode === 0) this.polyOn(note, vel);
    else this.monoOn(note, vel, mode === 2);
    this.lastPitch = note;
  }

  stopNote(note) {
    if (this.p.voiceMode === 0) {
      for (const v of this.voices) if (v.active && v.gate && v.note === note) v.release();
    } else {
      this.monoOff(note, this.p.voiceMode === 2);
    }
  }

  anyGated() {
    for (const v of this.voices) if (v.active && v.gate) return true;
    return false;
  }

  maybeRetrigLfo() {
    if (!this.anyGated()) this.lfoPh = 0;
  }

  polyOn(note, vel) {
    this.maybeRetrigLfo();
    const glideFrom = this.p.glide >= 0.001 && this.lastPitch >= 0 ? this.lastPitch : undefined;
    // Re-use a voice already playing this note.
    for (const v of this.voices) {
      if (v.active && !v.killing && v.note === note) { v.start(this, note, vel, glideFrom ?? v.pitch); return; }
    }
    // Enforce polyphony by stealing: quietest released voice first, then oldest held voice.
    let sounding = 0;
    for (const v of this.voices) if (v.active && !v.killing) sounding++;
    if (sounding >= this.p.polyphony) {
      let victim = null;
      for (const v of this.voices) {
        if (!v.active || v.killing || v.gate) continue;
        if (!victim || v.amp.v < victim.amp.v) victim = v;
      }
      if (!victim) {
        for (const v of this.voices) {
          if (!v.active || v.killing) continue;
          if (!victim || v.startedAt < victim.startedAt) victim = v;
        }
      }
      if (victim) victim.kill();
    }
    let free = this.voices.find((v) => !v.active);
    if (!free) {
      // Every pool voice is busy (lots of fast-fading kills); take the quietest.
      free = this.voices.reduce((a, b) => (b.amp.v < a.amp.v ? b : a));
      free.active = false;
    }
    free.start(this, note, vel, glideFrom);
  }

  monoVoice() { return this.voices[0]; }

  monoOn(note, vel, legato) {
    const v = this.monoVoice();
    const wasGated = v.active && v.gate;
    this.stack = this.stack.filter((n) => n !== note);
    this.stack.push(note);
    if (!wasGated) this.maybeRetrigLfo();
    const glide = this.p.glide >= 0.001;
    if (legato && wasGated) {
      v.target = note; v.note = note;
      if (!glide) v.pitch = note;
      return;
    }
    const from = v.active && glide ? v.pitch : (glide && this.lastPitch >= 0 ? this.lastPitch : undefined);
    v.start(this, note, vel, from);
  }

  monoOff(note, legato) {
    const v = this.monoVoice();
    const top = this.stack[this.stack.length - 1];
    this.stack = this.stack.filter((n) => n !== note);
    if (!v.active || !v.gate) return;
    if (note !== top) return;
    if (this.stack.length) {
      const back = this.stack[this.stack.length - 1];
      if (legato) {
        v.target = back; v.note = back;
        if (this.p.glide < 0.001) v.pitch = back;
      } else {
        v.start(this, back, v.vel, this.p.glide >= 0.001 ? v.pitch : undefined);
      }
      this.lastPitch = back;
    } else {
      v.release();
    }
  }

  // --- arpeggiator ---
  arpSequence() {
    const a = this.arp, p = this.p;
    const base = p.arpMode === 4 ? a.notes.slice() : a.notes.slice().sort((x, y) => x.note - y.note);
    const seq = [];
    for (let o = 0; o < p.arpOctaves; o++) {
      for (const b of base) if (b.note + 12 * o <= 127) seq.push({ note: b.note + 12 * o, vel: b.vel });
    }
    if (p.arpMode === 1) seq.reverse();
    else if (p.arpMode === 2 && seq.length > 2) {
      for (let i = seq.length - 2; i >= 1; i--) seq.push(seq[i]);
    }
    return seq;
  }

  arpTick(len) {
    const a = this.arp, p = this.p;
    if (!p.arpOn) return;
    if (a.notes.length === 0) {
      if (a.cur >= 0) { this.stopNote(a.cur); a.cur = -1; }
      a.counter = 0; a.idx = 0;
      return;
    }
    const stepLen = divisionBeats(ARP_RATES[p.arpRate]) * 60 / p.bpm * this.sr;
    if (a.cur >= 0 && a.gateLeft > 0 && p.arpGate < 0.99) {
      a.gateLeft -= len;
      if (a.gateLeft <= 0) { this.stopNote(a.cur); a.cur = -1; }
    }
    a.counter -= len;
    if (a.counter > 0) return;
    a.counter += stepLen;
    if (a.counter < 0) a.counter = stepLen;
    const seq = this.arpSequence();
    if (!seq.length) return;
    let pick;
    if (p.arpMode === 3) {
      let r = Math.floor(this.rand01() * seq.length);
      if (seq.length > 1 && r === a.lastRand) r = (r + 1) % seq.length;
      a.lastRand = r; pick = seq[r];
    } else {
      pick = seq[a.idx % seq.length]; a.idx++;
    }
    const prev = a.cur;
    this.playNote(pick.note, pick.vel);
    if (prev >= 0 && prev !== pick.note) this.stopNote(prev);
    a.cur = pick.note;
    a.gateLeft = p.arpGate * stepLen;
  }

  // --- audio ---
  process(outL, outR, n) {
    const p = this.p, sm = this.sm, sr = this.sr;
    const smc = 1 - Math.exp(-SUB / (0.012 * sr));
    const lfoInc = p.lfoRate / sr;
    const lfoWave = p.lfoWave;
    const busL = this.busL, busR = this.busR;
    const delaySecs = divisionBeats(DELAY_TIMES[p.delayTime]) * 60 / p.bpm;
    const mono = outR === outL || !outR;

    for (let off = 0; off < n; off += SUB) {
      const len = Math.min(SUB, n - off);
      if (this.dirty) this.updateDerived();
      this.arpTick(len);

      sm.cutoffLog2 += (Math.log2(p.cutoff) - sm.cutoffLog2) * smc;
      sm.resonance += (p.resonance - sm.resonance) * smc;
      sm.osc1Level += (p.osc1Level - sm.osc1Level) * smc;
      sm.osc2Level += (p.osc2Level - sm.osc2Level) * smc;
      sm.subLevel += (p.subLevel - sm.subLevel) * smc;
      sm.noiseLevel += (p.noiseLevel - sm.noiseLevel) * smc;
      sm.volume += (p.volume - sm.volume) * smc;
      sm.drive += (p.driveAmt - sm.drive) * smc;
      sm.chorusMix += (p.chorusMix - sm.chorusMix) * smc;
      sm.delayMix += (p.delayMix - sm.delayMix) * smc;
      sm.reverbMix += (p.reverbMix - sm.reverbMix) * smc;
      sm.delayFeedback += (p.delayFeedback - sm.delayFeedback) * smc;

      // Global LFO and pitch bend for this sub-block.
      const bendSemis = this.bendTarget * p.bendRange;
      for (let i = 0; i < len; i++) {
        this.lfoPh += lfoInc;
        if (this.lfoPh >= 1) { this.lfoPh -= 1; this.sh = this.randBi(); }
        const ph = this.lfoPh;
        let l;
        switch (lfoWave) {
          case 0: l = Math.sin(TWO_PI * ph); break;
          case 1: l = ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph; break;
          case 2: l = 1 - 2 * ph; break;
          case 3: l = ph < 0.5 ? 1 : -1; break;
          default: l = this.sh;
        }
        this.lfoBuf[i] = l;
        this.bendSm += (bendSemis - this.bendSm) * 0.004;
        this.bendBuf[i] = this.bendSm;
      }

      busL.fill(0); busR.fill(0);
      for (const v of this.voices) if (v.active) v.render(this, busL, busR, len);

      // Master drive
      const drive = sm.drive;
      if (drive > 0.002) {
        const g = 1 + drive * drive * 24;
        const norm = 0.5 / fastTanh(g * 0.5);
        for (let i = 0; i < len; i++) {
          busL[i] = fastTanh(busL[i] * g) * norm;
          busR[i] = fastTanh(busR[i] * g) * norm;
        }
      }

      this.chorus.process(busL, busR, len, sm.chorusMix, p.chorusRate, p.chorusDepth);
      this.delay.process(busL, busR, len, sm.delayMix, delaySecs, sm.delayFeedback, p.delayTone, p.delayPingPong > 0);
      this.reverb.process(busL, busR, len, sm.reverbMix, p.reverbSize, p.reverbDamp);

      // Master: volume, DC blocker, peak limiter, safety clip.
      const vol = sm.volume * sm.volume * 1.5;
      const rel = Math.exp(-1 / (0.12 * sr));
      for (let i = 0; i < len; i++) {
        let l = busL[i] * vol, r = busR[i] * vol;
        const dcl = l - this.dcL.x + 0.9995 * this.dcL.y; this.dcL.x = l; this.dcL.y = dcl; l = dcl;
        const dcr = r - this.dcR.x + 0.9995 * this.dcR.y; this.dcR.x = r; this.dcR.y = dcr; r = dcr;
        const pk = Math.max(Math.abs(l), Math.abs(r));
        this.limEnv = pk > this.limEnv ? pk : this.limEnv * rel + pk * (1 - rel);
        if (this.limEnv > 0.9) { const gr = 0.9 / this.limEnv; l *= gr; r *= gr; }
        l = clamp(l, -1, 1); r = clamp(r, -1, 1);
        if (mono) outL[off + i] = (l + r) * 0.5;
        else { outL[off + i] = l; outR[off + i] = r; }
        const al = Math.abs(l), ar = Math.abs(r);
        if (al > this.peakL) this.peakL = al;
        if (ar > this.peakR) this.peakR = ar;
      }
      this.clock += len;
    }
  }

  // Message protocol shared by the AudioWorklet and the main-thread fallback.
  handle(m) {
    switch (m.t) {
      case 'p': this.setParam(m.id, m.v); break;
      case 'ps': this.setParams(m.v); break;
      case 'on': this.noteOn(m.n, m.v); break;
      case 'off': this.noteOff(m.n); break;
      case 'bend': this.setBend(m.v); break;
      case 'mod': this.setModWheel(m.v); break;
      case 'sus': this.setSustain(m.v); break;
      case 'panic': this.panic(true); break;
    }
  }

  // Snapshot for the UI; resets peak meters.
  status() {
    const notes = [];
    let voices = 0;
    for (const v of this.voices) {
      if (!v.active || v.killing) continue;
      voices++;
      if (v.gate) notes.push(v.note);
    }
    const s = { voices, notes, peakL: this.peakL, peakR: this.peakR, arp: this.arp.cur };
    this.peakL = 0; this.peakR = 0;
    return s;
  }
}

export { PARAMS };
