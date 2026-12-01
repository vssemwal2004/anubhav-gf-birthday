import { PRESETS, THEME_KEYS } from './themes.js';
import { sfx, EFFECTS } from './sfx.js';
import { openImageCropper, validateImageFile, CROPPABLE_TYPES, CROP_SKIPPED, FRAMES } from './image-cropper.js';

// Every photo upload goes through the cropper. Each place offers the shapes
// that match how the photo appears on the site; the first one is the default.
const CROP = {
  hero: { title: 'Adjust her photo', outputSize: 512, frames: [FRAMES.circle, FRAMES.square] },
  avatar: { title: 'Adjust profile photo', outputSize: 512, frames: [FRAMES.circle] },
  memory: { title: 'Crop memory photo', outputSize: 1600, frames: [FRAMES.landscape, FRAMES.square, FRAMES.portrait, FRAMES.original] },
  gallery: { title: 'Crop photo', outputSize: 1600, frames: [FRAMES.portrait34, FRAMES.square, FRAMES.landscape43, FRAMES.original] },
};
// GIFs skip the cropper: re-drawing them on a canvas would destroy the animation.
const PASS_THROUGH = ['image/gif'];

const TOKEN_KEY = 'bday_admin_token';
const MAX_UPLOAD = 25 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v; // only ever used with constant icon markup
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...children.filter((c) => c != null && c !== false));
  return n;
}

const storage = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (v) => { try { localStorage.setItem(TOKEN_KEY, v); } catch { /* private mode */ } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } },
};

const state = { token: storage.get(), data: null };

/* ------------------------------------------------------------------ */
/* Icons (inline SVG, constant strings)                                */
/* ------------------------------------------------------------------ */

const ICONS = {
  overview: '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  celebration: '<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M12 9v12M3 13h18M12 9c-2-4.5-6.5-4.5-6.5-1.8S9 9 12 9zm0 0c2-4.5 6.5-4.5 6.5-1.8S15 9 12 9z"/>',
  letter: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  memories: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gallery: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  reasons: '<path d="M12 20s-7-4.4-9.3-9C1.2 7.8 3.2 4 7 4c2.1 0 3.4 1.1 5 3 1.6-1.9 2.9-3 5-3 3.8 0 5.8 3.8 4.3 7-2.3 4.6-9.3 9-9.3 9z"/>',
  wishes: '<ellipse cx="12" cy="9" rx="6" ry="7"/><path d="M11 16h2l-1 2zM12 18c0 2-2 2-2 4"/>',
  theme: '<path d="M12 3a9 9 0 100 18c1.1 0 1.5-.8 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5H17a4 4 0 004-4c0-4.7-4-8.5-9-8.5z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  security: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

const VIEWS = [
  { id: 'overview', label: 'Overview', desc: 'Everything at a glance — and what is left to do.' },
  { group: 'Content', id: 'celebration', label: 'Celebration', desc: 'Her name, the date, and the words she will see first.' },
  { id: 'letter', label: 'Love letter', desc: 'The heart of the surprise. It appears with a typewriter effect.' },
  { id: 'memories', label: 'Memories', desc: 'Moments you shared, shown as a glowing 3D timeline.' },
  { id: 'gallery', label: 'Gallery', desc: 'Photos on a 3D carousel she can spin. Four or more look best.' },
  { id: 'reasons', label: 'Reasons', desc: 'Flip cards — each one hides a reason you adore her.' },
  { id: 'wishes', label: 'Birthday buddies', desc: 'Messages from friends and family, hidden inside balloons she pops.' },
  { group: 'Design', id: 'theme', label: 'Theme studio', desc: 'Pick a template, then fine-tune every color.' },
  { id: 'music', label: 'Sound & music', desc: 'The song, plus every boom, pop and chime — switch each on or off, set volumes, or upload your own.' },
  { group: 'Account', id: 'security', label: 'Security', desc: 'Keep the surprise a surprise.' },
];

const COLLS = {
  memories: {
    singular: 'memory',
    emptyTitle: 'No memories yet',
    emptyText: 'Add the moments that matter — the first date, a trip, an inside joke. Each one becomes a 3D card.',
    fields: [
      { key: 'title', label: 'Title', type: 'text', max: 100, required: true, placeholder: 'Our first coffee date' },
      { key: 'date', label: 'When', type: 'text', max: 40, placeholder: '14 Feb 2024 · or · The beginning' },
      { key: 'description', label: 'The story', type: 'textarea', max: 1200, rows: 5, placeholder: 'What happened, what you felt, what you remember…' },
      { key: 'image', label: 'Photo', type: 'image', crop: CROP.memory },
    ],
    card: (it) => ({ image: it.image, title: it.title, meta: it.date, text: it.description, mono: it.title }),
  },
  gallery: {
    singular: 'photo',
    bulk: true,
    emptyTitle: 'The carousel is empty',
    emptyText: 'Drop several photos here at once, or use “Upload photos”. You can add captions afterwards.',
    fields: [
      { key: 'image', label: 'Photo', type: 'image', required: true, crop: CROP.gallery },
      { key: 'caption', label: 'Caption', type: 'text', max: 160, placeholder: 'Goa, sunset, that ridiculous hat' },
    ],
    card: (it) => ({ image: it.image, title: it.caption || 'No caption', text: '' }),
  },
  reasons: {
    singular: 'reason',
    compact: true,
    emptyTitle: 'No reasons yet',
    emptyText: 'Write the little things — her laugh, the way she says your name. Each becomes a flip card.',
    fields: [
      { key: 'title', label: 'Short title (front of card)', type: 'text', max: 60, placeholder: 'Your laugh' },
      { key: 'text', label: 'The reason (back of card)', type: 'textarea', max: 300, rows: 3, required: true, placeholder: 'It is my favourite sound in the world.' },
    ],
    card: (it) => ({ title: it.title || 'Reason', text: it.text }),
  },
  wishes: {
    singular: 'message',
    emptyTitle: 'No birthday buddies yet',
    emptyText: 'Collect messages from her friends and family. Each one hides inside a balloon she pops.',
    fields: [
      { key: 'name', label: 'From', type: 'text', max: 60, required: true, placeholder: 'Priya' },
      { key: 'relation', label: 'Relation', type: 'text', max: 60, placeholder: 'Best friend · Mom · College gang' },
      { key: 'message', label: 'Message', type: 'textarea', max: 1500, rows: 5, required: true },
      { key: 'image', label: 'Their photo (optional)', type: 'image', crop: CROP.avatar },
      { key: 'color', label: 'Balloon color', type: 'color' },
    ],
    card: (it) => ({ image: it.image, title: it.name, meta: it.relation, text: it.message, mono: it.name, color: it.color }),
  },
};

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (state.token) opts.headers.Authorization = `Bearer ${state.token}`;
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new Error('Cannot reach the server. Is it running?');
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/auth/login') {
    logout();
    throw new Error(json.error || 'Session expired — please sign in again.');
  }
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status}).`);
  return json;
}

async function uploadFiles(files, kind = 'image') {
  const list = [...files];
  for (const f of list) {
    if (f.size > MAX_UPLOAD) throw new Error(`“${f.name}” is larger than 25 MB.`);
    if (kind === 'image' && !IMAGE_TYPES.includes(f.type)) throw new Error(`“${f.name}” is not a supported image (JPG, PNG, WEBP, GIF, AVIF).`);
    if (kind === 'audio' && !f.type.startsWith('audio/')) throw new Error(`“${f.name}” is not an audio file.`);
  }
  const fd = new FormData();
  list.forEach((f) => fd.append('files', f));
  const { files: uploaded } = await api('POST', '/api/upload', fd);
  return uploaded;
}

/* ------------------------------------------------------------------ */
/* Toasts + confirm                                                    */
/* ------------------------------------------------------------------ */

function toast(message, type = 'ok') {
  const t = el('div', { class: `toast ${type === 'error' ? 'error' : ''}`, role: type === 'error' ? 'alert' : 'status' }, message);
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, type === 'error' ? 5000 : 2800);
}

function confirmDialog(title, text) {
  const dlg = $('#confirm');
  $('#confirmTitle').textContent = title;
  $('#confirmText').textContent = text;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'), { once: true }));
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

function showLogin() {
  $('#appView').hidden = true;
  $('#loginView').hidden = false;
  $('#loginForm [name=password]').focus();
}

function logout() {
  state.token = null;
  state.data = null;
  storage.clear();
  showLogin();
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('button[type=submit]', e.target);
  btn.disabled = true;
  $('#loginError').textContent = '';
  try {
    const { token } = await api('POST', '/api/auth/login', { password: e.target.password.value });
    state.token = token;
    storage.set(token);
    e.target.reset();
    await enterApp();
  } catch (err) {
    $('#loginError').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#logoutBtn').addEventListener('click', logout);

async function enterApp() {
  state.data = await api('GET', '/api/admin/data');
  $('#loginView').hidden = true;
  $('#appView').hidden = false;
  renderAll();
  route();
}

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

function buildNav() {
  const nav = $('#nav');
  nav.replaceChildren();
  for (const v of VIEWS) {
    if (v.group) nav.append(el('div', { class: 'nav-group' }, v.group));
    const a = el('a', { href: `#${v.id}`, 'data-nav': v.id, html: icon(v.id) });
    a.append(el('span', {}, v.label));
    if (COLLS[v.id]) a.append(el('span', { class: 'count', 'data-count': v.id }, '0'));
    nav.append(a);
  }
  $('#topbarActions').replaceChildren(
    el('a', { class: 'btn btn-ghost btn-sm', href: '/', target: '_blank', rel: 'noopener', html: `${icon('external')}<span>Open live site</span>` }),
  );
}

function route() {
  const id = location.hash.slice(1);
  const view = VIEWS.find((v) => v.id === id) || VIEWS[0];
  $$('.view').forEach((s) => s.classList.toggle('active', s.dataset.view === view.id));
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === view.id));
  $('#viewTitle').textContent = view.label;
  $('#viewDesc').textContent = view.desc;
  $('#sidebar').classList.remove('open');
  document.title = `${view.label} · Birthday Studio`;
}
window.addEventListener('hashchange', route);
$('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

/* ------------------------------------------------------------------ */
/* Render everything                                                   */
/* ------------------------------------------------------------------ */

function renderAll() {
  const s = state.data.settings;
  $('#brandFor').textContent = s.herName ? `for ${s.herName}` : '';
  $('#pwBanner').hidden = !state.data.mustChange;
  $$('[data-settings-form]').forEach(fillForm);
  Object.keys(COLLS).forEach(renderCollection);
  renderOverview();
  renderMusic();
  updateThemePreview();
  updateFontSample();
}

/* ---------- settings forms ---------- */

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  keys.slice(0, -1).forEach((k) => { o[k] = o[k] || {}; o = o[k]; });
  o[keys.at(-1)] = value;
}

function fillForm(form) {
  const s = state.data.settings;
  for (const input of $$('[name]', form)) {
    const v = getPath(s, input.name);
    if (input.type === 'checkbox') input.checked = Boolean(v);
    else input.value = v ?? '';
  }
  for (const holder of $$('[data-image-field]', form)) {
    const key = holder.dataset.imageField;
    holder.replaceChildren(imageUploader({
      value: s[key] || '',
      crop: CROP[holder.dataset.crop] || null,
      frame: holder.dataset.shapeField ? s[holder.dataset.shapeField] : null,
      onChange: (url, info) => {
        holder.dataset.value = url;
        // The shape chosen in the cropper is how the photo is framed on the site.
        const shapeInput = holder.dataset.shapeField && form[holder.dataset.shapeField];
        if (shapeInput && info?.frame) shapeInput.value = info.frame.id;
        form.classList.add('is-dirty');
      },
    }));
    holder.dataset.value = s[key] || '';
  }
  form.classList.remove('is-dirty');
  $$('[data-counter-for]', form).forEach(updateCounter);
  if (form.id === 'themeForm') syncThemeUi();
  if (form.id === 'soundForm') syncSoundUi();
}

function collectForm(form) {
  const out = {};
  for (const input of $$('[name]', form)) {
    let v;
    if (input.type === 'checkbox') v = input.checked;
    else if (input.type === 'number' || input.type === 'range') v = input.value === '' ? null : Number(input.value);
    else v = input.value;
    setPath(out, input.name, v);
  }
  for (const holder of $$('[data-image-field]', form)) out[holder.dataset.imageField] = holder.dataset.value || '';
  return out;
}

for (const form of $$('[data-settings-form]')) {
  form.addEventListener('input', () => form.classList.add('is-dirty'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    try {
      const { settings } = await api('PUT', '/api/settings', collectForm(form));
      state.data.settings = settings;
      fillForm(form);
      renderOverview();
      $('#brandFor').textContent = settings.herName ? `for ${settings.herName}` : '';
      refreshPreview();
      toast('Saved. The live site is updated.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

window.addEventListener('beforeunload', (e) => {
  if ($('.is-dirty')) e.preventDefault();
});

function updateCounter(node) {
  const input = $(`[name="${node.dataset.counterFor}"]`, node.closest('form'));
  const words = input.value.trim() ? input.value.trim().split(/\s+/).length : 0;
  node.textContent = `${words} words · ${input.value.length}/${input.maxLength}`;
}
document.addEventListener('input', (e) => {
  const c = e.target.form && $(`[data-counter-for="${e.target.name}"]`, e.target.form);
  if (c) updateCounter(c);
  if (e.target.name === 'herName' || e.target.name === 'scriptFont') updateFontSample();
});

function updateFontSample() {
  const form = $('[data-view="celebration"] form');
  const name = form.herName.value || 'Her name';
  const font = form.scriptFont.value;
  $('#fontSample').textContent = name;
  $('#fontSample').style.fontFamily = `'${font}', cursive`;
}

/* ---------- image uploader ---------- */

// `crop` (optional): image-cropper options. When set, a chosen photo opens the
// cropper first and only the cropped result is uploaded. `frame` is the id of
// the frame to preselect (e.g. the hero's saved shape).
function imageUploader({ value, onChange, crop = null, frame = null }) {
  let current = value;
  // The preview takes the shape of the last crop (round previews for circles).
  let previewFrame = crop ? (crop.frames.find((f) => f.id === frame) || crop.frames[0]) : null;
  const accept = crop ? [...CROPPABLE_TYPES, ...PASS_THROUGH] : IMAGE_TYPES;
  const file = el('input', { type: 'file', accept: accept.join(','), hidden: true });
  const drop = el('div', { class: 'uploader-drop', tabindex: '0', role: 'button', 'aria-label': 'Choose a photo' });
  const removeBtn = el('button', { class: 'btn btn-text btn-sm', type: 'button' }, 'Remove');
  const adjustBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, 'Adjust');
  const urlInput = el('input', { type: 'url', placeholder: 'or paste an https:// image link' });

  const paint = () => {
    drop.replaceChildren();
    if (current) {
      drop.append(el('img', { src: current, alt: '' }));
    } else {
      drop.append(el('div', { class: 'ph', html: `${icon('upload')}<span>Drop a photo<br/>or click</span>` }));
    }
    removeBtn.hidden = !current;
    drop.classList.toggle('round', previewFrame?.shape === 'round');
    // Re-cropping needs readable pixels, so only for photos stored on this server.
    adjustBtn.hidden = !(crop && /^\/uploads\/.+\.(jpe?g|png|webp|avif)$/i.test(current || ''));
  };
  const set = (url, info) => { current = url; paint(); onChange(url, info); };

  // Crop on the client, then upload only the cropped file through the normal upload API.
  const cropAndUpload = async (source) => {
    try {
      const result = await openImageCropper(source, {
        ...crop,
        frame: previewFrame?.id,
        onSave: async (cropped, info) => ({ url: (await uploadFiles([cropped]))[0].url, info }),
      });
      if (result) {
        previewFrame = result.info.frame;
        set(result.url, result.info); // the preview itself confirms the new photo
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handle = async (files) => {
    if (!files?.length) return;
    if (crop && PASS_THROUGH.includes(files[0].type)) {
      // Fall through to a direct upload, keeping the GIF animated.
      toast('GIFs are uploaded without cropping so the animation is kept.');
    } else if (crop) {
      try {
        validateImageFile(files[0], crop);
      } catch (err) {
        toast(err.message, 'error');
        return;
      }
      await cropAndUpload(files[0]);
      return;
    }
    drop.classList.add('busy');
    try {
      const [f] = await uploadFiles([files[0]]);
      set(f.url);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      drop.classList.remove('busy');
    }
  };
  adjustBtn.addEventListener('click', () => cropAndUpload(current));

  drop.addEventListener('click', () => file.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
  file.addEventListener('change', () => { handle(file.files); file.value = ''; });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer.files); });
  removeBtn.addEventListener('click', () => set(''));
  urlInput.addEventListener('change', () => {
    const v = urlInput.value.trim();
    if (!v) return;
    if (!/^https:\/\/\S+$/.test(v)) { toast('Image links must start with https://', 'error'); return; }
    set(v);
    urlInput.value = '';
  });

  paint();
  return el('div', { class: 'uploader' },
    drop,
    el('div', { class: 'uploader-side' },
      el('p', { class: 'tiny muted' }, crop ? cropHint(crop) : 'JPG, PNG, WEBP, GIF or AVIF · up to 25 MB'),
      el('div', { class: 'row' }, el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => file.click(), html: `${icon('upload')}<span>Upload</span>` }), crop ? adjustBtn : null, removeBtn),
      el('label', { class: 'field' }, urlInput),
      file,
    ),
  );
}

// e.g. "Crop as Circle or Square · JPG, PNG, WEBP, AVIF or GIF · up to 25 MB"
function cropHint(crop) {
  const names = [...new Set(crop.frames.map((f) => f.label))];
  const shapes = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0];
  return `Crop as ${shapes} · JPG, PNG, WEBP, AVIF or GIF · up to 25 MB`;
}

/* ---------- collections ---------- */

function renderCollection(name) {
  const cfg = COLLS[name];
  const items = state.data[name];
  const root = $(`[data-collection="${name}"]`);
  const count = $(`[data-count="${name}"]`);
  if (count) count.textContent = items.length;

  const actions = el('div', { class: 'actions' });
  if (cfg.bulk) {
    const multi = el('input', { type: 'file', accept: IMAGE_TYPES.join(','), multiple: true, hidden: true });
    multi.addEventListener('change', () => { bulkAdd(name, multi.files); multi.value = ''; });
    actions.append(multi, el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => multi.click(), html: `${icon('upload')}<span>Upload photos</span>` }));
  }
  actions.append(el('button', { class: 'btn btn-primary', type: 'button', onclick: () => openItemModal(name), html: `${icon('plus')}<span>Add ${cfg.singular}</span>` }));

  const head = el('div', { class: 'coll-head' },
    el('span', { class: 'muted' }, `${items.length} ${items.length === 1 ? cfg.singular : `${cfg.singular === 'memory' ? 'memories' : `${cfg.singular}s`}`}`),
    actions,
  );

  let body;
  if (!items.length) {
    body = el('div', { class: 'empty' },
      el('div', { class: 'art', html: icon(name) }),
      el('h3', {}, cfg.emptyTitle),
      el('p', { class: 'muted' }, cfg.emptyText),
    );
  } else {
    body = el('div', { class: 'coll-grid' }, ...items.map((it, idx) => itemCard(name, it, idx, items.length)));
  }
  root.replaceChildren(head, body);

  if (cfg.bulk && !root.dataset.dnd) {
    root.dataset.dnd = '1';
    root.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); root.classList.add('dropzone-over'); } });
    root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('dropzone-over'); });
    root.addEventListener('drop', (e) => { e.preventDefault(); root.classList.remove('dropzone-over'); bulkAdd(name, e.dataTransfer.files); });
  }
}

function itemCard(name, it, idx, total) {
  const cfg = COLLS[name];
  const c = cfg.card(it);
  const media = el('div', { class: 'item-media' });
  if (c.image) media.append(el('img', { src: c.image, alt: '', loading: 'lazy' }));
  else media.append(el('div', { class: 'mono', style: c.color ? `background:${c.color}` : null }, (c.mono || '♥').trim()[0] || '♥'));
  media.append(el('span', { class: 'idx' }, `#${idx + 1}`));

  const meta = c.meta || c.color
    ? el('span', { class: 'meta' }, c.color ? el('span', { class: 'swatch-dot', style: `background:${c.color}` }) : null, c.meta || '')
    : null;

  return el('article', { class: `item ${cfg.compact ? 'compact' : ''}`, style: `animation-delay:${Math.min(idx, 10) * 40}ms` },
    media,
    el('div', { class: 'item-body' },
      cfg.compact ? el('span', { class: 'meta' }, `#${idx + 1}`) : meta,
      el('strong', {}, c.title),
      c.text ? el('p', {}, c.text) : null,
    ),
    el('div', { class: 'item-actions' },
      el('button', { class: 'icon-btn', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: idx === 0, html: icon('up'), onclick: () => move(name, idx, -1) }),
      el('button', { class: 'icon-btn', type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: idx === total - 1, html: icon('down'), onclick: () => move(name, idx, 1) }),
      el('span', { class: 'spacer' }),
      el('button', { class: 'icon-btn', type: 'button', title: 'Edit', 'aria-label': 'Edit', html: icon('edit'), onclick: () => openItemModal(name, it) }),
      el('button', { class: 'icon-btn danger', type: 'button', title: 'Delete', 'aria-label': 'Delete', html: icon('trash'), onclick: () => removeItem(name, it) }),
    ),
  );
}

async function move(name, idx, dir) {
  const list = state.data[name];
  const target = idx + dir;
  if (target < 0 || target >= list.length) return;
  [list[idx], list[target]] = [list[target], list[idx]];
  renderCollection(name);
  try {
    await api('PUT', `/api/c/${name}/order`, { ids: list.map((i) => i.id) });
    refreshPreview();
  } catch (err) {
    toast(err.message, 'error');
    await reload();
  }
}

async function removeItem(name, it) {
  const cfg = COLLS[name];
  const ok = await confirmDialog(`Delete this ${cfg.singular}?`, 'It will disappear from the live site immediately. This cannot be undone.');
  if (!ok) return;
  try {
    await api('DELETE', `/api/c/${name}/${it.id}`);
    state.data[name] = state.data[name].filter((x) => x.id !== it.id);
    renderCollection(name);
    renderOverview();
    refreshPreview();
    toast(`${cfg.singular[0].toUpperCase()}${cfg.singular.slice(1)} deleted.`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// Several photos at once: each one is cropped in turn ("Crop photo 2 of 5"),
// the last chosen shape is remembered, and any photo can be skipped.
async function bulkAdd(name, files) {
  const crop = CROP.gallery;
  const gifs = [];
  const toCrop = [];
  const rejected = [];
  for (const f of files) {
    if (PASS_THROUGH.includes(f.type)) { gifs.push(f); continue; }
    try {
      validateImageFile(f, crop);
      toCrop.push(f);
    } catch {
      rejected.push(f.name);
    }
  }
  if (rejected.length) toast(`Skipped ${rejected.length} unsupported file${rejected.length > 1 ? 's' : ''}: ${rejected.join(', ')}`, 'error');
  if (!gifs.length && !toCrop.length) return;

  let added = 0;
  const addPhoto = async (url) => {
    const rec = await api('POST', `/api/c/${name}`, { image: url, caption: '' });
    state.data[name].push(rec);
    added += 1;
    renderCollection(name);
  };

  try {
    if (gifs.length) {
      for (const f of await uploadFiles(gifs)) await addPhoto(f.url);
    }
  } catch (err) {
    toast(err.message, 'error');
  }

  let frame = crop.frames[0].id;
  for (let i = 0; i < toCrop.length; i++) {
    let result;
    try {
      result = await openImageCropper(toCrop[i], {
        ...crop,
        frame,
        title: toCrop.length > 1 ? `Crop photo ${i + 1} of ${toCrop.length}` : crop.title,
        allowSkip: toCrop.length > 1,
        skipLabel: 'Skip photo',
        onSave: async (cropped, info) => {
          const [up] = await uploadFiles([cropped]);
          await addPhoto(up.url);
          return info;
        },
      });
    } catch (err) {
      toast(`${toCrop[i].name}: ${err.message}`, 'error'); // unreadable file → carry on with the rest
      continue;
    }
    if (result === null) {
      const left = toCrop.length - i;
      if (left > 1) toast(`Stopped. ${left} photos were not added.`);
      break;
    }
    if (result !== CROP_SKIPPED) frame = result.frame.id;
  }

  if (added) {
    renderOverview();
    refreshPreview();
    toast(`${added} photo${added > 1 ? 's' : ''} added. Click edit to add captions.`);
  }
}

async function reload() {
  try {
    state.data = await api('GET', '/api/admin/data');
    renderAll();
  } catch { /* api() already handled auth errors */ }
}

/* ---------- item modal ---------- */

let modalSubmit = null;
const modal = $('#modal');
$('#modalForm').addEventListener('submit', (e) => { e.preventDefault(); modalSubmit?.(); });
$$('[data-close]', modal).forEach((b) => b.addEventListener('click', () => modal.close()));

function buildField(f, draft) {
  const label = el('span', {}, f.label + (f.required ? ' *' : ''));
  if (f.type === 'image') {
    return el('div', { class: 'field' }, label, imageUploader({ value: draft[f.key] || '', crop: f.crop, onChange: (url) => { draft[f.key] = url; } }));
  }
  if (f.type === 'color') {
    const code = el('code', {}, draft[f.key]);
    const input = el('input', { type: 'color', value: draft[f.key] });
    input.addEventListener('input', () => { draft[f.key] = input.value; code.textContent = input.value; });
    return el('div', { class: 'field' }, label, el('label', { class: 'color-field' }, input, el('div', {}, el('strong', {}, 'Pick a color'), code)));
  }
  const counter = f.max ? el('em', { class: 'counter muted' }) : null;
  const attrs = { maxlength: f.max, placeholder: f.placeholder, required: f.required };
  const input = f.type === 'textarea' ? el('textarea', { ...attrs, rows: f.rows || 4 }) : el('input', { ...attrs, type: 'text' });
  input.value = draft[f.key] || '';
  const sync = () => {
    draft[f.key] = input.value;
    if (counter) counter.textContent = `${input.value.length}/${f.max}`;
  };
  input.addEventListener('input', sync);
  sync();
  return el('label', { class: 'field' }, el('span', {}, label.textContent, counter), input);
}

function openItemModal(name, item = null) {
  const cfg = COLLS[name];
  const draft = {};
  for (const f of cfg.fields) {
    draft[f.key] = item?.[f.key] ?? (f.type === 'color' ? state.data.settings.theme.primary : '');
  }
  $('#modalTitle').textContent = item ? `Edit ${cfg.singular}` : `Add a ${cfg.singular}`;
  $('#modalBody').replaceChildren(...cfg.fields.map((f) => buildField(f, draft)));
  $('#modalError').textContent = '';
  $('#modalSubmit').textContent = item ? 'Save changes' : `Add ${cfg.singular}`;

  modalSubmit = async () => {
    const missing = cfg.fields.filter((f) => f.required && !String(draft[f.key] || '').trim());
    if (missing.length) {
      $('#modalError').textContent = `Please fill in: ${missing.map((f) => f.label.toLowerCase()).join(', ')}.`;
      return;
    }
    const btn = $('#modalSubmit');
    btn.disabled = true;
    try {
      if (item) {
        const updated = await api('PUT', `/api/c/${name}/${item.id}`, draft);
        state.data[name] = state.data[name].map((x) => (x.id === item.id ? updated : x));
      } else {
        state.data[name].push(await api('POST', `/api/c/${name}`, draft));
      }
      modal.close();
      renderCollection(name);
      renderOverview();
      refreshPreview();
      toast(item ? 'Changes saved.' : `New ${cfg.singular} added.`);
    } catch (err) {
      $('#modalError').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  };
  modal.showModal();
  $('input, textarea', $('#modalBody'))?.focus();
}

/* ---------- overview ---------- */

function renderOverview() {
  const d = state.data;
  const s = d.settings;
  const words = s.letter.trim() ? s.letter.trim().split(/\s+/).length : 0;

  const stat = (value, label, href, color) =>
    el('a', { class: 'stat', href, style: `--c:${color}` }, el('strong', {}, String(value)), el('span', {}, label));
  $('#stats').replaceChildren(
    stat(d.memories.length, 'Memories', '#memories', '#ff5c8a'),
    stat(d.gallery.length, 'Photos', '#gallery', '#8b5cf6'),
    stat(d.reasons.length, 'Reasons', '#reasons', '#ffd36e'),
    stat(d.wishes.length, 'Birthday buddies', '#wishes', '#22d3ee'),
    stat(words, 'Words in the letter', '#letter', '#34d399'),
  );

  const checks = [
    [s.herName && s.herName !== 'My Love', 'Add her name', '#celebration'],
    [Boolean(s.birthdayDate), 'Set the birthday date', '#celebration'],
    [Boolean(s.heroImage), 'Add a hero photo of her', '#celebration'],
    [words >= 40, 'Write the love letter (40+ words)', '#letter'],
    [d.memories.filter((m) => m.image).length >= 3, 'Add 3+ memories with photos', '#memories'],
    [d.gallery.length >= 4, 'Upload 4+ gallery photos', '#gallery'],
    [d.reasons.length >= 5, 'Write 5+ reasons', '#reasons'],
    [d.wishes.length >= 3, 'Collect 3+ messages from friends', '#wishes'],
    [Boolean(s.music), 'Add a song', '#music'],
    [!d.mustChange, 'Set your own admin password', '#security'],
  ];
  const done = checks.filter(([ok]) => ok).length;
  const pct = Math.round((done / checks.length) * 100);
  $('#readyBar').style.width = `${pct}%`;
  $('#readyPill').textContent = pct === 100 ? 'Ready to surprise' : `${pct}% ready`;
  $('#checklist').replaceChildren(...checks.map(([ok, label, href]) =>
    el('li', { class: ok ? 'done' : '' },
      el('a', { href },
        el('span', { class: 'check', html: icon('check') }),
        el('span', { class: 'label' }, label),
        ok ? null : el('span', { class: 'go' }, 'Do it'),
      ),
    ),
  ));

  const lockIcon = el('div', { class: 'lock-icon', html: icon('security') });
  let text;
  if (s.lockUntilBirthday && s.birthdayDate) {
    const date = new Date(`${s.birthdayDate}T00:00:00`);
    const locked = Date.now() < date.getTime();
    text = locked
      ? `Locked. She sees a countdown until ${date.toLocaleDateString(undefined, { dateStyle: 'long' })}, at midnight server time. Use “Preview surprise” to see the full site.`
      : 'The lock date has passed, so the surprise is open.';
  } else {
    text = 'Unlocked. Anyone with the link can open the surprise right now. Turn on “Lock until the birthday” to keep it secret until the day.';
  }
  $('#lockCard').replaceChildren(
    lockIcon,
    el('div', {}, el('strong', {}, 'Surprise lock'), el('p', { class: 'muted', style: 'margin:4px 0 0' }, text)),
    el('a', { class: 'btn btn-ghost btn-sm', href: '#celebration' }, 'Change'),
  );
}

const frame = $('#previewFrame');
$('#loadPreview').addEventListener('click', () => {
  frame.src = `/?preview=1&t=${Date.now()}`;
  $('#previewEmpty').hidden = true;
  $('#loadPreview').textContent = 'Reload';
});
function refreshPreview() {
  if (frame.getAttribute('src')) frame.src = `/?preview=1&t=${Date.now()}`;
}

/* ---------- theme studio ---------- */

const themeForm = $('#themeForm');

function buildThemeControls() {
  const presetsEl = $('#presets');
  for (const [key, p] of Object.entries(PRESETS)) {
    const art = el('div', { class: 'preset-art', style: `background:${p.background}` },
      el('i', { style: `background:${p.primary}` }),
      el('i', { style: `background:${p.secondary}` }),
      el('i', { style: `background:${p.accent}` }),
      el('b', { style: `color:${p.text}` }, 'Aa'),
    );
    presetsEl.append(el('button', { class: 'preset', type: 'button', 'data-preset': key, onclick: () => applyPreset(key) },
      art,
      el('div', { class: 'preset-meta' }, el('strong', {}, p.name), el('span', {}, p.mood)),
      el('span', { class: 'tick', html: icon('check') }),
    ));
  }
  const labels = { background: 'Background', primary: 'Primary', secondary: 'Secondary', accent: 'Accent', text: 'Text' };
  for (const key of THEME_KEYS) {
    const input = el('input', { type: 'color', name: `theme.${key}` });
    const code = el('code', {});
    input.addEventListener('input', () => {
      code.textContent = input.value;
      themeForm['theme.preset'].value = matchPreset() || 'custom';
      syncThemeUi();
    });
    $('#colorInputs').append(el('label', { class: 'color-field' }, input, el('div', {}, el('strong', {}, labels[key]), code)));
  }
}

function applyPreset(key) {
  const p = PRESETS[key];
  for (const k of THEME_KEYS) themeForm[`theme.${k}`].value = p[k];
  themeForm['theme.preset'].value = key;
  themeForm.classList.add('is-dirty');
  syncThemeUi();
}

function matchPreset() {
  return Object.keys(PRESETS).find((key) => THEME_KEYS.every((k) => PRESETS[key][k] === themeForm[`theme.${k}`].value.toLowerCase()));
}

function syncThemeUi() {
  const active = themeForm['theme.preset'].value;
  $$('.preset').forEach((b) => b.classList.toggle('active', b.dataset.preset === active));
  for (const key of THEME_KEYS) {
    const input = themeForm[`theme.${key}`];
    input.closest('.color-field').querySelector('code').textContent = input.value;
  }
  updateThemePreview();
}

function updateThemePreview() {
  if (!state.data) return;
  const stage = $('.tp-stage');
  for (const k of THEME_KEYS) stage.style.setProperty(`--${k}`, themeForm[`theme.${k}`].value || state.data.settings.theme[k]);
  stage.style.setProperty('--tp-script', `'${state.data.settings.scriptFont}'`);
  $('#tpName').textContent = state.data.settings.herName || 'My Love';
}

/* ---------- music ---------- */

function renderMusic() {
  const box = $('#musicBox');
  const url = state.data.settings.music;
  const file = el('input', { type: 'file', accept: 'audio/*', hidden: true });
  file.addEventListener('change', async () => {
    if (!file.files.length) return;
    toast('Uploading song…');
    try {
      const [f] = await uploadFiles(file.files, 'audio');
      await saveMusic(f.url);
      toast('Song added.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  const pick = (label) => el('button', { class: 'btn btn-primary', type: 'button', onclick: () => file.click(), html: `${icon('upload')}<span>${label}</span>` });

  if (url) {
    box.replaceChildren(
      el('div', { class: 'track' },
        el('div', { class: 'track-art', html: '<i></i><i></i><i></i><i></i>' }),
        el('audio', { src: url, controls: true, preload: 'metadata' }),
      ),
      el('div', { class: 'row', style: 'display:flex;gap:10px;flex-wrap:wrap' },
        pick('Replace song'),
        el('button', {
          class: 'btn btn-ghost', type: 'button',
          onclick: async () => {
            if (!(await confirmDialog('Remove the song?', 'The surprise will play without background music.'))) return;
            try { await saveMusic(''); toast('Song removed.'); } catch (err) { toast(err.message, 'error'); }
          },
        }, 'Remove'),
        file,
      ),
    );
  } else {
    box.replaceChildren(
      el('div', { class: 'empty' },
        el('div', { class: 'art', html: icon('music') }),
        el('h3', {}, 'No song yet'),
        el('p', { class: 'muted' }, 'Pick “your song”. It fades in gently when the gift opens.'),
        pick('Upload a song'),
        file,
      ),
    );
  }
}

async function saveMusic(url) {
  const { settings } = await api('PUT', '/api/settings', { music: url });
  state.data.settings = settings;
  renderMusic();
  renderOverview();
  syncSoundUi();
}

/* ---------- sound effects ---------- */

const soundForm = $('#soundForm');
const fileName = (url) => decodeURIComponent(url.split('/').pop() || '');

function buildSoundControls() {
  const rows = $('#effectRows');
  for (const [key, fx] of Object.entries(EFFECTS)) {
    const base = `sounds.effects.${key}`;
    const file = el('input', { type: 'hidden', name: `${base}.file` });
    const picker = el('input', { type: 'file', accept: 'audio/*', hidden: true });
    const uploadBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: `${icon('upload')}<span>Custom</span>`, onclick: () => picker.click() });
    const resetBtn = el('button', { class: 'btn btn-text btn-sm', type: 'button', 'data-reset': '' }, 'Use built-in');

    picker.addEventListener('change', async () => {
      if (!picker.files.length) return;
      uploadBtn.classList.add('busy');
      try {
        const [f] = await uploadFiles(picker.files, 'audio');
        file.value = f.url;
        soundForm.classList.add('is-dirty');
        syncSoundUi();
        toast(`Custom ${fx.label.toLowerCase()} sound ready. Test it, then Save.`);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        uploadBtn.classList.remove('busy');
        picker.value = '';
      }
    });
    resetBtn.addEventListener('click', () => {
      file.value = '';
      soundForm.classList.add('is-dirty');
      syncSoundUi();
    });

    rows.append(el('div', { class: 'fx-row', 'data-fx': key },
      el('label', { class: 'toggle', title: `Turn ${fx.label.toLowerCase()} on or off` },
        el('input', { type: 'checkbox', name: `${base}.on`, 'aria-label': `${fx.label} on` }),
        el('span', { class: 'switch-track' }, el('span', { class: 'switch-thumb' })),
      ),
      el('div', { class: 'fx-info' },
        el('strong', {}, fx.label),
        el('span', { class: 'tiny muted' }, fx.hint),
        el('span', { class: 'fx-source' }, el('span', {})),
      ),
      el('div', { class: 'fx-volume' },
        el('input', { type: 'range', min: '0', max: '100', step: '5', name: `${base}.volume`, 'aria-label': `${fx.label} volume` }),
        el('output', { class: 'range-value' }),
      ),
      el('div', { class: 'fx-actions' },
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => testSound(key) }, 'Test'),
        uploadBtn,
        resetBtn,
        picker,
        file,
      ),
    ));
  }
  soundForm.addEventListener('input', syncSoundUi);
  $('#previewShow').addEventListener('click', previewShow);
}

// Reflect the form's current (possibly unsaved) values in the UI.
function syncSoundUi() {
  if (!state.data) return;
  for (const range of $$('input[type=range]', soundForm)) {
    range.parentElement.querySelector('output').textContent = `${range.value}%`;
  }
  const masterOn = soundForm['sounds.enabled'].checked;
  $('#effectRows').classList.toggle('dimmed', !masterOn);
  for (const row of $$('.fx-row', soundForm)) {
    const key = row.dataset.fx;
    const url = soundForm[`sounds.effects.${key}.file`].value;
    const source = $('.fx-source', row);
    source.classList.toggle('custom', Boolean(url));
    source.firstChild.textContent = url ? `Custom clip · ${fileName(url)}` : 'Built-in sound';
    $('[data-reset]', row).hidden = !url;
    row.classList.toggle('off', !soundForm[`sounds.effects.${key}.on`].checked);
  }
  $('#musicOnHint').textContent = state.data.settings.music
    ? 'Pause the song without deleting it.'
    : 'No song uploaded yet. Add one above first.';
}

// Tests use the form's current values, so you hear changes before saving.
function testSound(key) {
  sfx.configure(collectForm(soundForm).sounds);
  sfx.play(key, { force: true });
}

function previewShow() {
  const sounds = collectForm(soundForm).sounds;
  sfx.configure(sounds);
  if (!sounds.enabled) {
    toast('Sound effects are switched off, so she will hear no effects.', 'error');
    return;
  }
  sfx.unlock();
  const sequence = [['whoosh', 0], ['chime', 700], ['cannon', 1300], ['cannon', 1650], ['whistle', 2100], ['boom', 3000], ['whistle', 3300], ['boom', 4200], ['pop', 5000]];
  for (const [name, at] of sequence) setTimeout(() => sfx.play(name), at);
}

/* ---------- password ---------- */

$('#passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  $('#pwError').textContent = '';
  if (f.next.value !== f.confirm.value) { $('#pwError').textContent = 'The new passwords do not match.'; return; }
  try {
    const { token } = await api('POST', '/api/auth/password', { current: f.current.value, next: f.next.value });
    state.token = token;
    storage.set(token);
    state.data.mustChange = false;
    $('#pwBanner').hidden = true;
    renderOverview();
    f.reset();
    toast('Password updated. Other sessions were signed out.');
  } catch (err) {
    $('#pwError').textContent = err.message;
  }
});

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

buildNav();
buildThemeControls();
buildSoundControls();
if (state.token) {
  enterApp().catch(() => showLogin());
} else {
  showLogin();
}
