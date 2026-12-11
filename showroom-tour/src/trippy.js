// "Trip" mode: a psychedelic overlay that stays interactive during the tour.
// Enabled by "fx": {"trippy": true} in tour.json.
//  - Ambient: hue-cycling colour wash, drifting light orbs, breathing kaleidoscope.
//  - Touch / mouse: a glowing light trail follows the finger; a tap fires a
//    ripple burst. The canvas never takes pointer events, so dragging the
//    panorama and tapping arrows keep working.
//  - Walking: a tunnel warp burst whenever the body gets the "glitching" class.
//  - A Trip button cycles off / on / max; respects prefers-reduced-motion.
const LEVELS = ['off', 'on', 'max'];
// Euphoria palette hues: violet (265) through purple to neon magenta (320).
const BRAND = [262, 275, 288, 300, 312, 322];
const brandHue = (t) => 290 + 30 * Math.sin(t);
const pick = () => BRAND[(Math.random() * BRAND.length) | 0];

export function initTrippy(app) {
  if (!app.tour.fx?.trippy) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;
  let level = 'on';
  try {
    level = localStorage.getItem('trip-level') || (reduced ? 'off' : 'on');
  } catch {}
  if (!LEVELS.includes(level)) level = 'on';

  const wash = document.createElement('div');
  wash.className = 'trip-wash';
  wash.setAttribute('aria-hidden', 'true');
  const kaleido = document.createElement('div');
  kaleido.className = 'trip-kaleido';
  kaleido.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  canvas.className = 'trip-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const viewer = document.getElementById('viewer');
  viewer.after(wash, kaleido, canvas);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'trip-btn';
  const actions = document.querySelector('.brand-actions');
  (actions ?? document.body).append(btn);

  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth;
    h = innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  addEventListener('resize', resize);

  const parts = [];
  const rings = [];
  const orbs = Array.from({ length: 14 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    r: 40 + Math.random() * 120,
    vx: (Math.random() - 0.5) * 0.00012,
    vy: (Math.random() - 0.5) * 0.00012,
    hue: BRAND[i % BRAND.length],
  }));
  let hue = 290;
  let clock = 0;
  // The emblem itself flies through the warp.
  const emblem = new Image();
  const logo = document.querySelector('.brand-emblem');
  if (logo?.src) emblem.src = logo.src;
  let warp = 0;

  const spawn = (x, y, n, speed) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * speed;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, size: 2 + Math.random() * 5, hue: pick(), white: Math.random() < 0.18 });
    }
    if (parts.length > 600) parts.splice(0, parts.length - 600);
  };

  let last = null;
  addEventListener(
    'pointermove',
    (e) => {
      if (level === 'off') return;
      const n = level === 'max' ? 5 : 2;
      spawn(e.clientX, e.clientY, n, 1.4);
      if (last) root.style.setProperty('--trip-tilt', `${Math.max(-8, Math.min(8, (e.clientX - last) * 0.15))}deg`);
      last = e.clientX;
    },
    { passive: true },
  );
  addEventListener(
    'pointerdown',
    (e) => {
      if (level === 'off') return;
      rings.push({ x: e.clientX, y: e.clientY, r: 4, life: 1, hue: pick() });
      spawn(e.clientX, e.clientY, level === 'max' ? 70 : 35, 6);
    },
    { passive: true },
  );

  // Fire once per walk: only on the change into "glitching" (our own class
  // changes on <body> also reach this observer).
  let walking = false;
  new MutationObserver(() => {
    const now = document.body.classList.contains('glitching');
    const start = now && !walking;
    walking = now;
    if (level !== 'off' && start) {
      warp = 1;
      document.body.classList.add('trip-warping');
      setTimeout(() => document.body.classList.remove('trip-warping'), 1100);
      for (let i = 0; i < 4; i++) rings.push({ x: w / 2, y: h / 2, r: 10 + i * 40, life: 1, hue: BRAND[i * 2 % BRAND.length] });
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  let raf = 0;
  const frame = (t) => {
    raf = requestAnimationFrame(frame);
    clock += 0.012;
    hue = brandHue(clock);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const max = level === 'max';
    for (const o of orbs) {
      o.x = (o.x + o.vx * 16 + 1) % 1;
      o.y = (o.y + o.vy * 16 + 1) % 1;
      const r = o.r * (1 + 0.25 * Math.sin(t / 900 + o.hue));
      const g = ctx.createRadialGradient(o.x * w, o.y * h, 0, o.x * w, o.y * h, r);
      g.addColorStop(0, `hsla(${o.hue + 12 * Math.sin(clock + o.hue)},100%,62%,${max ? 0.3 : 0.16})`);
      g.addColorStop(1, 'hsla(0,0%,0%,0)');
      ctx.fillStyle = g;
      ctx.fillRect(o.x * w - r, o.y * h - r, r * 2, r * 2);
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.96;
      p.vy = p.vy * 0.96 - 0.02;
      p.life -= 0.018;
      if (p.life <= 0) {
        parts.splice(i, 1);
        continue;
      }
      ctx.fillStyle = p.white ? `rgba(255,240,255,${p.life})` : `hsla(${p.hue},100%,68%,${p.life})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life + 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.r += 6 + (1 - r.life) * 14;
      r.life -= 0.025;
      if (r.life <= 0) {
        rings.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `hsla(${r.hue},100%,66%,${r.life})`;
      ctx.shadowColor = `hsla(${r.hue},100%,60%,${r.life})`;
      ctx.shadowBlur = 18;
      ctx.lineWidth = 3 + 6 * r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    if (warp > 0) {
      // Tunnel streaks rushing out from the centre while walking.
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2 + t / 300;
        const r0 = (1 - warp) * Math.max(w, h) * 0.6;
        const r1 = r0 + 80 * warp;
        ctx.strokeStyle = i % 5 === 0 ? `rgba(255,235,255,${warp})` : `hsla(${BRAND[i % BRAND.length]},100%,66%,${warp * 0.85})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(w / 2 + Math.cos(a) * r0, h / 2 + Math.sin(a) * r0);
        ctx.lineTo(w / 2 + Math.cos(a) * r1, h / 2 + Math.sin(a) * r1);
        ctx.stroke();
      }
      // Emblem echoes: the logo bursts out of the tunnel, trailing violet ghosts.
      if (emblem.complete && emblem.naturalWidth) {
        const k = 1 - warp;
        for (let j = 3; j >= 0; j--) {
          const s = Math.min(w, h) * (0.35 + (k + j * 0.15) * 1.4);
          ctx.globalCompositeOperation = j === 0 ? 'source-over' : 'lighter';
          ctx.globalAlpha = Math.max(0, Math.min(1, warp * 1.6) * (j === 0 ? 1 : 0.4 / j));
          ctx.save();
          ctx.translate(w / 2, h / 2);
          ctx.rotate((k + j * 0.1) * 0.6);
          ctx.drawImage(emblem, -s / 2, -s / 2, s, s);
          ctx.restore();
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'lighter';
      }
      warp = Math.max(0, warp - 0.03);
    }
    root.style.setProperty('--trip-hue', `${Math.round(hue)}deg`);
  };

  const apply = () => {
    root.dataset.trip = level;
    btn.textContent = level === 'off' ? 'Trip: off' : level === 'max' ? 'Trip: MAX' : 'Trip: on';
    btn.setAttribute('aria-pressed', String(level !== 'off'));
    cancelAnimationFrame(raf);
    ctx.clearRect(0, 0, w, h);
    if (level !== 'off') raf = requestAnimationFrame(frame);
    try {
      localStorage.setItem('trip-level', level);
    } catch {}
  };
  btn.addEventListener('click', () => {
    level = LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length];
    apply();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAnimationFrame(raf);
    else if (level !== 'off') raf = requestAnimationFrame(frame);
  });
  apply();
}
