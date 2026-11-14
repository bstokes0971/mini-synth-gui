// On-screen keyboard: mouse, touch and pen with glissando and position-based
// velocity (press nearer the front of a key to play louder).
import { el } from './controls.js';

const IS_BLACK = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const QWERTY = [
  ['KeyA', 'A'], ['KeyW', 'W'], ['KeyS', 'S'], ['KeyE', 'E'], ['KeyD', 'D'], ['KeyF', 'F'],
  ['KeyT', 'T'], ['KeyG', 'G'], ['KeyY', 'Y'], ['KeyH', 'H'], ['KeyU', 'U'], ['KeyJ', 'J'],
  ['KeyK', 'K'], ['KeyO', 'O'], ['KeyL', 'L'], ['KeyP', 'P'], ['Semicolon', ';'], ['Quote', "'"],
];

export function noteName(n) { return `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`; }

export class Keyboard {
  constructor(root, { onNoteOn, onNoteOff }) {
    this.root = root;
    this.onNoteOn = onNoteOn;
    this.onNoteOff = onNoteOff;
    this.keys = new Map();
    this.pointers = new Map(); // pointerId -> note
    this.local = new Set();
    this.lit = new Set();
    this.low = 36; this.octaves = 4; this.qwertyBase = 60;
    this.bind();
  }

  layout(availableWidth) {
    const octaves = Math.max(2, Math.min(5, Math.floor(availableWidth / (7 * 30))));
    if (octaves !== this.octaves || !this.keys.size) {
      this.octaves = octaves;
      this.ensureVisible(this.qwertyBase, true);
    }
  }

  ensureVisible(base, force = false) {
    this.qwertyBase = base;
    const high = this.low + this.octaves * 12;
    if (!force && base >= this.low && base + 17 <= high) { this.labelQwerty(); return; }
    // Centre the computer-keyboard octaves in the visible range.
    let low = base - 12 * Math.floor((this.octaves - 1) / 2);
    low = Math.max(12, Math.min(108 - this.octaves * 12, low));
    this.low = low - (low % 12);
    this.build();
  }

  build() {
    this.root.textContent = '';
    this.keys.clear();
    const high = this.low + this.octaves * 12; // inclusive top C
    const whites = [];
    for (let n = this.low; n <= high; n++) if (!IS_BLACK[n % 12]) whites.push(n);
    const w = 100 / whites.length;
    let wi = 0;
    for (let n = this.low; n <= high; n++) {
      const black = IS_BLACK[n % 12] === 1;
      const key = el('div', { class: `key ${black ? 'black' : 'white'}`, 'data-note': String(n), 'aria-label': noteName(n) });
      if (black) {
        const bw = w * 0.6;
        key.style.left = `${wi * w - bw / 2}%`;
        key.style.width = `${bw}%`;
      } else {
        key.style.left = `${wi * w}%`;
        key.style.width = `${w}%`;
        if (n % 12 === 0) key.append(el('span', { class: 'key-label', text: noteName(n) }));
        wi++;
      }
      key.append(el('span', { class: 'qwerty' }));
      this.root.append(key);
      this.keys.set(n, key);
    }
    this.root.style.minWidth = `${whites.length * 24}px`;
    this.labelQwerty();
    this.paint();
  }

  labelQwerty() {
    for (const [n, key] of this.keys) {
      const i = n - this.qwertyBase;
      key.querySelector('.qwerty').textContent = i >= 0 && i < QWERTY.length ? QWERTY[i][1] : '';
    }
  }

  setLit(notes) {
    this.lit = new Set(notes);
    this.paint();
  }

  paint() {
    for (const [n, key] of this.keys) key.classList.toggle('down', this.local.has(n) || this.lit.has(n));
  }

  keyAt(x, y) {
    const t = document.elementFromPoint(x, y);
    const key = t && t.closest ? t.closest('.key') : null;
    return key && this.root.contains(key) ? key : null;
  }

  velocityFor(key, y) {
    const r = key.getBoundingClientRect();
    const rel = Math.min(1, Math.max(0, (y - r.top) / (r.height * 0.9)));
    return 0.3 + 0.7 * rel;
  }

  press(pointerId, key, y) {
    const n = Number(key.dataset.note);
    this.pointers.set(pointerId, n);
    this.local.add(n);
    this.onNoteOn(n, this.velocityFor(key, y));
    this.paint();
  }

  release(pointerId) {
    const n = this.pointers.get(pointerId);
    if (n === undefined) return;
    this.pointers.delete(pointerId);
    if (![...this.pointers.values()].includes(n)) {
      this.local.delete(n);
      this.onNoteOff(n);
    }
    this.paint();
  }

  bind() {
    const root = this.root;
    root.addEventListener('pointerdown', (e) => {
      const key = e.target.closest('.key');
      if (!key) return;
      e.preventDefault();
      root.setPointerCapture(e.pointerId);
      this.press(e.pointerId, key, e.clientY);
    });
    root.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const key = this.keyAt(e.clientX, e.clientY);
      const cur = this.pointers.get(e.pointerId);
      if (key && Number(key.dataset.note) !== cur) {
        this.release(e.pointerId);
        this.press(e.pointerId, key, e.clientY);
      }
    });
    const up = (e) => this.release(e.pointerId);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('lostpointercapture', up);
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
