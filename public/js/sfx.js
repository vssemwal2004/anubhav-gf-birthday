// Tiny synthesized sound effects (no audio files needed).

let ctx = null;
let muted = false;

function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function noise(duration) {
  const a = ac();
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * duration), a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buf;
  return src;
}

function envelope(node, peak, attack, release) {
  const a = ac();
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, a.currentTime);
  g.gain.exponentialRampToValueAtTime(peak, a.currentTime + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + attack + release);
  node.connect(g);
  g.connect(a.destination);
  return g;
}

export const sfx = {
  setMuted(v) { muted = v; },
  get muted() { return muted; },

  pop() {
    if (muted) return;
    const a = ac();
    const src = noise(0.15);
    const bp = a.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.8;
    src.connect(bp);
    envelope(bp, 0.6, 0.002, 0.12);
    src.start();
  },

  boom() {
    if (muted) return;
    const a = ac();
    const src = noise(0.9);
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, a.currentTime);
    lp.frequency.exponentialRampToValueAtTime(80, a.currentTime + 0.8);
    src.connect(lp);
    envelope(lp, 0.35, 0.005, 0.8);
    src.start();
  },

  chime() {
    if (muted) return;
    const a = ac();
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      const o = a.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = a.createGain();
      const t0 = a.currentTime + i * 0.09;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.4);
      o.connect(g);
      g.connect(a.destination);
      o.start(t0);
      o.stop(t0 + 1.5);
    });
  },

  whoosh() {
    if (muted) return;
    const a = ac();
    const src = noise(0.6);
    const bp = a.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2;
    bp.frequency.setValueAtTime(300, a.currentTime);
    bp.frequency.exponentialRampToValueAtTime(3000, a.currentTime + 0.5);
    src.connect(bp);
    envelope(bp, 0.25, 0.1, 0.45);
    src.start();
  },
};
