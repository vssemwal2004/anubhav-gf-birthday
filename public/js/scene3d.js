// Real-time 3D layer: star field, floating hearts, a gift box that opens,
// and glossy balloons that drift up after the reveal.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const rand = (a, b) => a + Math.random() * (b - a);
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutBack = (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function heartGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0.35);
  s.bezierCurveTo(0, 0.6, -0.45, 0.75, -0.7, 0.5);
  s.bezierCurveTo(-1.0, 0.2, -0.75, -0.25, 0, -0.75);
  s.bezierCurveTo(0.75, -0.25, 1.0, 0.2, 0.7, 0.5);
  s.bezierCurveTo(0.45, 0.75, 0, 0.6, 0, 0.35);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.28, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 6, curveSegments: 24,
  });
  geo.center();
  return geo;
}

export function createScene(canvas, theme, { reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
  camera.position.set(0, 0.3, 10);

  const colors = {};
  const setColors = (t) => {
    colors.primary = new THREE.Color(t.primary);
    colors.secondary = new THREE.Color(t.secondary);
    colors.accent = new THREE.Color(t.accent);
    colors.text = new THREE.Color(t.text);
  };
  setColors(theme);

  /* ---------- lights ---------- */
  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(4, 7, 6);
  scene.add(key);
  const rim = new THREE.PointLight(colors.primary, 40, 30);
  rim.position.set(-5, 2, -2);
  scene.add(rim);
  const fill = new THREE.PointLight(colors.secondary, 25, 30);
  fill.position.set(5, -2, 4);
  scene.add(fill);
  const flash = new THREE.PointLight(colors.accent, 0, 20);
  flash.position.set(0, 0.6, 1.5);
  scene.add(flash);

  const glowTex = glowTexture();

  /* ---------- star field ---------- */
  const starCount = reducedMotion ? 700 : 1800;
  const starGeo = new THREE.BufferGeometry();
  const pos = new Float32Array(starCount * 3);
  const col = new Float32Array(starCount * 3);
  const palette = () => [colors.primary, colors.secondary, colors.accent, new THREE.Color('#ffffff')];
  const paintStars = () => {
    const pal = palette();
    for (let i = 0; i < starCount; i++) {
      const c = pal[i % 4].clone().lerp(new THREE.Color('#ffffff'), 0.35);
      col.set([c.r, c.g, c.b], i * 3);
    }
    starGeo.attributes.color && (starGeo.attributes.color.needsUpdate = true);
  };
  for (let i = 0; i < starCount; i++) {
    const r = rand(18, 70);
    const th = rand(0, Math.PI * 2);
    const ph = Math.acos(rand(-1, 1));
    pos.set([r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph) - 20], i * 3);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  paintStars();
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    size: 0.35, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  scene.add(stars);

  // Near "dust" that drifts slowly for depth.
  const dustCount = reducedMotion ? 80 : 220;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) dustPos.set([rand(-12, 12), rand(-8, 8), rand(-6, 4)], i * 3);
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    size: 0.12, map: glowTex, color: colors.accent, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  scene.add(dust);

  /* ---------- floating hearts ---------- */
  const heartGeo = heartGeometry();
  const heartMats = [
    new THREE.MeshPhysicalMaterial({ color: colors.primary, roughness: 0.18, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 }),
    new THREE.MeshPhysicalMaterial({ color: colors.accent, roughness: 0.25, metalness: 0.85, clearcoat: 0.6 }),
  ];
  const hearts = [];
  const heartCount = reducedMotion ? 6 : 14;
  for (let i = 0; i < heartCount; i++) {
    const m = new THREE.Mesh(heartGeo, heartMats[i % 3 === 0 ? 1 : 0]);
    const side = i % 2 ? 1 : -1;
    m.position.set(side * rand(3.5, 8), rand(-4, 4), rand(-9, -1));
    m.scale.setScalar(rand(0.25, 0.55));
    m.userData = { speed: rand(0.3, 0.8), phase: rand(0, Math.PI * 2), baseY: m.position.y, spin: rand(0.2, 0.6) };
    hearts.push(m);
    scene.add(m);
  }

  /* ---------- gift box ---------- */
  const gift = new THREE.Group();
  const giftMat = new THREE.MeshPhysicalMaterial({ color: colors.primary, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15, sheen: 0.6, sheenColor: colors.secondary });
  const ribbonMat = new THREE.MeshPhysicalMaterial({ color: colors.accent, roughness: 0.22, metalness: 0.9, clearcoat: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2, 1.7, 2, 1, 1, 1), giftMat);
  gift.add(body);
  gift.add(new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.72, 2.02), ribbonMat));
  gift.add(new THREE.Mesh(new THREE.BoxGeometry(2.02, 1.72, 0.36), ribbonMat));

  const lid = new THREE.Group();
  lid.position.y = 0.85 + 0.22;
  lid.add(new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.44, 2.24), giftMat));
  lid.add(new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.46, 2.26), ribbonMat));
  lid.add(new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.46, 0.38), ribbonMat));
  const loopGeo = new THREE.TorusGeometry(0.36, 0.11, 20, 48);
  for (const dir of [-1, 1]) {
    const loop = new THREE.Mesh(loopGeo, ribbonMat);
    loop.position.set(dir * 0.34, 0.5, 0);
    loop.rotation.set(0, 0, dir * 0.6);
    loop.scale.set(1, 0.75, 1.4);
    lid.add(loop);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 24), ribbonMat);
  knot.position.y = 0.32;
  lid.add(knot);
  gift.add(lid);

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: colors.primary, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.set(7, 7, 1);
  halo.position.z = -1.2;
  gift.add(halo);

  // Magic orb hidden inside — rises out when the lid pops.
  const orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: colors.accent, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  orb.scale.set(0.5, 0.5, 1);
  gift.add(orb);

  gift.position.set(0, -0.6, 0);
  gift.rotation.set(0.32, -0.6, 0);
  scene.add(gift);

  /* ---------- burst particles ---------- */
  const burstCount = 600;
  const burstGeo = new THREE.BufferGeometry();
  const burstPos = new Float32Array(burstCount * 3);
  const burstCol = new Float32Array(burstCount * 3);
  const burstVel = [];
  burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPos, 3));
  burstGeo.setAttribute('color', new THREE.BufferAttribute(burstCol, 3));
  const burstMat = new THREE.PointsMaterial({ size: 0.22, map: glowTex, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const burst = new THREE.Points(burstGeo, burstMat);
  scene.add(burst);
  let burstAge = -1;

  function fireBurst(origin) {
    const pal = palette();
    for (let i = 0; i < burstCount; i++) {
      burstPos.set([origin.x, origin.y, origin.z], i * 3);
      const c = pal[i % 4];
      burstCol.set([c.r, c.g, c.b], i * 3);
      const dir = new THREE.Vector3(rand(-1, 1), rand(-0.6, 1.2), rand(-1, 1)).normalize().multiplyScalar(rand(2, 9));
      burstVel[i] = dir;
    }
    burstGeo.attributes.position.needsUpdate = true;
    burstGeo.attributes.color.needsUpdate = true;
    burstAge = 0;
  }

  /* ---------- balloons ---------- */
  const balloonGeo = new THREE.SphereGeometry(0.5, 40, 40);
  balloonGeo.scale(1, 1.2, 1);
  const knotGeo = new THREE.ConeGeometry(0.08, 0.14, 12);
  const stringMat = new THREE.LineBasicMaterial({ color: colors.text, transparent: true, opacity: 0.45 });
  const balloons = [];
  const MAX_BALLOONS = reducedMotion ? 20 : 60;

  function makeBalloon(color) {
    const g = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({
      color, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.55,
    });
    g.add(new THREE.Mesh(balloonGeo, mat));
    const k = new THREE.Mesh(knotGeo, mat);
    k.position.y = -0.64;
    k.rotation.x = Math.PI;
    g.add(k);
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      pts.push(new THREE.Vector3(Math.sin(t * 7) * 0.07, -0.7 - t * 1.7, Math.cos(t * 5) * 0.04));
    }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), stringMat));
    return g;
  }

  function releaseBalloons(n = 24) {
    const pal = palette().slice(0, 3);
    for (let i = 0; i < n && balloons.length < MAX_BALLOONS; i++) {
      const b = makeBalloon(pal[i % 3].clone().offsetHSL(rand(-0.03, 0.03), 0, rand(-0.05, 0.05)));
      b.position.set(rand(-9, 9), rand(-14, -6), rand(-10, 2));
      b.scale.setScalar(rand(0.7, 1.15));
      b.userData = { vy: rand(0.9, 1.7), phase: rand(0, Math.PI * 2), sway: rand(0.2, 0.5) };
      balloons.push(b);
      scene.add(b);
    }
  }

  /* ---------- tweens ---------- */
  const tweens = [];
  const tween = (duration, update, ease = (t) => t) =>
    new Promise((resolve) => tweens.push({ start: performance.now(), duration, update, ease, resolve }));

  /* ---------- interaction ---------- */
  const pointer = new THREE.Vector2(0, 0);
  const pointerTarget = new THREE.Vector2(0, 0);
  const raycaster = new THREE.Raycaster();
  let hoveringGift = false;
  let giftClickHandler = null;
  let giftState = 'idle'; // idle | shaking | opening | gone

  function ndc(e) {
    const r = canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  function hitsGift(v) {
    if (giftState === 'gone' || giftState === 'opening') return false;
    raycaster.setFromCamera(v, camera);
    return raycaster.intersectObject(gift, true).some((h) => h.object !== halo && h.object !== orb);
  }
  window.addEventListener('pointermove', (e) => {
    const v = ndc(e);
    pointerTarget.copy(v);
    hoveringGift = hitsGift(v);
    document.body.classList.toggle('gift-hover', hoveringGift);
  });
  window.addEventListener('click', (e) => {
    if (e.target.closest?.('button, a, input, textarea, .lightbox')) return;
    if (giftClickHandler && hitsGift(ndc(e))) giftClickHandler();
  });

  /* ---------- public actions ---------- */
  async function shakeGift() {
    if (giftState !== 'idle') return;
    giftState = 'shaking';
    const baseZ = gift.rotation.z;
    await tween(700, (t) => { gift.rotation.z = baseZ + Math.sin(t * Math.PI * 8) * 0.12 * (1 - t); });
    gift.rotation.z = baseZ;
    giftState = 'idle';
  }

  async function openGift() {
    if (giftState === 'opening' || giftState === 'gone') return;
    giftState = 'opening';
    const baseRot = gift.rotation.clone();
    // Anticipation: squash and wiggle.
    await tween(650, (t) => {
      gift.rotation.z = baseRot.z + Math.sin(t * Math.PI * 10) * 0.08 * t;
      const s = 1 - 0.08 * Math.sin(t * Math.PI);
      gift.scale.set(1 + (1 - s), s, 1 + (1 - s));
    });
    gift.scale.set(1, 1, 1);
    // Pop: lid flies away, orb rises, light flash, particle burst.
    const lidStart = lid.position.clone();
    tween(1600, (t) => {
      lid.position.set(lidStart.x + t * 3.5, lidStart.y + t * 4.5 - t * t * 2.2, lidStart.z + t * 2);
      lid.rotation.set(t * 2.4, t * 1.2, -t * 3.2);
    }, easeOutCubic);
    tween(1000, (t) => {
      orb.material.opacity = Math.min(1, t * 2);
      orb.position.y = t * 2.2;
      const s = 0.5 + t * 2.6;
      orb.scale.set(s, s, 1);
    }, easeOutCubic);
    tween(900, (t) => { flash.intensity = 120 * Math.sin(t * Math.PI); });
    const origin = new THREE.Vector3();
    gift.localToWorld(origin.set(0, 1.2, 0));
    fireBurst(origin);
    await new Promise((r) => setTimeout(r, 450));
    // Gift sinks and shrinks away while the orb blooms.
    tween(1300, (t) => {
      const s = 1 - easeInOutCubic(t);
      gift.scale.setScalar(Math.max(0.001, s));
      gift.position.y = -0.6 - t * 1.4;
      orb.material.opacity = 1 - t;
      halo.material.opacity = 0.55 * (1 - t);
    }).then(() => { gift.visible = false; giftState = 'gone'; });
    return new Promise((r) => setTimeout(r, 350));
  }

  function resetGift() {
    gift.visible = true;
    gift.scale.set(0.001, 0.001, 0.001);
    gift.position.set(0, -0.6, 0);
    gift.rotation.set(0.32, -0.6, 0);
    lid.position.set(0, 1.07, 0);
    lid.rotation.set(0, 0, 0);
    orb.material.opacity = 0;
    orb.position.set(0, 0, 0);
    halo.material.opacity = 0.55;
    giftState = 'idle';
    tween(900, (t) => gift.scale.setScalar(Math.max(0.001, t)), easeOutBack);
  }

  function setTheme(t) {
    setColors(t);
    giftMat.color.copy(colors.primary);
    giftMat.sheenColor.copy(colors.secondary);
    ribbonMat.color.copy(colors.accent);
    heartMats[0].color.copy(colors.primary);
    heartMats[1].color.copy(colors.accent);
    halo.material.color.copy(colors.primary);
    orb.material.color.copy(colors.accent);
    dustMat.color.copy(colors.accent);
    stringMat.color.copy(colors.text);
    rim.color.copy(colors.primary);
    fill.color.copy(colors.secondary);
    flash.color.copy(colors.accent);
    paintStars();
  }

  /* ---------- resize + loop ---------- */
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Pull the camera back on narrow screens so the gift stays framed.
    camera.position.z = w < h ? 13.5 : 10;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  let scrollProgress = 0;
  const setScroll = (p) => { scrollProgress = p; };

  let elapsed = 0;
  let lastFrame = performance.now();
  renderer.setAnimationLoop(() => {
    const nowMs = performance.now();
    const dt = Math.min((nowMs - lastFrame) / 1000, 0.05);
    lastFrame = nowMs;
    elapsed += dt;

    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const t = Math.min(1, (nowMs - tw.start) / tw.duration);
      tw.update(tw.ease(t));
      if (t >= 1) { tweens.splice(i, 1); tw.resolve(); }
    }

    pointer.lerp(pointerTarget, 0.05);
    camera.position.x = pointer.x * 0.8;
    camera.position.y = 0.3 + pointer.y * 0.5 - scrollProgress * 1.5;
    camera.lookAt(0, -scrollProgress * 1.5, 0);

    stars.rotation.y = elapsed * 0.012 + scrollProgress * 0.6;
    stars.rotation.x = Math.sin(elapsed * 0.05) * 0.05;
    dust.rotation.y = -elapsed * 0.03;
    dust.position.y = Math.sin(elapsed * 0.3) * 0.3;

    if (giftState === 'idle' || giftState === 'shaking') {
      gift.rotation.y += dt * (hoveringGift ? 0.9 : 0.35);
      gift.position.y = -0.6 + Math.sin(elapsed * 1.6) * 0.12;
      const target = hoveringGift ? 1.08 : 1;
      gift.scale.lerp(new THREE.Vector3(target, target, target), 0.1);
      halo.material.opacity = 0.45 + Math.sin(elapsed * 2) * 0.1;
    }

    for (const h of hearts) {
      const d = h.userData;
      h.position.y = d.baseY + Math.sin(elapsed * d.speed + d.phase) * 0.6;
      h.rotation.y = elapsed * d.spin + d.phase;
      h.rotation.z = Math.sin(elapsed * 0.5 + d.phase) * 0.2;
    }

    for (let i = balloons.length - 1; i >= 0; i--) {
      const b = balloons[i];
      const d = b.userData;
      b.position.y += d.vy * dt;
      b.position.x += Math.sin(elapsed * 0.8 + d.phase) * d.sway * dt;
      b.rotation.z = Math.sin(elapsed * 0.9 + d.phase) * 0.12;
      if (b.position.y > 12) {
        scene.remove(b);
        b.children[0].material.dispose();
        b.children[2].geometry.dispose();
        balloons.splice(i, 1);
      }
    }

    if (burstAge >= 0) {
      burstAge += dt;
      const life = 2.2;
      for (let i = 0; i < burstCount; i++) {
        const v = burstVel[i];
        v.y -= 3.2 * dt;
        v.multiplyScalar(0.985);
        burstPos[i * 3] += v.x * dt;
        burstPos[i * 3 + 1] += v.y * dt;
        burstPos[i * 3 + 2] += v.z * dt;
      }
      burstGeo.attributes.position.needsUpdate = true;
      burstMat.opacity = Math.max(0, 1 - burstAge / life);
      if (burstAge > life) burstAge = -1;
    }

    renderer.render(scene, camera);
  });

  return {
    openGift,
    shakeGift,
    resetGift,
    releaseBalloons,
    setTheme,
    setScroll,
    onGiftClick: (fn) => { giftClickHandler = fn; },
  };
}
