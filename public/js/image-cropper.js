// Reusable image cropper, in the style of Instagram / WhatsApp:
// the crop frame stays fixed and the photo moves and zooms underneath it.
// Built on Cropper.js v1 (loaded lazily the first time a cropper opens).
//
//   const result = await openImageCropper(file, {
//     frames: [FRAMES.circle, FRAMES.square],   // shape picker (omit for a single frame)
//     frame: 'circle',                           // initially selected frame id
//     outputSize: 512,                           // long edge of the result in px
//     onSave: async (croppedFile, { frame }) => upload(croppedFile), // may throw → error shown, modal stays open
//   });
//   // result = whatever onSave returned, null if cancelled, or CROP_SKIPPED.

const CROPPER_JS = '/vendor/cropper/cropper.esm.js';
const STYLESHEETS = ['/vendor/cropper/cropper.min.css', '/css/image-cropper.css'];

export const CROPPABLE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const CROPPABLE_EXT = /\.(jpe?g|png|webp|avif)$/i;

/** Returned when the user presses "Skip" (only offered with `allowSkip`). */
export const CROP_SKIPPED = Symbol('crop-skipped');

/**
 * Ready-made crop frames. `aspectRatio` is width / height, or 'original'
 * to keep the photo's own proportions. `shape` is the overlay style.
 */
export const FRAMES = Object.freeze({
  circle: { id: 'circle', label: 'Circle', ratio: '1:1', aspectRatio: 1, shape: 'round' },
  square: { id: 'square', label: 'Square', ratio: '1:1', aspectRatio: 1, shape: 'rect' },
  landscape: { id: 'landscape', label: 'Landscape', ratio: '16:10', aspectRatio: 16 / 10, shape: 'rect' },
  landscape43: { id: 'landscape43', label: 'Landscape', ratio: '4:3', aspectRatio: 4 / 3, shape: 'rect' },
  portrait: { id: 'portrait', label: 'Portrait', ratio: '4:5', aspectRatio: 4 / 5, shape: 'rect' },
  portrait34: { id: 'portrait34', label: 'Portrait', ratio: '3:4', aspectRatio: 3 / 4, shape: 'rect' },
  original: { id: 'original', label: 'Original', ratio: 'Full photo', aspectRatio: 'original', shape: 'rect' },
});

const DEFAULTS = {
  frames: null, // array of frames; a picker is shown when there are 2+
  frame: null, // id of the frame selected at open
  aspectRatio: 1, // used when `frames` is not given
  shape: 'round', // used when `frames` is not given: 'round' or 'rect'
  outputSize: 512, // long edge of the result in px (the other edge follows the frame)
  outputType: 'auto', // 'auto' | 'image/jpeg' | 'image/png' | 'image/webp'
  allowSkip: false, // show a "Skip" button (for batches); resolves CROP_SKIPPED
  skipLabel: 'Skip',
  quality: 0.92, // JPEG / WebP quality
  maxZoom: 5, // how far past "fill the frame" the user may zoom in
  maxFileSize: 25 * 1024 * 1024,
  minDimension: 64, // smallest accepted source width/height in px
  maxWorkingSize: 3072, // larger photos are downscaled first to save memory
  title: 'Adjust photo',
  hint: 'Drag to reposition · scroll or pinch to zoom',
  saveLabel: 'Crop & save',
  onSave: null,
};

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

/** Throws an Error with a user-friendly message if the file cannot be cropped. */
export function validateImageFile(file, options = {}) {
  const { maxFileSize } = { ...DEFAULTS, ...options };
  if (!(file instanceof Blob)) throw new Error('No image selected.');
  const name = file.name || 'This file';
  const typeOk = CROPPABLE_TYPES.includes(file.type) || (!file.type && CROPPABLE_EXT.test(name));
  if (!typeOk) {
    const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(name);
    throw new Error(heic
      ? `“${name}” is a HEIC photo. Please export it as JPG or PNG first.`
      : `“${name}” is not supported. Please choose a JPG, PNG, WEBP or AVIF image.`);
  }
  if (file.size === 0) throw new Error(`“${name}” is empty.`);
  if (file.size > maxFileSize) {
    throw new Error(`“${name}” is larger than ${Math.round(maxFileSize / 1024 / 1024)} MB.`);
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

let assetsPromise = null;
function loadAssets() {
  if (!assetsPromise) {
    const css = STYLESHEETS.map((href) => new Promise((resolve, reject) => {
      if (document.querySelector(`link[data-cropper-css="${href}"]`)) return resolve();
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.dataset.cropperCss = href;
      link.onload = resolve;
      link.onerror = () => reject(new Error('Could not load the cropper styles.'));
      document.head.append(link);
    }));
    assetsPromise = Promise.all([import(CROPPER_JS), ...css])
      .then(([mod]) => mod.default)
      .catch((err) => {
        assetsPromise = null; // allow a retry next time
        throw err;
      });
  }
  return assetsPromise;
}

function loadImage(src, crossOrigin) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image could not be read. It may be damaged or in an unsupported format.'));
    img.src = src;
  });
}

const canEncode = (() => {
  const cache = {};
  return (type) => {
    if (!(type in cache)) {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      cache[type] = c.toDataURL(type).startsWith(`data:${type}`);
    }
    return cache[type];
  };
})();

// JPEG stays JPEG; PNG / WebP may carry transparency, so keep an alpha format.
function pickOutputType(requested, sourceType) {
  if (requested && requested !== 'auto') return canEncode(requested) ? requested : 'image/png';
  if (sourceType === 'image/jpeg') return 'image/jpeg';
  return canEncode('image/webp') ? 'image/webp' : 'image/png';
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the cropped image.'))), type, quality);
  });
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function freeCanvas(canvas) {
  // Releases the backing store right away (notably on iOS Safari).
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Decode the source into a URL Cropper.js can use.
 * Browsers apply EXIF orientation when rendering and drawing <img>, so the
 * pixels we work with are already upright. Very large photos are downscaled
 * so Cropper's internal image copies stay light on memory.
 */
async function prepareSource(source, opts, urls) {
  let url;
  let sourceType = '';
  if (typeof source === 'string') {
    url = source;
    sourceType = /\.jpe?g(\?|$)/i.test(source) ? 'image/jpeg' : '';
  } else {
    url = URL.createObjectURL(source);
    urls.add(url);
    sourceType = source.type || (/\.jpe?g$/i.test(source.name || '') ? 'image/jpeg' : '');
  }
  const crossOrigin = typeof source === 'string' && new URL(source, location.href).origin !== location.origin;
  const img = await loadImage(url, crossOrigin);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (Math.min(w, h) < opts.minDimension) {
    throw new Error(`This image is too small (${w}×${h}). Please use one at least ${opts.minDimension}×${opts.minDimension} pixels.`);
  }

  const scale = Math.min(1, opts.maxWorkingSize / Math.max(w, h));
  if (scale === 1) return { url, sourceType, width: w, height: h };

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.src = '';
  const { width, height } = canvas;
  const workingType = sourceType === 'image/jpeg' ? 'image/jpeg' : pickOutputType('auto', sourceType);
  const blob = await toBlob(canvas, workingType, 0.95);
  freeCanvas(canvas);
  if (typeof source !== 'string') {
    URL.revokeObjectURL(url);
    urls.delete(url);
  }
  const working = URL.createObjectURL(blob);
  urls.add(working);
  return { url: working, sourceType, width, height };
}

/* ------------------------------------------------------------------ */
/* Dialog                                                              */
/* ------------------------------------------------------------------ */

const ICON = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.7"/><path d="M4 4v4.7h4.7"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;

function buildDialog(opts) {
  const dialog = document.createElement('dialog');
  dialog.className = 'ic-dialog';
  dialog.setAttribute('aria-labelledby', 'ic-title');
  // Static markup only — every dynamic string below is set with textContent.
  dialog.innerHTML = `
    <div class="ic-panel">
      <header class="ic-head">
        <div>
          <h2 id="ic-title"></h2>
          <p class="ic-hint"></p>
        </div>
        <button type="button" class="ic-icon-btn" data-ic="cancel" aria-label="Cancel">${svg('close')}</button>
      </header>
      <div class="ic-stage-wrap">
        <div class="ic-stage" tabindex="0" aria-label="Crop area. Use arrow keys to move and plus or minus to zoom.">
          <img class="ic-img" alt="" />
          <div class="ic-grid" aria-hidden="true"></div>
          <div class="ic-mask" aria-hidden="true"></div>
          <div class="ic-loading" role="status"><span class="ic-spinner"></span><span>Preparing photo…</span></div>
        </div>
      </div>
      <div class="ic-frames" role="radiogroup" aria-label="Crop shape" hidden></div>
      <div class="ic-zoom">
        <button type="button" class="ic-icon-btn" data-ic="zoom-out" aria-label="Zoom out">${svg('minus')}</button>
        <input type="range" class="ic-range" min="0" max="1000" step="1" value="0" aria-label="Zoom" />
        <button type="button" class="ic-icon-btn" data-ic="zoom-in" aria-label="Zoom in">${svg('plus')}</button>
      </div>
      <p class="ic-error" role="alert"></p>
      <footer class="ic-foot">
        <button type="button" class="ic-btn ic-btn-ghost" data-ic="reset">${svg('reset')}<span>Reset</span></button>
        <span class="ic-spacer"></span>
        <button type="button" class="ic-btn ic-btn-text" data-ic="skip" hidden></button>
        <button type="button" class="ic-btn ic-btn-text" data-ic="cancel">Cancel</button>
        <button type="button" class="ic-btn ic-btn-primary" data-ic="save"><span class="ic-spinner sm"></span><span class="ic-save-label"></span></button>
      </footer>
    </div>`;
  dialog.querySelector('#ic-title').textContent = opts.title;
  dialog.querySelector('.ic-hint').textContent = opts.hint;
  dialog.querySelector('.ic-save-label').textContent = opts.saveLabel;
  if (opts.allowSkip) {
    const skip = dialog.querySelector('[data-ic="skip"]');
    skip.textContent = opts.skipLabel;
    skip.hidden = false;
  }
  // Shape picker: only when there is a real choice.
  if (opts.frames.length > 1) {
    const picker = dialog.querySelector('.ic-frames');
    for (const f of opts.frames) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ic-frame';
      btn.dataset.ic = 'frame';
      btn.dataset.frame = f.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      const icon = document.createElement('span');
      icon.className = `ic-frame-icon is-${f.aspectRatio === 'original' ? 'original' : f.shape}`;
      icon.style.setProperty('--ic-icon-aspect', String(f.aspectRatio === 'original' ? 1.35 : f.aspectRatio));
      const text = document.createElement('span');
      text.className = 'ic-frame-text';
      const label = document.createElement('strong');
      label.textContent = f.label;
      const ratio = document.createElement('small');
      ratio.textContent = f.ratio || '';
      text.append(label, ratio);
      btn.append(icon, text);
      picker.append(btn);
    }
    picker.hidden = false;
  }
  return dialog;
}

// Accept `frames` or the simple aspectRatio/shape form, and legacy `outputWidth`.
function normalizeOptions(options) {
  const opts = { ...DEFAULTS, ...options };
  if (options.outputSize == null && options.outputWidth != null) opts.outputSize = options.outputWidth;
  if (!Array.isArray(opts.frames) || opts.frames.length === 0) {
    if (!(opts.aspectRatio > 0)) throw new Error('aspectRatio must be a positive number.');
    opts.frames = [{ id: 'custom', label: 'Crop', aspectRatio: opts.aspectRatio, shape: opts.shape === 'rect' ? 'rect' : 'round' }];
  }
  for (const f of opts.frames) {
    if (!f?.id || !(f.aspectRatio === 'original' || f.aspectRatio > 0)) throw new Error('Each frame needs an id and an aspectRatio.');
  }
  return opts;
}

let openCount = 0;

/**
 * Open the cropper for a File/Blob or an image URL.
 * Resolves with onSave's return value, null if cancelled, or CROP_SKIPPED.
 * Rejects only if the image cannot be loaded at all.
 */
export async function openImageCropper(source, options = {}) {
  const opts = normalizeOptions(options);
  if (source instanceof Blob) validateImageFile(source, opts);
  if (openCount > 0) return null; // one cropper at a time
  openCount += 1;

  const urls = new Set();
  const opener = document.activeElement; // focus returns here when the cropper closes
  const dialog = buildDialog(opts);
  const q = (sel) => dialog.querySelector(sel);
  const stage = q('.ic-stage');
  const img = q('.ic-img');
  const range = q('.ic-range');
  const errorEl = q('.ic-error');
  const saveBtn = q('[data-ic="save"]');
  const controls = [...dialog.querySelectorAll('button, input')];
  document.body.append(dialog);

  let Cropper = null;
  let cropper = null;
  let prepared = null; // { url, sourceType, width, height }
  let frame = opts.frames.find((f) => f.id === opts.frame) || opts.frames[0];
  let minRatio = 1;
  let maxRatio = 1;
  let saving = false;
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });

  const aspectOf = (f) => (f.aspectRatio === 'original' ? prepared.width / prepared.height : f.aspectRatio);

  const setBusy = (busy, { keepCancel = false } = {}) => {
    controls.forEach((c) => {
      if (keepCancel && c.dataset.ic === 'cancel') return;
      c.disabled = busy;
    });
    if (cropper) busy ? cropper.disable() : cropper.enable();
  };
  const showError = (msg) => { errorEl.textContent = msg || ''; };

  const cleanup = () => {
    cropper?.destroy();
    cropper = null;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls.clear();
    img.removeAttribute('src');
    window.removeEventListener('resize', onResize);
    openCount -= 1;
  };

  let closed = false;
  const close = (result) => {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    cleanup();
    dialog.remove();
    // Return focus to whatever opened the cropper. Chrome restores focus after a
    // modal closes from a click but not keyboard input (typing would be lost),
    // so explicitly re-focus: blur() + focus() re-attaches the keyboard.
    const target = opener?.isConnected && opener !== document.body && typeof opener.focus === 'function'
      ? opener
      : document.activeElement;
    if (target && target !== document.body) {
      target.blur();
      target.focus({ preventScroll: true });
    }
    finish(result);
  };

  // ---------- zoom helpers ----------
  const currentRatio = () => {
    const c = cropper.getCanvasData();
    return c.width / c.naturalWidth;
  };
  const toSlider = (ratio) => (maxRatio <= minRatio ? 0
    : Math.round((1000 * Math.log(ratio / minRatio)) / Math.log(maxRatio / minRatio)));
  const fromSlider = (v) => minRatio * (maxRatio / minRatio) ** (v / 1000);
  const syncSlider = () => {
    if (!cropper) return;
    range.value = String(Math.max(0, Math.min(1000, toSlider(currentRatio()))));
    range.style.setProperty('--ic-fill', `${range.value / 10}%`);
  };
  // Zoom around the middle of the frame (not the middle of the photo).
  const zoomTo = (ratio) => {
    const box = cropper.getContainerData();
    cropper.zoomTo(Math.max(minRatio, Math.min(maxRatio, ratio)), { x: box.width / 2, y: box.height / 2 });
  };
  const zoomStep = (dir) => zoomTo(fromSlider(Math.max(0, Math.min(1000, Number(range.value) + dir * 125))));

  // Re-measure the zoom limits when the frame changes size.
  let resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!cropper) return;
      measureLimits();
      syncSlider();
    }, 150);
  }
  function measureLimits() {
    const box = cropper.getContainerData();
    const data = cropper.getImageData();
    // "Fill the frame" = cover: the smallest zoom that leaves no empty space.
    minRatio = Math.max(box.width / data.naturalWidth, box.height / data.naturalHeight);
    maxRatio = minRatio * opts.maxZoom;
  }

  // ---------- frames ----------
  function paintFrame() {
    stage.classList.toggle('is-round', frame.shape === 'round');
    stage.classList.toggle('is-rect', frame.shape !== 'round');
    stage.style.setProperty('--ic-aspect', String(aspectOf(frame)));
    dialog.querySelectorAll('[data-frame]').forEach((b) => {
      const on = b.dataset.frame === frame.id;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }

  // (Re)build Cropper.js for the current frame. The stage has already been
  // resized by paintFrame(), so Cropper measures the new container.
  function buildCropper() {
    return new Promise((resolve) => {
      cropper = new Cropper(img, {
        viewMode: 3, // the photo always covers the whole frame → no empty space
        dragMode: 'move',
        aspectRatio: aspectOf(frame),
        autoCropArea: 1,
        cropBoxMovable: false,
        cropBoxResizable: false,
        toggleDragModeOnDblclick: false,
        guides: false,
        center: false,
        highlight: false,
        background: false,
        modal: false,
        rotatable: false,
        scalable: false,
        checkOrientation: false, // the browser already applied EXIF orientation
        responsive: true,
        restore: true,
        zoomOnWheel: true,
        wheelZoomRatio: 0.08,
        zoomOnTouch: true,
        minContainerWidth: 120,
        minContainerHeight: 120,
        ready: resolve,
        zoom(e) {
          // Cap zoom-in; zoom-out is already capped by viewMode 3.
          if (e.detail.ratio > maxRatio && e.detail.ratio > e.detail.oldRatio) e.preventDefault();
        },
        crop: syncSlider,
        cropstart: () => stage.classList.add('is-moving'),
        cropend: () => stage.classList.remove('is-moving'),
      });
    });
  }

  async function switchFrame(id) {
    const next = opts.frames.find((f) => f.id === id);
    if (!next || next === frame || saving) return;
    frame = next;
    showError('');
    stage.classList.remove('is-ready');
    setBusy(true, { keepCancel: true });
    cropper?.destroy();
    cropper = null;
    paintFrame();
    await Promise.race([buildCropper(), done]);
    if (closed) return;
    measureLimits();
    syncSlider();
    stage.classList.add('is-ready');
    setBusy(false);
    dialog.querySelector(`[data-frame="${frame.id}"]`)?.focus({ preventScroll: true, focusVisible: false });
  }

  // ---------- events ----------
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault(); // we close ourselves so cleanup always runs
    if (!saving) close(null);
  });
  dialog.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-ic]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.ic;
    if (action === 'cancel') {
      if (!saving) close(null);
    } else if (action === 'skip') {
      if (!saving) close(CROP_SKIPPED);
    } else if (!cropper) {
      // ignore controls until ready
    } else if (action === 'frame') {
      await switchFrame(btn.dataset.frame);
    } else if (action === 'zoom-in') {
      zoomStep(1);
    } else if (action === 'zoom-out') {
      zoomStep(-1);
    } else if (action === 'reset') {
      cropper.reset();
      syncSlider();
      showError('');
    } else if (action === 'save') {
      await save();
    }
  });
  // Arrow keys move between shapes inside the picker (radio-group behaviour).
  q('.ic-frames').addEventListener('keydown', (e) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys) || !cropper) return;
    e.preventDefault();
    const i = opts.frames.indexOf(frame);
    const next = opts.frames[(i + keys[e.key] + opts.frames.length) % opts.frames.length];
    switchFrame(next.id);
  });
  range.addEventListener('input', () => {
    if (cropper) zoomTo(fromSlider(Number(range.value)));
    range.style.setProperty('--ic-fill', `${range.value / 10}%`);
  });
  stage.addEventListener('keydown', (e) => {
    if (!cropper || saving) return;
    const step = e.shiftKey ? 1 : 10;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      cropper.move(...moves[e.key]);
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomStep(1);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomStep(-1);
    }
  });

  function outputSize() {
    const aspect = aspectOf(frame);
    // "Original" never upscales; fixed frames always produce the full size.
    const long = frame.aspectRatio === 'original'
      ? Math.min(opts.outputSize, Math.max(prepared.width, prepared.height))
      : opts.outputSize;
    return aspect >= 1
      ? { width: Math.round(long), height: Math.round(long / aspect) }
      : { width: Math.round(long * aspect), height: Math.round(long) };
  }

  async function save() {
    if (saving) return;
    saving = true;
    showError('');
    saveBtn.classList.add('is-loading');
    setBusy(true);
    let canvas = null;
    try {
      const type = pickOutputType(opts.outputType, prepared.sourceType);
      canvas = cropper.getCroppedCanvas({
        ...outputSize(),
        imageSmoothingEnabled: true,
        imageSmoothingQuality: 'high',
        fillColor: type === 'image/jpeg' ? '#ffffff' : 'transparent',
      });
      if (!canvas) throw new Error('Could not create the cropped image.');
      const blob = await toBlob(canvas, type, opts.quality);
      const ext = EXT[blob.type] || 'png';
      const file = new File([blob], `photo-${Date.now().toString(36)}.${ext}`, { type: blob.type });
      const info = { frame, width: canvas.width, height: canvas.height };
      const result = opts.onSave ? await opts.onSave(file, info) : file;
      saving = false;
      close(result);
    } catch (err) {
      // Keep the modal (and the user's crop) so they can retry.
      saving = false;
      saveBtn.classList.remove('is-loading');
      setBusy(false);
      showError(err?.message ? `Could not save: ${err.message}` : 'Could not save the photo. Please try again.');
    } finally {
      if (canvas) freeCanvas(canvas);
    }
  }

  // ---------- open ----------
  dialog.showModal();
  setBusy(true, { keepCancel: true });
  try {
    // Every wait is raced against `done`, so cancelling mid-load returns at once.
    const prep = prepareSource(source, opts, urls);
    // If cancelled mid-decode, free any object URL created after cleanup ran.
    prep.finally(() => {
      if (!closed) return;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    }).catch(() => {});
    const loaded = await Promise.race([Promise.all([loadAssets(), prep]), done]);
    if (closed) return done;
    [Cropper, prepared] = loaded;
    paintFrame();
    img.src = prepared.url; // Cropper.js reads the src when constructed
    await Promise.race([buildCropper(), done]);
    if (closed) return done;
    measureLimits();
    syncSlider();
    window.addEventListener('resize', onResize);
    stage.classList.add('is-ready');
    setBusy(false);
    // Keyboard users can move/zoom right away; no focus ring for mouse/touch opens.
    stage.focus({ preventScroll: true, focusVisible: false });
  } catch (err) {
    const cancelled = closed;
    close(null);
    if (!cancelled) throw err;
  }
  return done;
}
