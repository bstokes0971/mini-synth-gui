// The display: a triggered oscilloscope, level meters, and two text lines that
// show the preset normally and the value of whatever control you just touched.

export class Lcd {
  constructor({ canvas, main, sub, meterL, meterR }) {
    this.canvas = canvas;
    this.ctx2d = canvas.getContext('2d');
    this.main = main; this.sub = sub;
    this.meterL = meterL; this.meterR = meterR;
    this.analyser = null;
    this.buf = null;
    this.flashUntil = 0;
    this.idle = { main: main.textContent, sub: sub.textContent };
    this.ink = getComputedStyle(document.documentElement).getPropertyValue('--lcd-ink').trim() || '#1d2a16';
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
  }

  attach(analyser) {
    this.analyser = analyser;
    this.buf = new Float32Array(analyser.fftSize);
  }

  setIdle(main, sub) {
    this.idle = { main, sub };
    if (performance.now() > this.flashUntil) this.write(main, sub);
  }

  flash(main, sub, ms = 1600) {
    this.flashUntil = performance.now() + ms;
    this.write(main, sub);
  }

  write(main, sub) {
    if (this.main.textContent !== main) this.main.textContent = main;
    if (this.sub.textContent !== sub) this.sub.textContent = sub;
  }

  meters(l, r) {
    const pct = (x) => `${Math.max(0, Math.min(100, (20 * Math.log10(Math.max(x, 1e-5)) + 48) / 48 * 100))}%`;
    this.meterL.style.height = pct(l);
    this.meterR.style.height = pct(r);
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    if (this.flashUntil && now > this.flashUntil) {
      this.flashUntil = 0;
      this.write(this.idle.main, this.idle.sub);
    }
    const g = this.ctx2d, w = this.canvas.width, h = this.canvas.height;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = this.ink;
    g.globalAlpha = 0.18;
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    g.globalAlpha = 1;
    if (!this.analyser) return;
    const buf = this.buf;
    this.analyser.getFloatTimeDomainData(buf);
    // Trigger on a rising zero crossing so periodic sounds stand still.
    const span = Math.min(600, buf.length / 2);
    let start = 0;
    for (let i = 1; i < buf.length - span; i++) {
      if (buf[i - 1] < 0 && buf[i] >= 0) { start = i; break; }
    }
    let peak = 0.05;
    for (let i = start; i < start + span; i++) peak = Math.max(peak, Math.abs(buf[i]));
    const scale = (h * 0.45) / Math.max(0.25, peak);
    g.lineWidth = Math.max(1.5, w / 200);
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i < span; i++) {
      const x = (i / (span - 1)) * w;
      const y = h / 2 - buf[start + i] * scale;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
}
