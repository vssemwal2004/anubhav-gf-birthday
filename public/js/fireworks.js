// 2D fireworks overlay: rockets with trails that burst into peony, ring,
// willow and heart patterns. Frame-rate independent, idles when empty.

const rand = (a, b) => a + Math.random() * (b - a);
const PATTERNS = ['peony', 'ring', 'willow', 'heart', 'peony', 'crackle'];

export function createFireworks(canvas, { getColors, onBoom, onLaunch } = {}) {
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0, dpr = 1;
  const rockets = [];
  const sparks = [];
  let running = false;
  let last = 0;
  const timers = new Set();

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function palette() {
    const c = getColors?.() || ['#ff5c8a', '#ffd36e', '#ffb38a'];
    return [...c, '#ffffff'];
  }

  function launch(x = rand(w * 0.15, w * 0.85), pattern) {
    const targetY = rand(h * 0.12, h * 0.42);
    rockets.push({
      x, y: h + 10, vx: rand(-0.6, 0.6), vy: -Math.sqrt(2 * 0.12 * (h - targetY)) * rand(0.95, 1.05),
      targetY, color: palette()[Math.floor(rand(0, 4))], pattern: pattern || PATTERNS[Math.floor(rand(0, PATTERNS.length))], trail: [],
    });
    onLaunch?.();
    start();
  }

  function explode(r) {
    const pal = palette();
    const main = r.color;
    const alt = pal[Math.floor(rand(0, pal.length))];
    const n = r.pattern === 'ring' ? 70 : r.pattern === 'heart' ? 90 : 120;
    for (let i = 0; i < n; i++) {
      let vx, vy;
      const a = (i / n) * Math.PI * 2;
      if (r.pattern === 'ring') {
        vx = Math.cos(a) * 5; vy = Math.sin(a) * 5;
      } else if (r.pattern === 'heart') {
        // Parametric heart curve.
        const hx = 16 * Math.sin(a) ** 3;
        const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
        vx = hx * 0.32; vy = hy * 0.32;
      } else {
        const s = rand(1, r.pattern === 'willow' ? 4 : 6.5);
        vx = Math.cos(a + rand(-0.1, 0.1)) * s; vy = Math.sin(a + rand(-0.1, 0.1)) * s;
      }
      sparks.push({
        x: r.x, y: r.y, vx, vy,
        life: 1, decay: r.pattern === 'willow' ? rand(0.006, 0.01) : rand(0.012, 0.022),
        color: i % 3 === 0 ? alt : main,
        gravity: r.pattern === 'willow' ? 0.035 : 0.06,
        drag: r.pattern === 'willow' ? 0.975 : 0.955,
        size: rand(1.4, 2.6),
        crackle: r.pattern === 'crackle',
      });
    }
    onBoom?.();
  }

  function frame(t) {
    const dt = Math.min((t - last) / 16.67, 3) || 1;
    last = t;

    // Fade the previous frame for trails.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.vy += 0.12 * dt;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,220,180,0.5)';
      ctx.fillRect(r.x - 0.75 + rand(-1, 1), r.y + rand(4, 12), 1.5, 2);
      if (r.vy >= -0.5 || r.y <= r.targetY) {
        explode(r);
        rockets.splice(i, 1);
      }
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.vx *= s.drag ** dt;
      s.vy = s.vy * s.drag ** dt + s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= s.decay * dt;
      if (s.life <= 0) { sparks.splice(i, 1); continue; }
      const alpha = s.crackle ? (Math.random() > 0.5 ? s.life : 0.1) : s.life;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * (0.6 + s.life * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (rockets.length || sparks.length) {
      requestAnimationFrame(frame);
    } else {
      running = false;
      ctx.clearRect(0, 0, w, h);
    }
  }

  function start() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  // Launch a show for `duration` ms at roughly `perSecond` rockets.
  function show(duration = 4000, perSecond = 3) {
    const end = performance.now() + duration;
    const tick = () => {
      if (performance.now() > end) return;
      const burst = Math.random() > 0.7 ? 3 : 1;
      for (let i = 0; i < burst; i++) launch();
      const id = setTimeout(() => { timers.delete(id); tick(); }, rand(0.5, 1.5) * (1000 / perSecond));
      timers.add(id);
    };
    tick();
  }

  function stop() {
    timers.forEach(clearTimeout);
    timers.clear();
  }

  return { launch, show, stop };
}
