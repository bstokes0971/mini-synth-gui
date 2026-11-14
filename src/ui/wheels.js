// Pitch bend (springs back to centre) and mod wheel (stays where you leave it).
import { el } from './controls.js';

export class Wheel {
  constructor(label, { bipolar, onChange }) {
    this.bipolar = bipolar;
    this.onChange = onChange;
    this.value = 0;
    this.node = el('div', { class: 'wheel-ctl' });
    this.slot = el('div', {
      class: 'wheel', role: 'slider', tabindex: '0', 'aria-label': label,
      'aria-valuemin': bipolar ? '-1' : '0', 'aria-valuemax': '1',
    });
    this.thumb = el('div', { class: 'thumb' });
    this.slot.append(this.thumb);
    this.node.append(this.slot, el('span', { class: 'ctl-label', text: label }));
    this.bind();
    this.render();
  }

  set(v, emit = true) {
    v = Math.max(this.bipolar ? -1 : 0, Math.min(1, v));
    if (v === this.value) return;
    this.value = v;
    this.render();
    if (emit) this.onChange(v);
  }

  render() {
    const h = this.slot.clientHeight || 150, th = 30;
    const n = this.bipolar ? (this.value + 1) / 2 : this.value;
    this.thumb.style.top = `${(1 - n) * (h - th - 6) + 3}px`;
    this.slot.setAttribute('aria-valuenow', this.value.toFixed(2));
  }

  bind() {
    let dragging = false;
    const fromY = (y) => {
      const r = this.slot.getBoundingClientRect();
      const n = 1 - (y - r.top - 18) / (r.height - 36);
      return this.bipolar ? n * 2 - 1 : n;
    };
    this.slot.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = true;
      this.slot.setPointerCapture(e.pointerId);
      this.set(fromY(e.clientY));
    });
    this.slot.addEventListener('pointermove', (e) => { if (dragging) this.set(fromY(e.clientY)); });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      if (this.bipolar) this.springBack();
    };
    this.slot.addEventListener('pointerup', end);
    this.slot.addEventListener('pointercancel', end);
    this.slot.addEventListener('keydown', (e) => {
      const d = { ArrowUp: 0.1, ArrowDown: -0.1 }[e.key];
      if (d) { e.preventDefault(); e.stopPropagation(); this.set(this.value + d); }
    });
    this.slot.addEventListener('keyup', (e) => {
      if (this.bipolar && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) this.springBack();
    });
  }

  springBack() {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { this.set(0); return; }
    const step = () => {
      const v = Math.abs(this.value) < 0.02 ? 0 : this.value * 0.6;
      this.set(v);
      if (v !== 0) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
