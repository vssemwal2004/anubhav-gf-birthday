import { applyTheme } from './themes.js';
import { createFireworks } from './fireworks.js';
import { sfx } from './sfx.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let data = null;
let scene = null;
let fireworks = null;
const confetti = (opts) => {
  const t = data?.settings.theme;
  const colors = t ? [t.primary, t.secondary, t.accent, '#ffffff'] : undefined;
  return window.confetti?.({ disableForReducedMotion: true, zIndex: 65, colors, ...opts });
};

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  const params = new URLSearchParams(location.search);
  const headers = {};
  const token = params.has('preview') ? safeStorage('bday_admin_token') : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const res = await fetch('/api/site', { headers });
    data = await res.json();
  } catch {
    $('#loader p').textContent = 'Could not reach the server. Please refresh.';
    return;
  }

  const s = data.settings;
  applyTheme(s.theme);
  document.documentElement.style.setProperty('--script', `'${s.scriptFont || 'Great Vibes'}', cursive`);
  $('meta[name="theme-color"]').content = s.theme.background;
  document.title = s.herName ? `A surprise for ${s.herName}` : 'A Surprise For You';
  $$('[data-bind="herName"]').forEach((n) => { n.textContent = s.herName; });
  $('#introLine').textContent = s.introLine;

  sfx.configure(s.sounds);
  fireworks = createFireworks($('#fx'), {
    getColors: () => [s.theme.primary, s.theme.accent, s.theme.secondary],
    onBoom: () => sfx.play('boom'),
    onLaunch: () => sfx.play('whistle'),
  });

  await initScene(s.theme);

  if (data.locked) setupCountdown();
  else setupGift();

  if (data.preview) note('Preview mode — the lock is bypassed because you are logged in as admin.', 6000);

  await wait(300);
  $('#loader').classList.add('done');
}

function safeStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

async function initScene(theme) {
  try {
    const { createScene } = await import('./scene3d.js');
    scene = createScene($('#scene'), theme, { reducedMotion });
  } catch (err) {
    // WebGL unavailable: the page still works, just without the 3D layer.
    console.warn('3D scene unavailable:', err);
    $('#introHint').hidden = true;
  }
}

function note(text, ms = 3500) {
  const n = el('div', 'float-note', text);
  document.body.append(n);
  setTimeout(() => n.remove(), ms);
}

/* ------------------------------------------------------------------ */
/* Locked: countdown                                                   */
/* ------------------------------------------------------------------ */

function setupCountdown() {
  $('#countdown').hidden = false;
  $('#openGift .cta-label').textContent = 'Not yet…';
  $('#introHint').textContent = 'The gift is still being wrapped. Come back when the timer hits zero.';
  const shake = () => { scene?.shakeGift(); note('Patience, love — it is not time yet.'); };
  $('#openGift').addEventListener('click', shake);
  scene?.onGiftClick(shake);

  const pad = (n) => String(n).padStart(2, '0');
  const tick = () => {
    const left = data.unlockAt - Date.now();
    if (left <= 0) { location.reload(); return; }
    const sec = Math.floor(left / 1000);
    $('[data-cd="d"]').textContent = pad(Math.floor(sec / 86400));
    $('[data-cd="h"]').textContent = pad(Math.floor((sec % 86400) / 3600));
    $('[data-cd="m"]').textContent = pad(Math.floor((sec % 3600) / 60));
    $('[data-cd="s"]').textContent = pad(sec % 60);
  };
  tick();
  setInterval(tick, 1000);
}

/* ------------------------------------------------------------------ */
/* Unlocked: gift → reveal                                             */
/* ------------------------------------------------------------------ */

function setupGift() {
  renderExperience();
  let opened = false;
  const open = async () => {
    if (opened) return;
    opened = true;
    $('#openGift').disabled = true;
    await reveal();
  };
  $('#openGift').addEventListener('click', open);
  scene?.onGiftClick(open);

  $('#replayBtn').addEventListener('click', async () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.body.classList.add('is-intro');
    $('#experience').hidden = true;
    $('#experience').classList.remove('revealed');
    $('#intro').hidden = false;
    $('#intro').classList.remove('leaving');
    $('#openGift').disabled = false;
    resetCake();
    scene?.resetGift();
    opened = false;
  });
}

async function reveal() {
  const s = data.settings;
  sfx.unlock(); // inside the click, so browsers allow audio
  sfx.play('whoosh');
  startMusic();
  if (scene) await scene.openGift();
  sfx.play('chime');

  // The big moment.
  sfx.play('cannon');
  confetti({ particleCount: 160, spread: 100, startVelocity: 55, origin: { y: 0.6 } });
  setTimeout(() => {
    sfx.play('cannon');
    confetti({ particleCount: 90, angle: 60, spread: 70, origin: { x: 0, y: 0.75 } });
    confetti({ particleCount: 90, angle: 120, spread: 70, origin: { x: 1, y: 0.75 } });
  }, 350);
  fireworks.show(reducedMotion ? 1500 : 5500, 2.6);
  scene?.releaseBalloons(reducedMotion ? 8 : 28);

  $('#intro').classList.add('leaving');
  await wait(700);
  $('#intro').hidden = true;
  document.body.classList.remove('is-intro');
  $('#experience').hidden = false;
  // Next frame so CSS transitions run from the hidden state.
  requestAnimationFrame(() => requestAnimationFrame(() => $('#experience').classList.add('revealed')));
  $('#soundToggle').hidden = !soundToggleAllowed;

  // A heart-shaped firework right as her name appears.
  setTimeout(() => fireworks.launch(window.innerWidth / 2, 'heart'), 1300);
  if (s.heroImage) setTimeout(() => confetti({ particleCount: 40, spread: 360, startVelocity: 18, shapes: ['circle'], origin: { y: 0.3 } }), 900);
}

/* ------------------------------------------------------------------ */
/* Render                                                              */
/* ------------------------------------------------------------------ */

function renderExperience() {
  const s = data.settings;
  $$('[data-bind="fromName"]').forEach((n) => { n.textContent = s.fromName; });

  // Hero
  const headline = $('#headline');
  headline.setAttribute('aria-label', s.headline);
  let i = 0;
  for (const word of s.headline.split(/\s+/).filter(Boolean)) {
    const w = el('span', 'word');
    w.setAttribute('aria-hidden', 'true');
    for (const ch of word) {
      const c = el('span', 'char', ch);
      c.style.setProperty('--i', i++);
      w.append(c);
    }
    headline.append(w, ' ');
  }
  $('#herName').textContent = s.herName;
  $('#subtitle').textContent = s.subtitle;
  if (s.heroImage) {
    $('#heroPhoto').hidden = false;
    $('#heroPhoto').classList.toggle('square', s.heroShape === 'square'); // framed as cropped in the admin
    $('#heroPhoto img').src = s.heroImage;
    $('#heroPhoto img').alt = s.herName;
  }
  if (s.age) {
    $('#ageBadge').hidden = false;
    $('#ageBadge strong').textContent = s.age;
  }

  // Titles
  for (const key of ['letterTitle', 'memoriesTitle', 'galleryTitle', 'reasonsTitle', 'wishesTitle', 'cakeTitle']) {
    $(`#${key}`).textContent = s[key];
  }
  $('#closingLine').textContent = s.closingLine;

  // Which sections have content and are switched on?
  const visible = {
    letter: s.sections.letter && s.letter.trim(),
    memories: s.sections.memories && data.memories.length,
    gallery: s.sections.gallery && data.gallery.length,
    reasons: s.sections.reasons && data.reasons.length,
    wishes: s.sections.wishes && data.wishes.length,
    cake: s.sections.cake,
  };
  let n = 0;
  for (const sec of $$('[data-section]')) {
    const show = Boolean(visible[sec.dataset.section]);
    sec.hidden = !show;
    if (show) $('.kicker', sec).textContent = String(++n).padStart(2, '0');
  }

  if (visible.letter) setupLetter(s.letter);
  if (visible.memories) renderTimeline();
  if (visible.gallery) renderGallery();
  if (visible.reasons) renderReasons();
  if (visible.wishes) renderWishes();
  if (visible.cake) setupCake(s);

  setupReveals();
  setupTilt();
  setupSound(s);
  setupScrollLink();
}

/* ---------- letter (typewriter) ---------- */
function setupLetter(text) {
  const body = $('#letterBody');
  const caret = el('span', 'caret');
  let started = false;
  let done = false;
  const finish = () => { done = true; body.textContent = text; $('#letterSkip').hidden = true; };
  $('#letterSkip').addEventListener('click', finish);
  if (reducedMotion) { finish(); return; }

  const io = new IntersectionObserver(async ([entry]) => {
    if (!entry.isIntersecting || started) return;
    started = true;
    io.disconnect();
    const delay = Math.max(6, Math.min(32, 11000 / text.length));
    body.textContent = '';
    const node = document.createTextNode('');
    body.append(node, caret);
    for (let k = 0; k < text.length && !done; k++) {
      node.data += text[k];
      await wait(text[k] === '\n' ? delay * 6 : /[.,!?]/.test(text[k]) ? delay * 4 : delay);
    }
    if (!done) finish();
  }, { threshold: 0.35 });
  io.observe($('.letter-card'));
}

/* ---------- memories ---------- */
function renderTimeline() {
  const list = $('#timeline');
  for (const m of data.memories) {
    const li = el('li', 'tl-item reveal');
    const card = el('article', 'tl-card glass tilt');
    const media = el('div', 'tl-media');
    if (m.image) {
      const img = el('img');
      img.src = m.image;
      img.alt = m.title;
      img.loading = 'lazy';
      media.append(img);
    } else {
      media.append(el('div', 'tl-placeholder', (m.title || '♥').trim()[0]));
    }
    const body = el('div', 'tl-body');
    if (m.date) body.append(el('span', 'tl-date', m.date));
    body.append(el('h3', null, m.title));
    if (m.description) body.append(el('p', null, m.description));
    card.append(media, body);
    li.append(card);
    list.append(li);
  }
}

/* ---------- gallery ring ---------- */
function renderGallery() {
  const stage = $('#ringStage');
  const ring = $('#ring');
  const items = data.gallery;
  items.forEach((g) => {
    const fig = el('figure', 'ring-item');
    const img = el('img');
    img.src = g.image;
    img.alt = g.caption || 'Photo';
    img.loading = 'lazy';
    img.draggable = false;
    fig.append(img);
    if (g.caption) fig.append(el('figcaption', null, g.caption));
    fig.addEventListener('click', () => { if (!stage.dataset.moved) openLightbox(g); });
    ring.append(fig);
  });

  if (items.length < 4) { stage.classList.add('few'); return; }

  const layout = () => {
    const w = ring.offsetWidth;
    if (!w) return; // still hidden; laid out again once visible
    const step = 360 / items.length;
    const radius = Math.round((w / 2 + 18) / Math.tan(Math.PI / items.length));
    $$('.ring-item', ring).forEach((f, idx) => { f.style.transform = `rotateY(${idx * step}deg) translateZ(${radius}px)`; });
    ring.style.setProperty('--r', `${radius}px`);
  };
  layout();
  window.addEventListener('resize', layout);
  new IntersectionObserver(([e]) => { if (e.isIntersecting) layout(); }).observe(stage);

  let angle = 0;
  let velocity = reducedMotion ? 0 : 0.08;
  let dragging = false;
  let lastX = 0;
  const spin = () => {
    if (!dragging) {
      angle += velocity;
      velocity += ((reducedMotion ? 0 : 0.08) - velocity) * 0.02;
    }
    ring.style.transform = `translateZ(calc(var(--r) * -1)) rotateY(${angle}deg)`;
    requestAnimationFrame(spin);
  };
  spin();

  stage.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    delete stage.dataset.moved;
    stage.classList.add('dragging');
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    if (Math.abs(dx) > 2) stage.dataset.moved = '1';
    angle += dx * 0.3;
    velocity = dx * 0.3;
    lastX = e.clientX;
  });
  window.addEventListener('pointerup', () => {
    dragging = false;
    stage.classList.remove('dragging');
    setTimeout(() => delete stage.dataset.moved, 50);
  });
}

function openLightbox(g) {
  const lb = $('#lightbox');
  $('img', lb).src = g.image;
  $('img', lb).alt = g.caption || '';
  $('figcaption', lb).textContent = g.caption || '';
  lb.hidden = false;
}
$('#lightbox').addEventListener('click', (e) => {
  if (e.target.closest('img')) return;
  $('#lightbox').hidden = true;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#lightbox').hidden = true; });

/* ---------- reasons ---------- */
function renderReasons() {
  const grid = $('#reasonsGrid');
  data.reasons.forEach((r, idx) => {
    const card = el('button', 'reason reveal');
    card.type = 'button';
    card.style.transitionDelay = `${(idx % 4) * 90}ms`;
    const inner = el('div', 'reason-inner');
    const front = el('div', 'reason-face reason-front');
    front.append(el('span', 'num', String(idx + 1).padStart(2, '0')), el('span', 'title', r.title || 'Reason'), el('span', 'tap', 'Tap to reveal'));
    const back = el('div', 'reason-face reason-back', r.text);
    inner.append(front, back);
    card.append(inner);
    card.setAttribute('aria-label', `Reason ${idx + 1}: ${r.title || ''}. Tap to reveal.`);
    card.addEventListener('click', () => {
      card.classList.toggle('flipped');
      if (card.classList.contains('flipped')) {
        const b = card.getBoundingClientRect();
        confetti({ particleCount: 24, spread: 50, startVelocity: 20, scalar: 0.7, origin: { x: (b.left + b.width / 2) / innerWidth, y: b.top / innerHeight } });
      }
    });
    grid.append(card);
  });
}

/* ---------- wishes / balloons ---------- */
function renderWishes() {
  const field = $('#balloonField');
  const cards = $('#wishCards');
  const counter = $('#popCounter');
  const total = data.wishes.length;
  const palette = [data.settings.theme.primary, data.settings.theme.accent, data.settings.theme.secondary];
  let popped = 0;
  const updateCounter = () => {
    counter.textContent = popped === total ? 'Every message delivered — you are so loved' : `${popped} of ${total} messages opened`;
  };
  updateCounter();

  data.wishes.forEach((w, idx) => {
    const color = w.color || palette[idx % palette.length];
    const b = el('button', 'balloon');
    b.type = 'button';
    b.setAttribute('aria-label', `Pop the balloon from ${w.name}`);
    // Spread balloons across the field with a little randomness.
    const col = total === 1 ? 0.5 : idx / (total - 1);
    b.style.left = `calc(${4 + col * 84}% - 10px + ${Math.round(Math.random() * 20)}px)`;
    b.style.setProperty('--c', color);
    b.style.setProperty('--y0', `${-60 - Math.round(Math.random() * 200)}px`);
    b.style.setProperty('--dur', `${4 + Math.random() * 3}s`);
    b.style.setProperty('--delay', `${-Math.random() * 4}s`);
    const body = el('span', 'balloon-body', w.name);
    b.append(body, el('span', 'balloon-string'));
    b.addEventListener('click', () => {
      const r = body.getBoundingClientRect();
      b.classList.add('popped');
      sfx.play('pop');
      confetti({ particleCount: 60, spread: 360, startVelocity: 24, ticks: 90, colors: [color, '#ffffff', data.settings.theme.accent], origin: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight } });
      cards.append(wishCard(w, color));
      popped += 1;
      updateCounter();
      if (popped === total) {
        setTimeout(() => { sfx.play('cannon'); fireworks.show(2500, 3); scene?.releaseBalloons(12); }, 400);
      }
    });
    field.append(b);
  });
}

function wishCard(w, color) {
  const card = el('article', 'wish-card glass');
  card.style.setProperty('--c', color);
  const head = el('div', 'wish-head');
  const avatar = el('div', 'wish-avatar');
  if (w.image) {
    const img = el('img');
    img.src = w.image;
    img.alt = w.name;
    avatar.append(img);
  } else {
    avatar.textContent = w.name.trim()[0]?.toUpperCase() || '♥';
  }
  const who = el('div');
  who.append(el('strong', null, w.name));
  if (w.relation) who.append(el('span', null, w.relation));
  head.append(avatar, who);
  card.append(head, el('p', null, w.message));
  return card;
}

/* ---------- cake ---------- */
let cakeDone = false;
let micStream = null;

function setupCake(s) {
  const holder = $('#candles');
  const count = s.candles || 5;
  for (let k = 0; k < count; k++) {
    const c = el('span', 'candle');
    c.append(el('span', 'flame'));
    holder.append(c);
  }
  $('#blowBtn').addEventListener('click', blowOut);
  $('#micBtn').addEventListener('click', listenForBlow);
}

async function blowOut() {
  if (cakeDone) return;
  cakeDone = true;
  stopMic();
  $('#blowBtn').disabled = true;
  sfx.play('whoosh');
  for (const c of $$('.candle')) {
    c.classList.add('out');
    const smoke = el('span', 'smoke');
    smoke.style.setProperty('--sx', `${Math.round(Math.random() * 30 - 15)}px`);
    c.append(smoke);
    await wait(120);
  }
  await wait(400);
  finale();
}

function resetCake() {
  cakeDone = false;
  $('#blowBtn').disabled = false;
  $$('.candle').forEach((c) => { c.classList.remove('out'); $$('.smoke', c).forEach((x) => x.remove()); });
}

async function listenForBlow() {
  const btn = $('#micBtn');
  if (micStream) { stopMic(); return; }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    note('Microphone not available — just tap the button instead.');
    return;
  }
  btn.classList.add('mic-listening');
  btn.textContent = 'Listening… blow into your mic';
  const ac = new AudioContext();
  const src = ac.createMediaStreamSource(micStream);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 512;
  src.connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  let loudFor = 0;
  let last = performance.now();
  const check = (t) => {
    if (!micStream) { ac.close(); return; }
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    const rms = Math.sqrt(sum / buf.length);
    loudFor = rms > 0.22 ? loudFor + (t - last) : Math.max(0, loudFor - (t - last));
    last = t;
    if (loudFor > 350) { blowOut(); ac.close(); return; }
    requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

function stopMic() {
  micStream?.getTracks().forEach((t) => t.stop());
  micStream = null;
  const btn = $('#micBtn');
  btn.classList.remove('mic-listening');
  btn.textContent = 'Or really blow — use the microphone';
}

function finale() {
  sfx.play('chime');
  sfx.play('cannon');
  fireworks.show(reducedMotion ? 1500 : 8000, 4);
  scene?.releaseBalloons(reducedMotion ? 10 : 40);
  const end = Date.now() + 2500;
  (function sideCannons() {
    confetti({ particleCount: 6, angle: 60, spread: 60, origin: { x: 0, y: 0.8 } });
    confetti({ particleCount: 6, angle: 120, spread: 60, origin: { x: 1, y: 0.8 } });
    if (Date.now() < end) requestAnimationFrame(sideCannons);
  })();
  setTimeout(() => $('#finale').scrollIntoView({ behavior: 'smooth', block: 'center' }), 1600);
}

/* ---------- scroll reveals, tilt, scroll-linked camera ---------- */
function setupReveals() {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }
  }, { threshold: 0.15, rootMargin: '0px 0px -60px 0px' });
  $$('.reveal').forEach((n) => io.observe(n));
}

function setupTilt() {
  if (reducedMotion || matchMedia('(hover: none)').matches) return;
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.tilt');
    $$('.tilt.tilting').forEach((c) => {
      if (c !== card) { c.classList.remove('tilting'); c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); }
    });
    if (!card) return;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    card.classList.add('tilting');
    card.style.setProperty('--ry', `${px * 10}deg`);
    card.style.setProperty('--rx', `${-py * 8}deg`);
  });
}

function setupScrollLink() {
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const max = document.documentElement.scrollHeight - innerHeight;
      scene?.setScroll(max > 0 ? scrollY / max : 0);
      ticking = false;
    });
  }, { passive: true });
}

/* ---------- sound (all controlled from the admin studio) ---------- */
let soundToggleAllowed = false;

function setupSound(s) {
  const snd = s.sounds || {};
  const audio = $('#bgm');
  const musicOn = Boolean(s.music) && snd.musicOn !== false;
  if (musicOn) audio.src = s.music;
  const anyEffect = snd.enabled !== false && Object.values(snd.effects || {}).some((e) => e.on !== false && e.volume !== 0);
  // Only offer the on/off button if the admin allows it and something can actually play.
  soundToggleAllowed = snd.showToggle !== false && (musicOn || anyEffect);

  $('#soundToggle').addEventListener('click', () => {
    const on = $('#soundToggle').getAttribute('aria-pressed') !== 'true';
    $('#soundToggle').setAttribute('aria-pressed', String(on));
    $('.sound-label').textContent = on ? 'Sound on' : 'Sound off';
    sfx.setMuted(!on);
    if (musicOn) on ? audio.play().catch(() => {}) : audio.pause();
  });
}

function startMusic() {
  const audio = $('#bgm');
  if (!audio.getAttribute('src')) return;
  const target = (data.settings.sounds?.musicVolume ?? 70) / 100;
  audio.volume = 0;
  audio.play().then(() => {
    // Gentle fade-in up to the volume chosen in the admin studio.
    const t0 = performance.now();
    const fade = (t) => {
      audio.volume = Math.min(target, ((t - t0) / 3000) * target);
      if (audio.volume < target) requestAnimationFrame(fade);
    };
    requestAnimationFrame(fade);
  }).catch(() => {});
}

boot();
