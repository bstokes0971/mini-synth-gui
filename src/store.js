// Patch state shared by every control. Sends changes to the audio engine, keeps
// the last patch in localStorage, and lets the display know what was touched.
import { PARAMS, PARAM_MAP, defaultEngineValues, toEngineValue } from './params.js';

const PATCH_KEY = 'minisynth.patch.v2';

export class Store {
  constructor(audio) {
    this.audio = audio;
    this.values = defaultEngineValues();
    this.defaults = defaultEngineValues();
    this.listeners = new Map();
    this.touchListeners = [];
    this.changeListeners = [];
    this.saveTimer = 0;
  }

  get(id) { return this.values[id]; }
  defaultOf(id) { return this.defaults[id]; }

  on(id, fn) {
    if (!this.listeners.has(id)) this.listeners.set(id, []);
    this.listeners.get(id).push(fn);
    fn(this.values[id]);
  }
  onTouch(fn) { this.touchListeners.push(fn); }
  onChange(fn) { this.changeListeners.push(fn); }

  touch(id) { for (const fn of this.touchListeners) fn(id, this.values[id]); }

  set(id, value, { touch = false, send = true } = {}) {
    const p = PARAM_MAP[id];
    if (!p) return;
    const v = toEngineValue(p, value);
    const changed = v !== this.values[id];
    this.values[id] = v;
    if (changed) {
      for (const fn of this.listeners.get(id) || []) fn(v);
      if (send) this.audio.send({ t: 'p', id, v });
      for (const fn of this.changeListeners) fn(id, v);
      this.persistSoon();
    }
    if (touch) this.touch(id);
  }

  // Replace the whole patch (preset load).
  load(values) {
    for (const p of PARAMS) this.values[p.id] = values[p.id] ?? this.defaults[p.id];
    for (const p of PARAMS) for (const fn of this.listeners.get(p.id) || []) fn(this.values[p.id]);
    this.audio.send({ t: 'ps', v: { ...this.values } });
    this.persistSoon();
  }

  persistSoon(meta) {
    if (meta) this.meta = meta;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try { localStorage.setItem(PATCH_KEY, JSON.stringify({ values: this.values, meta: this.meta })); } catch { /* storage unavailable */ }
    }, 400);
  }

  static restore() {
    try {
      const raw = localStorage.getItem(PATCH_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data.values !== 'object') return null;
      const values = defaultEngineValues();
      for (const p of PARAMS) if (p.id in data.values) values[p.id] = toEngineValue(p, data.values[p.id]);
      return { values, meta: data.meta || null };
    } catch {
      return null;
    }
  }
}
