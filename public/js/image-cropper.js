// Reusable image cropper, in the style of Instagram / WhatsApp profile photos:
// the crop frame stays fixed and the photo moves and zooms underneath it.
// Built on Cropper.js v1 (loaded lazily the first time a cropper opens).
//
//   const result = await openImageCropper(file, {
//     aspectRatio: 1, shape: 'round', outputWidth: 512,
//     onSave: async (croppedFile) => upload(croppedFile),   // may throw → error shown, modal stays open
//   });
//   // result = whatever onSave returned, or null if the user cancelled.

const CROPPER_JS = '/vendor/cropper/cropper.esm.js';
const STYLESHEETS = ['/vendor/cropper/cropper.min.css', '/css/image-cropper.css'];

export const CROPPABLE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const CROPPABLE_EXT = /\.(jpe?g|png|webp)$/i;

const DEFAULTS = {
  aspectRatio: 1, // width / height of the crop frame
  shape: 'round', // 'round' (circle / ellipse overlay) or 'rect'
  outputWidth: 512, // final image width in px; height follows the aspect ratio
  outputType: 'auto', // 'auto' | 'image/jpeg' | 'image/png' | 'image/webp'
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
      : `“${name}” is not supported. Please choose a JPG, PNG or WEBP image.`);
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
  if (scale === 1) return { url, sourceType };

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.src = '';
  const workingType = sourceType === 'image/jpeg' ? 'image/jpeg' : pickOutputType('auto', sourceType);
  const blob = await toBlob(canvas, workingType, 0.95);
  freeCanvas(canvas);
  if (typeof source !== 'string') {
    URL.revokeObjectURL(url);
    urls.delete(url);
  }
  const working = URL.createObjectURL(blob);
  urls.add(working);
  return { url: working, sourceType };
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
      <div class="ic-zoom">
        <button type="button" class="ic-icon-btn" data-ic="zoom-out" aria-label="Zoom out">${svg('minus')}</button>
        <input type="range" class="ic-range" min="0" max="1000" step="1" value="0" aria-label="Zoom" />
        <button type="button" class="ic-icon-btn" data-ic="zoom-in" aria-label="Zoom in">${svg('plus')}</button>
      </div>
      <p class="ic-error" role="alert"></p>
      <footer class="ic-foot">
        <button type="button" class="ic-btn ic-btn-ghost" data-ic="reset">${svg('reset')}<span>Reset</span></button>
        <span class="ic-spacer"></span>
        <button type="button" class="ic-btn ic-btn-text" data-ic="cancel">Cancel</button>
        <button type="button" class="ic-btn ic-btn-primary" data-ic="save"><span class="ic-spinner sm"></span><span class="ic-save-label"></span></button>
      </footer>
    </div>`;
  dialog.querySelector('#ic-title').textContent = opts.title;
  dialog.querySelector('.ic-hint').textContent = opts.hint;
  dialog.querySelector('.ic-save-label').textContent = opts.saveLabel;
  const stage = dialog.querySelector('.ic-stage');
  stage.classList.add(opts.shape === 'rect' ? 'is-rect' : 'is-round');
  stage.style.setProperty('--ic-aspect', String(opts.aspectRatio));
  return dialog;
}

let openCount = 0;

/**
 * Open the cropper for a File/Blob or an image URL.
 * Resolves with onSave's return value, or null if cancelled.
 * Rejects only if the image cannot be loaded at all.
 */
export async function openImageCropper(source, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  if (!(opts.aspectRatio > 0)) throw new Error('aspectRatio must be a positive number.');
  if (source instanceof Blob) validateImageFile(source, opts);
  if (openCount > 0) return null; // one cropper at a time
  openCount += 1;

  const urls = new Set();
  const opener = document.activeElement; // focus returns here when the cropper closes
  const dialog = buildDialog(opts);
  const q = (sel) => dialog.querySelector(sel);
  const stage = q('.ic-stage');
  const range = q('.ic-range');
  const errorEl = q('.ic-error');
  const saveBtn = q('[data-ic="save"]');
  const controls = [...dialog.querySelectorAll('button, input')];
  document.body.append(dialog);

  let cropper = null;
  let minRatio = 1;
  let maxRatio = 1;
  let saving = false;
  let sourceType = '';
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });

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
    q('.ic-img').removeAttribute('src');
    window.removeEventListener('resize', onResize);
    openCount -= 1;
  };

  let closed = false;
  const close = (result) => {
    if (closed) return;
    closed = true;
    // Release focus before the dialog closes, and detach it a frame later:
    // removing a just-closed modal in the same task can leave Chrome's text
    // input pointing at nothing, so the next keystrokes would be lost.
    if (dialog.contains(document.activeElement)) document.activeElement.blur();
    if (dialog.open) dialog.close();
    cleanup();
    requestAnimationFrame(() => {
      dialog.remove();
      if (opener?.isConnected && opener !== document.body && typeof opener.focus === 'function') {
        opener.focus({ preventScroll: true });
      }
    });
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
      const before = minRatio;
      measureLimits();
      if (currentRatio() < minRatio || before !== minRatio) syncSlider();
    }, 150);
  }
  function measureLimits() {
    const box = cropper.getContainerData();
    const img = cropper.getImageData();
    // "Fill the frame" = cover: the smallest zoom that leaves no empty space.
    minRatio = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
    maxRatio = minRatio * opts.maxZoom;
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
    } else if (!cropper) {
      // ignore controls until ready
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

  async function save() {
    if (saving) return;
    saving = true;
    showError('');
    saveBtn.classList.add('is-loading');
    setBusy(true);
    let canvas = null;
    try {
      const type = pickOutputType(opts.outputType, sourceType);
      const width = Math.round(opts.outputWidth);
      const height = Math.round(opts.outputWidth / opts.aspectRatio);
      canvas = cropper.getCroppedCanvas({
        width,
        height,
        imageSmoothingEnabled: true,
        imageSmoothingQuality: 'high',
        fillColor: type === 'image/jpeg' ? '#ffffff' : 'transparent',
      });
      if (!canvas) throw new Error('Could not create the cropped image.');
      const blob = await toBlob(canvas, type, opts.quality);
      const ext = EXT[blob.type] || 'png';
      const file = new File([blob], `photo-${Date.now().toString(36)}.${ext}`, { type: blob.type });
      const result = opts.onSave ? await opts.onSave(file) : file;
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
    const [Cropper, prepared] = loaded;
    sourceType = prepared.sourceType;
    const img = q('.ic-img');
    img.src = prepared.url; // Cropper.js reads the src when constructed
    const ready = new Promise((resolve) => {
      cropper = new Cropper(img, {
        viewMode: 3, // the photo always covers the whole frame → no empty space
        dragMode: 'move',
        aspectRatio: opts.aspectRatio,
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
        minContainerWidth: 160,
        minContainerHeight: 160,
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
    await Promise.race([ready, done]);
    if (closed) return done;
    measureLimits();
    syncSlider();
    window.addEventListener('resize', onResize);
    stage.classList.add('is-ready');
    setBusy(false);
    stage.focus({ preventScroll: true });
  } catch (err) {
    const cancelled = closed;
    close(null);
    if (!cancelled) throw err;
  }
  return done;
}
