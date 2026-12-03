import { PARAM_MAP, formatValue, fromNorm } from './params.js';
import { PRESETS, presetToEngine, engineToPreset } from './presets.js';
import { AudioHost } from './audio.js';
import { Store } from './store.js';
import { Midi } from './midi.js';
import { knob, segmented, toggle, longLabel, el } from './ui/controls.js';
import { Keyboard, QWERTY, noteName } from './ui/keyboard.js';
import { Wheel } from './ui/wheels.js';
import { Lcd } from './ui/lcd.js';

const $ = (id) => document.getElementById(id);

// Panel layout. '|' starts a new group inside a row.
const MODULES = [
  { id: 'osc1', title: 'oscillator 1', family: 'source', rows: [['osc1Wave'], ['osc1Oct', 'osc1Pw', 'osc1Level']] },
  { id: 'osc2', title: 'oscillator 2', family: 'source', rows: [['osc2Wave', 'osc2Sync'], ['osc2Oct', 'osc2Semi', 'osc2Fine', 'osc2Pw', 'osc2Level']] },
  { id: 'mixer', title: 'sub and noise', family: 'source', rows: [['subWave'], ['subLevel', 'noiseLevel']] },
  { id: 'filter', title: 'filter', family: 'filter', rows: [['filterType'], [['cutoff', 'big'], 'resonance', 'filterEnvAmt', 'keyTrack', 'filterVel', 'filterDrive']] },
  { id: 'fenv', title: 'filter envelope', family: 'filter', rows: [['fAttack', 'fDecay', 'fSustain', 'fRelease']] },
  { id: 'aenv', title: 'amp envelope', family: 'mod', rows: [['aAttack', 'aDecay', 'aSustain', 'aRelease']] },
  { id: 'lfo', title: 'lfo', family: 'mod', rows: [['lfoWave'], ['lfoRate', 'lfoFade', '|', 'lfoPitch', 'lfoFilter', 'lfoPw', 'lfoAmp', '|', 'wheelVib', 'wheelCutoff']] },
  { id: 'voice', title: 'voicing', family: 'mod', rows: [['voiceMode'], ['polyphony', 'glide', 'bendRange', '|', 'unison', 'uniDetune', 'uniSpread', '|', 'velAmp', 'analog']] },
  { id: 'arp', title: 'arpeggiator', family: 'mod', rows: [['arpOn', 'arpLatch', 'arpMode'], ['arpRate', 'arpOctaves', 'arpGate', 'bpm']] },
  { id: 'fx', title: 'effects', family: 'mod', rows: [['driveAmt', '|', 'chorusMix', 'chorusRate', 'chorusDepth', '|', 'delayMix', 'delayTime', 'delayFeedback', 'delayTone', 'delayPingPong', '|', 'reverbMix', 'reverbSize', 'reverbDamp']] },
];
const ICON_ENUMS = new Set(['osc1Wave', 'osc2Wave', 'subWave', 'lfoWave']);
const USER_PRESETS_KEY = 'minisynth.user-presets.v1';

const audio = new AudioHost();
const store = new Store(audio);
const controlNodes = new Map();

const lcd = new Lcd({ canvas: $('scope'), main: $('lcd-main'), sub: $('lcd-sub'), meterL: $('meter-l'), meterR: $('meter-r') });

// --- MIDI ---------------------------------------------------------------------------

const midi = new Midi({
  noteOn: (n, v) => noteOn(n, v),
  noteOff: (n) => noteOff(n),
  bend: (v) => { bendWheel.set(v, false); audio.send({ t: 'bend', v }); },
  mod: (v) => { modWheel.set(v, false); audio.send({ t: 'mod', v }); },
  sustain: (on) => audio.send({ t: 'sus', v: on }),
  panic: () => panic(),
  cc: (id, n) => store.set(id, fromNorm(PARAM_MAP[id], n), { touch: true }),
  learned: (id, cc) => {
    const node = controlNodes.get(id);
    node?.classList.remove('learning');
    node?.classList.add('mapped');
    for (const [otherId, other] of controlNodes) if (otherId !== id && midi.mappingFor(otherId) === null) other.classList.remove('mapped');
    lcd.flash(`CC ${cc}`, `Now controls ${longLabel(PARAM_MAP[id]).toLowerCase()}`);
  },
  devices: (names) => {
    $('status-midi').textContent = names === null
      ? 'MIDI access was blocked'
      : names.length ? `MIDI: ${names.join(', ')}` : 'No MIDI device connected';
  },
});
if (!midi.supported) $('status-midi').textContent = 'MIDI needs Chrome or Edge';

function onLearn(id, node) {
  if (!midi.supported) { lcd.flash('No MIDI here', 'Web MIDI needs Chrome or Edge'); return; }
  ensureAudio();
  midi.start();
  if (midi.learnParam === id) {
    midi.cancelLearn();
    node.classList.remove('learning');
    lcd.flash('Mapping cancelled', longLabel(PARAM_MAP[id]));
    return;
  }
  if (midi.mappingFor(id) !== null) {
    midi.unmap(id);
    node.classList.remove('mapped');
    lcd.flash('Mapping removed', longLabel(PARAM_MAP[id]));
    return;
  }
  if (midi.learnParam) controlNodes.get(midi.learnParam)?.classList.remove('learning');
  midi.learn(id);
  node.classList.add('learning');
  lcd.flash('Move a MIDI control', `to map ${longLabel(PARAM_MAP[id]).toLowerCase()}`, 8000);
}

// --- Panel ------------------------------------------------------------------------------

function control(item) {
  const [id, flag] = Array.isArray(item) ? item : [item];
  const p = PARAM_MAP[id];
  let node;
  if (p.curve === 'bool') node = toggle(p, store);
  else if (p.curve === 'enum' && p.options.length <= 5) node = segmented(p, store, { icons: ICON_ENUMS.has(id) });
  else node = knob(p, store, { big: flag === 'big', onLearn });
  controlNodes.set(id, node);
  if (midi.mappingFor(id) !== null) node.classList.add('mapped');
  return node;
}

function buildModules() {
  const root = $('modules');
  for (const def of MODULES) {
    const sec = el('section', { class: `module m-${def.id}`, 'data-family': def.family, 'aria-label': def.title });
    sec.append(el('h2', { class: 'module-title', text: def.title }));
    for (const row of def.rows) {
      const rowEl = el('div', { class: 'controls' });
      const groups = [[]];
      for (const item of row) {
        if (item === '|') groups.push([]);
        else groups[groups.length - 1].push(control(item));
      }
      if (groups.length === 1) rowEl.append(...groups[0]);
      else for (const g of groups) rowEl.append(el('div', { class: 'group' }, ...g));
      sec.append(rowEl);
    }
    root.append(sec);
  }
  const master = knob(PARAM_MAP.volume, store, { big: true, onLearn, cap: 'var(--cap-master)' });
  controlNodes.set('volume', master);
  $('master').append(master);
}

// --- Presets ------------------------------------------------------------------------------

let userPresets = loadUserPresets();
let current = { name: 'Init', category: 'Basic' };
let edited = false;
let loading = false;

function loadUserPresets() {
  try {
    const list = JSON.parse(localStorage.getItem(USER_PRESETS_KEY));
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === 'string' && p.params) : [];
  } catch { return []; }
}
function saveUserPresets() {
  try { localStorage.setItem(USER_PRESETS_KEY, JSON.stringify(userPresets)); } catch { /* storage unavailable */ }
}
const allPresets = () => [...PRESETS, ...userPresets];

function loadPreset(preset) {
  loading = true;
  store.load(presetToEngine(preset));
  loading = false;
  current = { name: preset.name, category: preset.category };
  edited = false;
  store.persistSoon({ ...current, edited });
  refreshPresetUi();
  lcd.flash(preset.name, `${preset.category} preset`, 1200);
}

function stepPreset(dir) {
  const list = allPresets();
  const i = list.findIndex((p) => p.name === current.name);
  loadPreset(list[(i + dir + list.length) % list.length] || list[0]);
}

function refreshPresetUi() {
  const btn = $('preset-open');
  btn.textContent = current.name;
  if (edited) btn.append(el('span', { class: 'edited', text: ' (edited)' }));
  updateIdleLcd();
}

store.onChange(() => {
  if (loading || edited) return;
  edited = true;
  store.persistSoon({ ...current, edited });
  refreshPresetUi();
});

function openPresetMenu() {
  const menu = $('preset-menu');
  menu.textContent = '';
  let category = null;
  for (const p of allPresets()) {
    if (p.category !== category) {
      category = p.category;
      menu.append(el('h3', { text: category }));
    }
    const opt = el('div', { role: 'option', tabindex: '-1', 'aria-selected': String(p.name === current.name) }, document.createTextNode(p.name));
    if (p.category === 'User') {
      const del = el('button', { class: 'del', type: 'button', 'aria-label': `Delete ${p.name}`, text: 'Delete' });
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        userPresets = userPresets.filter((u) => u !== p);
        saveUserPresets();
        openPresetMenu();
      });
      opt.append(del);
    }
    opt.addEventListener('click', () => { closePresetMenu(); $('preset-open').focus(); loadPreset(p); });
    opt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); opt.click(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        const opts = [...menu.querySelectorAll('[role=option]')];
        const i = opts.indexOf(opt) + (e.key === 'ArrowDown' ? 1 : -1);
        opts[Math.max(0, Math.min(opts.length - 1, i))].focus();
      } else if (e.key === 'Escape') { e.stopPropagation(); closePresetMenu(); $('preset-open').focus(); }
    });
    menu.append(opt);
  }
  menu.hidden = false;
  $('preset-open').setAttribute('aria-expanded', 'true');
  (menu.querySelector('[aria-selected=true]') || menu.querySelector('[role=option]'))?.focus();
}

function closePresetMenu() {
  $('preset-menu').hidden = true;
  $('preset-open').setAttribute('aria-expanded', 'false');
}

function bindPresets() {
  $('preset-prev').addEventListener('click', () => stepPreset(-1));
  $('preset-next').addEventListener('click', () => stepPreset(1));
  $('preset-open').addEventListener('click', () => ($('preset-menu').hidden ? openPresetMenu() : closePresetMenu()));
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.presets')) { closePresetMenu(); $('save-form').hidden = true; }
  });

  const form = $('save-form');
  $('preset-save').addEventListener('click', () => {
    closePresetMenu();
    form.hidden = !form.hidden;
    if (!form.hidden) {
      const input = $('save-name');
      input.value = current.category === 'User' ? current.name : '';
      input.focus();
    }
  });
  $('save-cancel').addEventListener('click', () => { form.hidden = true; });
  form.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') form.hidden = true; });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('save-name').value.trim();
    if (!name) return;
    if (PRESETS.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      lcd.flash('Name taken', 'Factory presets keep their names');
      return;
    }
    const preset = engineToPreset(name, store.values);
    userPresets = userPresets.filter((p) => p.name !== name).concat(preset);
    saveUserPresets();
    current = { name, category: 'User' };
    edited = false;
    store.persistSoon({ ...current, edited });
    form.hidden = true;
    refreshPresetUi();
    lcd.flash('Saved', name);
  });

  $('preset-share').addEventListener('click', async () => {
    const preset = engineToPreset(current.name, store.values);
    const url = `${location.href.split('#')[0]}#p=${encodePatch(preset)}`;
    try { history.replaceState(null, '', url); } catch { /* sandboxed frame */ }
    try {
      await navigator.clipboard.writeText(url);
      lcd.flash('Link copied', 'Anyone with it hears this patch');
    } catch {
      lcd.flash("Couldn't copy", 'The link is in the address bar');
    }
  });
  $('panic').addEventListener('click', () => panic());
}

function encodePatch(preset) {
  const json = JSON.stringify({ n: preset.name, p: preset.params });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodePatch(s) {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    const data = JSON.parse(json);
    if (!data || typeof data.p !== 'object') return null;
    return { name: String(data.n || 'Shared patch').slice(0, 40), category: 'Shared', params: data.p };
  } catch { return null; }
}

// --- Playing -----------------------------------------------------------------------------------

let qwertyBase = 60;
let qwertyVel = 100;
const qwertyHeld = new Map(); // code -> note

const keyboard = new Keyboard($('keyboard'), {
  onNoteOn: (n, v) => noteOn(n, v),
  onNoteOff: (n) => noteOff(n),
});

const bendWheel = new Wheel('Pitch', { bipolar: true, onChange: (v) => audio.send({ t: 'bend', v }) });
const modWheel = new Wheel('Mod', { bipolar: false, onChange: (v) => audio.send({ t: 'mod', v }) });
$('wheels').append(bendWheel.node, modWheel.node);

function noteOn(n, v) {
  ensureAudio();
  audio.send({ t: 'on', n, v });
}
function noteOff(n) { audio.send({ t: 'off', n }); }

function panic() {
  audio.send({ t: 'panic' });
  for (const n of qwertyHeld.values()) keyboard.local.delete(n);
  qwertyHeld.clear();
  keyboard.paint();
  lcd.flash('All notes off', 'Panic');
}

function setOctave(base) {
  qwertyBase = Math.max(12, Math.min(96, base));
  keyboard.ensureVisible(qwertyBase);
  $('status-octave').textContent = `Computer keys ${noteName(qwertyBase)} to ${noteName(qwertyBase + 17)}`;
}
function setVelocity(v) {
  qwertyVel = Math.max(10, Math.min(127, v));
  $('status-velocity').textContent = `Velocity ${qwertyVel}`;
}

const QWERTY_INDEX = Object.fromEntries(QWERTY.map(([code], i) => [code, i]));

function bindComputerKeys() {
  const typing = (e) => e.target.closest && e.target.closest('input, textarea, select, [contenteditable]');
  window.addEventListener('keydown', (e) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const idx = QWERTY_INDEX[e.code];
    if (idx !== undefined) {
      e.preventDefault();
      if (e.repeat || qwertyHeld.has(e.code)) return;
      const n = qwertyBase + idx;
      qwertyHeld.set(e.code, n);
      keyboard.local.add(n); keyboard.paint();
      noteOn(n, qwertyVel / 127);
      return;
    }
    switch (e.code) {
      case 'KeyZ': setOctave(qwertyBase - 12); lcd.flash(noteName(qwertyBase), 'Computer keys octave'); break;
      case 'KeyX': setOctave(qwertyBase + 12); lcd.flash(noteName(qwertyBase), 'Computer keys octave'); break;
      case 'KeyC': setVelocity(qwertyVel - 15); lcd.flash(String(qwertyVel), 'Computer keys velocity'); break;
      case 'KeyV': setVelocity(qwertyVel + 15); lcd.flash(String(qwertyVel), 'Computer keys velocity'); break;
      case 'Space':
        e.preventDefault();
        if (!e.repeat) { ensureAudio(); audio.send({ t: 'sus', v: true }); }
        break;
      case 'Escape': panic(); break;
      default: return;
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') { e.preventDefault(); audio.send({ t: 'sus', v: false }); return; }
    const n = qwertyHeld.get(e.code);
    if (n === undefined) return;
    qwertyHeld.delete(e.code);
    keyboard.local.delete(n); keyboard.paint();
    noteOff(n);
  });
  window.addEventListener('blur', () => {
    for (const [code, n] of qwertyHeld) { noteOff(n); keyboard.local.delete(n); qwertyHeld.delete(code); }
    keyboard.paint();
    audio.send({ t: 'sus', v: false });
  });
}

// --- Audio start and status ---------------------------------------------------------------------

let audioStarted = false;
let lastStatus = { voices: 0 };

function ensureAudio() {
  if (audioStarted) { audio.start(); return; }
  audioStarted = true;
  audio.start(() => ({ ...store.values })).then(() => {
    lcd.attach(audio.analyser);
    const label = audio.mode === 'worklet' ? 'audio thread' : 'compatibility mode';
    $('status-audio').textContent = `Audio on, ${label}${audio.latencyMs ? `, ${audio.latencyMs} ms output latency` : ''}`;
    updateIdleLcd();
    if (!audio.running) lcd.flash('Tap again', 'to turn the sound on', 4000);
    midi.start();
  }).catch((err) => {
    audioStarted = false;
    lcd.flash("Audio couldn't start", err.message || String(err), 6000);
  });
}

audio.onState = (state) => {
  if (state === 'running') updateIdleLcd();
};

audio.onStatus = (s) => {
  keyboard.setLit(s.notes);
  lcd.meters(s.peakL, s.peakR);
  if (s.voices !== lastStatus.voices) { lastStatus = s; updateIdleLcd(); }
};

function updateIdleLcd() {
  if (!audioStarted) return;
  const v = lastStatus.voices;
  const sub = v ? `${v} ${v === 1 ? 'voice' : 'voices'} playing` : `${current.category} preset${edited ? ', edited' : ''}`;
  lcd.setIdle(current.name, sub);
}

store.onTouch((id, v) => {
  const p = PARAM_MAP[id];
  lcd.flash(formatValue(p, v), longLabel(p));
});

// --- Boot ------------------------------------------------------------------------------------------

function boot() {
  buildModules();
  bindPresets();
  bindComputerKeys();
  const statusAudio = el('span', { id: 'status-audio', text: 'Audio starts on your first key or click' });
  $('status-midi').after(statusAudio);
  // Inside an embedding frame the page URL isn't shareable, so patch links are hidden.
  if (window.top !== window) $('preset-share').hidden = true;

  const hash = location.hash.match(/^#p=([\w-]+)/);
  const shared = hash && decodePatch(hash[1]);
  const restored = Store.restore();
  if (shared) {
    loadPreset(shared);
  } else if (restored) {
    loading = true;
    store.load(restored.values);
    loading = false;
    if (restored.meta) { current = { name: restored.meta.name, category: restored.meta.category }; edited = !!restored.meta.edited; }
    refreshPresetUi();
  } else {
    loadPreset(PRESETS[0]);
  }

  const wrap = document.querySelector('.keyboard-wrap');
  const relayout = () => { keyboard.layout(wrap.clientWidth); bendWheel.render(); modWheel.render(); };
  new ResizeObserver(relayout).observe(wrap);
  relayout();
  setOctave(qwertyBase);
  setVelocity(qwertyVel);

  // On phones a touch only counts as a gesture that may start audio when the
  // finger lifts, so listen for the lift and the click as well as the press.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) {
    window.addEventListener(type, ensureAudio, { capture: true, passive: true });
  }
  // Resume after the phone locks, a call, or switching apps.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && audio.ctx && audio.ctx.state !== 'running') {
      lcd.flash('Tap a key', 'to turn the sound back on', 4000);
    }
  });
  window.addEventListener('keydown', (e) => { if (!e.metaKey && !e.ctrlKey) ensureAudio(); }, { capture: true });
}

boot();
