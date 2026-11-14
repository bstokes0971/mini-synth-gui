// Panel controls: knobs, segmented switches, toggles. Each control reads and
// writes engine values through the store and reports touches for the display.
import { toNorm, fromNorm, formatValue } from '../params.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const START = -135, SWEEP = 270;

const WAVE_ICONS = {
  saw: 'M1 12 L11 2 L11 12 L21 2',
  pulse: 'M1 12 V3 H7 V12 H15 V3 H21',
  tri: 'M1 12 L6 2 L11 12 L16 2 L21 12',
  sine: 'M1 7 C4 -1 8 -1 11 7 S18 15 21 7',
  square: 'M1 12 V2 H11 V12 H21 V2',
  's&h': 'M1 10 H5 V4 H9 V12 H13 V6 H17 V9 H21',
};
const LFO_SAW = 'M1 2 L11 12 L11 2 L21 12';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function polar(cx, cy, r, deg) {
  const a = (deg - 90) * Math.PI / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function arcPath(cx, cy, r, a0, a1) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function longLabel(p) {
  const adsr = { A: 'attack', D: 'decay', S: 'sustain', R: 'release' };
  const section = {
    osc1: 'Osc 1', osc2: 'Osc 2', mixer: '', voice: '', filter: 'Filter', fenv: 'Filter env',
    aenv: 'Amp env', lfo: 'LFO', fx: '', arp: 'Arp', master: '',
  }[p.section] ?? '';
  const label = adsr[p.label] || p.label.toLowerCase();
  const text = section ? `${section} ${label}` : label;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// --- Knob ---------------------------------------------------------------------

export function knob(p, store, opts = {}) {
  const size = opts.big ? 64 : 44;
  const c = size / 2, rTrack = size / 2 - 3, rCap = size * 0.31;
  const wrap = el('div', { class: `ctl${opts.big ? ' big' : ''}` });
  const box = svg('svg', { viewBox: `0 0 ${size} ${size}`, class: 'knob', role: 'slider', tabindex: '0', 'aria-label': longLabel(p) });
  box.append(svg('path', { class: 'track', d: arcPath(c, c, rTrack, START, START + SWEEP) }));
  const arc = svg('path', { class: 'arc' });
  box.append(arc);
  box.append(svg('circle', { class: 'cap-rim', cx: c, cy: c + 1, r: rCap + 1 }));
  box.append(svg('circle', { class: 'cap', cx: c, cy: c, r: rCap }));
  const index = svg('line', { class: 'index' });
  box.append(index);
  if (opts.cap) box.style.setProperty('--cap', opts.cap);
  wrap.append(box, el('span', { class: 'ctl-label', text: p.label }));

  const bipolar = p.min < 0 && p.max > 0;
  const stepped = p.curve === 'int' || p.curve === 'enum';
  const steps = p.max - p.min;

  function render(v) {
    const n = toNorm(p, v);
    const ang = START + SWEEP * n;
    const from = bipolar ? START + SWEEP * toNorm(p, 0) : START;
    const a0 = Math.min(from, ang), a1 = Math.max(from, ang);
    arc.setAttribute('d', a1 - a0 < 0.5 ? '' : arcPath(c, c, rTrack, a0, a1));
    const [x0, y0] = polar(c, c, rCap * 0.25, ang);
    const [x1, y1] = polar(c, c, rCap * 0.9, ang);
    index.setAttribute('x1', x0); index.setAttribute('y1', y0);
    index.setAttribute('x2', x1); index.setAttribute('y2', y1);
    box.setAttribute('aria-valuenow', String(v));
    box.setAttribute('aria-valuetext', formatValue(p, v));
    box.setAttribute('aria-valuemin', String(p.min));
    box.setAttribute('aria-valuemax', String(p.max));
    wrap.title = `${longLabel(p)}: ${formatValue(p, v)}`;
  }

  // Dragging keeps a private continuous position so stepped knobs move smoothly.
  let dragNorm = 0, startY = 0, startX = 0, dragging = false;
  const setNorm = (n) => {
    n = Math.min(1, Math.max(0, n));
    store.set(p.id, fromNorm(p, n), { touch: true });
  };

  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    box.focus();
    box.setPointerCapture(e.pointerId);
    dragging = true;
    startY = e.clientY; startX = e.clientX;
    dragNorm = toNorm(p, store.get(p.id));
    store.touch(p.id);
  });
  box.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const range = e.shiftKey ? 900 : (stepped && steps < 12 ? 120 : 220);
    const d = ((startY - e.clientY) + (e.clientX - startX) * 0.5) / range;
    startY = e.clientY; startX = e.clientX;
    dragNorm = Math.min(1, Math.max(0, dragNorm + d));
    setNorm(dragNorm);
  });
  const end = () => { dragging = false; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('dblclick', () => store.set(p.id, store.defaultOf(p.id), { touch: true }));
  box.addEventListener('wheel', (e) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    nudge(dir, e.shiftKey);
  }, { passive: false });
  box.addEventListener('keydown', (e) => {
    const map = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
    if (e.key in map) { e.preventDefault(); e.stopPropagation(); nudge(map[e.key], e.shiftKey); }
    else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); e.stopPropagation(); nudge(e.key === 'PageUp' ? 5 : -5); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); e.stopPropagation(); setNorm(e.key === 'End' ? 1 : 0); }
  });
  box.addEventListener('focus', () => store.touch(p.id));
  box.addEventListener('contextmenu', (e) => { e.preventDefault(); opts.onLearn?.(p.id, wrap); });

  function nudge(dir, fine) {
    if (stepped) {
      store.set(p.id, Math.min(p.max, Math.max(p.min, store.get(p.id) + dir)), { touch: true });
    } else {
      setNorm(toNorm(p, store.get(p.id)) + dir * (fine ? 0.002 : 0.02));
    }
  }

  store.on(p.id, render);
  render(store.get(p.id));
  return wrap;
}

// --- Segmented switch -------------------------------------------------------------

export function segmented(p, store, { icons = false } = {}) {
  const wrap = el('div', { class: 'seg-wrap' });
  const group = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': longLabel(p) });
  const buttons = p.options.map((opt, i) => {
    const b = el('button', { type: 'button', role: 'radio', 'aria-label': opt, title: opt });
    const iconPath = icons && (p.id === 'lfoWave' && opt === 'saw' ? LFO_SAW : WAVE_ICONS[opt]);
    if (iconPath) {
      const s = svg('svg', { viewBox: '0 0 22 14', 'aria-hidden': 'true' });
      s.append(svg('path', { d: iconPath }));
      b.append(s);
    } else {
      b.textContent = opt;
    }
    b.addEventListener('click', () => store.set(p.id, i, { touch: true }));
    b.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (d) {
        e.preventDefault(); e.stopPropagation();
        const next = (store.get(p.id) + d + p.options.length) % p.options.length;
        store.set(p.id, next, { touch: true });
        buttons[next].focus();
      }
    });
    group.append(b);
    return b;
  });
  wrap.append(group, el('span', { class: 'ctl-label', text: p.label }));
  store.on(p.id, (v) => buttons.forEach((b, i) => {
    b.setAttribute('aria-checked', String(i === v));
    b.tabIndex = i === v ? 0 : -1;
  }));
  return wrap;
}

// --- Toggle --------------------------------------------------------------------------

export function toggle(p, store) {
  const b = el('button', { type: 'button', class: 'toggle', 'aria-pressed': 'false' }, el('span', { class: 'led', 'aria-hidden': 'true' }), document.createTextNode(p.label));
  b.addEventListener('click', () => store.set(p.id, store.get(p.id) ? 0 : 1, { touch: true }));
  store.on(p.id, (v) => b.setAttribute('aria-pressed', String(!!v)));
  return b;
}

export { el, svg };
