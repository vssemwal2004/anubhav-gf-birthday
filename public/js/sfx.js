// Sound effects for the surprise.
// Each effect is synthesized with WebAudio by default, or plays a custom clip
// uploaded in the admin studio. What plays, and how loud, comes from
// settings.sounds (configure()).

export const EFFECTS = {
  boom: { label: 'Firework booms', hint: 'Every firework bursting in the sky' },
  whistle: { label: 'Rocket whistle', hint: 'Fireworks shooting up before they burst' },
  cannon: { label: 'Confetti cannon', hint: 'Confetti blasts at the reveal and the finale' },
  pop: { label: 'Balloon pops', hint: 'When she pops a birthday-buddy balloon' },
  chime: { label: 'Magic chime', hint: 'The gift opening and the wish coming true' },
  whoosh: { label: 'Whoosh', hint: 'The lid flying off and the candles being blown out' },
};

// Minimum gap between two plays of the same effect, so a big fireworks show
// does not stack dozens of identical sounds on top of each other.
const MIN_GAP_MS = { boom: 70, whistle: 120, cannon: 150, pop: 40, chime: 300, whoosh: 200 };

let ctx = null;
let bus = null;
let config = null;
let muted = false;
const clips = new Map();
const lastPlayed = {};

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    // A compressor on the bus keeps stacked booms from clipping.
    bus = ctx.createDynamicsCompressor();
    bus.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function levelFor(name, force) {
  const c = config || {};
  const e = c.effects?.[name] || {};
  if (!force && (muted || c.enabled === false || e.on === false)) return 0;
  return ((c.volume ?? 80) / 100) * ((e.volume ?? 100) / 100);
}

function output(level) {
  const g = ctx.createGain();
  g.gain.value = level;
  g.connect(bus);
  return g;
}

function loadClip(url) {
  if (!clips.has(url)) {
    clips.set(url, fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => audio().decodeAudioData(data))
      .catch((err) => {
        console.warn(`Custom sound ${url} could not be played, using the built-in one.`, err);
        return null;
      }));
  }
  return clips.get(url);
}

/* ---------- synth building blocks ---------- */

function noise(seconds) {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  return src;
}

function envelope(node, dest, peak, attack, release, t0 = ctx.currentTime) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + release);
  node.connect(g);
  g.connect(dest);
}

function filter(type, freq, q) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  if (q) f.Q.value = q;
  return f;
}

// A sine "kick" sweeping down in pitch: the body of every bang.
function thump(dest, from, to, dur, peak, t0 = ctx.currentTime) {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(from, t0);
  o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  envelope(o, dest, peak, 0.004, dur, t0);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

const SYNTH = {
  boom(dest) {
    const t = ctx.currentTime;
    thump(dest, 110, 32, 0.7, 0.9, t);
    const body = noise(1.5);
    const lp = filter('lowpass', 1400);
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(80, t + 1.3);
    body.connect(lp);
    envelope(lp, dest, 0.55, 0.004, 1.3, t);
    body.start(t);
    // Crackling sparkle tail.
    const crackle = noise(1);
    const hp = filter('highpass', 3200);
    crackle.connect(hp);
    envelope(hp, dest, 0.07, 0.2, 0.75, t + 0.1);
    crackle.start(t + 0.1);
  },

  whistle(dest) {
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(650, t);
    o.frequency.exponentialRampToValueAtTime(2300, t + 1);
    const wobble = ctx.createOscillator();
    const depth = ctx.createGain();
    wobble.frequency.value = 26;
    depth.gain.value = 35;
    wobble.connect(depth);
    depth.connect(o.frequency);
    envelope(o, dest, 0.08, 0.08, 0.95, t);
    o.start(t);
    wobble.start(t);
    o.stop(t + 1.1);
    wobble.stop(t + 1.1);
    const hiss = noise(1.05);
    const bp = filter('bandpass', 1500, 4);
    bp.frequency.setValueAtTime(1500, t);
    bp.frequency.exponentialRampToValueAtTime(5200, t + 1);
    hiss.connect(bp);
    envelope(bp, dest, 0.05, 0.1, 0.9, t);
    hiss.start(t);
  },

  cannon(dest) {
    const t = ctx.currentTime;
    thump(dest, 170, 45, 0.32, 1, t);
    const blast = noise(0.5);
    const lp = filter('lowpass', 2600);
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(260, t + 0.35);
    blast.connect(lp);
    envelope(lp, dest, 0.6, 0.002, 0.35, t);
    blast.start(t);
    // Paper confetti fluttering down.
    const rustle = noise(1.3);
    const hp = filter('highpass', 4200);
    rustle.connect(hp);
    envelope(hp, dest, 0.05, 0.08, 1.1, t + 0.05);
    rustle.start(t + 0.05);
  },

  pop(dest) {
    const t = ctx.currentTime;
    const snap = noise(0.15);
    const bp = filter('bandpass', 1800, 0.8);
    snap.connect(bp);
    envelope(bp, dest, 0.65, 0.002, 0.12, t);
    snap.start(t);
    thump(dest, 420, 110, 0.07, 0.35, t);
  },

  chime(dest) {
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const t0 = t + i * 0.09;
      envelope(o, dest, 0.18, 0.02, 1.4, t0);
      o.start(t0);
      o.stop(t0 + 1.5);
    });
  },

  whoosh(dest) {
    const t = ctx.currentTime;
    const air = noise(0.65);
    const bp = filter('bandpass', 300, 2);
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(3000, t + 0.5);
    air.connect(bp);
    envelope(bp, dest, 0.28, 0.1, 0.45, t);
    air.start(t);
  },
};

export const sfx = {
  /** Apply settings.sounds from the server (or the admin form while testing). */
  configure(sounds) {
    config = sounds || null;
  },

  /** The visitor's own on/off button. */
  setMuted(value) {
    muted = value;
  },
  get muted() {
    return muted;
  },

  /** Call inside a user gesture: creates the audio context and preloads custom clips. */
  unlock() {
    if (!audio()) return;
    for (const e of Object.values(config?.effects || {})) {
      if (e?.file) loadClip(e.file);
    }
  },

  /**
   * Play one effect. `force` ignores the on/off switches (used by the admin
   * "Test" button) but still respects the volume sliders.
   */
  play(name, { force = false } = {}) {
    if (!SYNTH[name]) return;
    const level = levelFor(name, force);
    if (level <= 0) return;
    const now = performance.now();
    if (now - (lastPlayed[name] || 0) < MIN_GAP_MS[name]) return;
    lastPlayed[name] = now;
    if (!audio()) return;

    const file = config?.effects?.[name]?.file;
    if (!file) {
      SYNTH[name](output(level));
      return;
    }
    loadClip(file).then((buffer) => {
      if (!buffer) {
        SYNTH[name](output(level));
        return;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(output(level));
      src.start();
    });
  },
};
