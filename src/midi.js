// Web MIDI input: notes, velocity, pitch bend, mod wheel, sustain pedal, and
// MIDI learn (map any CC to any knob). Listens to every connected input.
const MAP_KEY = 'minisynth.midimap.v1';

export class Midi {
  constructor(handlers) {
    this.h = handlers; // { noteOn, noteOff, bend, mod, sustain, panic, cc(paramId, 0..1), devices(names) }
    this.access = null;
    this.learnParam = null;
    this.map = loadMap();
  }

  get supported() { return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator; }

  async start() {
    if (!this.supported || this.access) return !!this.access;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (err) {
      console.warn('MIDI access denied:', err);
      this.h.devices(null);
      return false;
    }
    this.access.onstatechange = () => this.attach();
    this.attach();
    return true;
  }

  attach() {
    const names = [];
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = (e) => this.message(e.data);
      if (input.state === 'connected') names.push(input.name);
    }
    this.h.devices(names);
  }

  learn(paramId) { this.learnParam = paramId; }
  cancelLearn() { this.learnParam = null; }
  mappingFor(paramId) {
    for (const [cc, id] of Object.entries(this.map)) if (id === paramId) return Number(cc);
    return null;
  }
  unmap(paramId) {
    for (const [cc, id] of Object.entries(this.map)) if (id === paramId) delete this.map[cc];
    saveMap(this.map);
  }

  message(data) {
    const [status, d1 = 0, d2 = 0] = data;
    const type = status & 0xf0;
    switch (type) {
      case 0x90:
        if (d2 > 0) this.h.noteOn(d1, d2 / 127); else this.h.noteOff(d1);
        break;
      case 0x80:
        this.h.noteOff(d1);
        break;
      case 0xe0:
        this.h.bend((((d2 << 7) | d1) - 8192) / 8192);
        break;
      case 0xb0:
        this.control(d1, d2);
        break;
    }
  }

  control(cc, value) {
    if (this.learnParam && cc !== 64 && cc !== 120 && cc !== 123) {
      for (const k of Object.keys(this.map)) if (this.map[k] === this.learnParam) delete this.map[k];
      this.map[cc] = this.learnParam;
      saveMap(this.map);
      const id = this.learnParam;
      this.learnParam = null;
      this.h.learned(id, cc);
    }
    if (this.map[cc]) { this.h.cc(this.map[cc], value / 127); return; }
    if (cc === 1) this.h.mod(value / 127);
    else if (cc === 64) this.h.sustain(value >= 64);
    else if (cc === 120 || cc === 123) this.h.panic();
  }
}

function loadMap() {
  try { return JSON.parse(localStorage.getItem(MAP_KEY)) || {}; } catch { return {}; }
}
function saveMap(map) {
  try { localStorage.setItem(MAP_KEY, JSON.stringify(map)); } catch { /* storage unavailable */ }
}
