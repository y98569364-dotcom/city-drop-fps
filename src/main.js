// CITY DROP: OUTBREAK — Three.js FPS.
// Parachute into a dusk city plaza, hold it against 3 creature waves.
// 100% offline: every texture/audio path is a relative local asset.

import * as THREE from 'three';
import {
  WORLD, ROADS, SIDEWALKS, PLAZA, BUILDINGS, PROPS, PROP_SIZES, TREES,
  CARS, CAR_SIZE, PLATFORMS, RAMPS, PICKUPS, PLAYER_SPAWN, DROP_START,
  CREATURE_SPAWNS,
} from './layout.js';
import { buildCreature, animateCreature, CREATURE_TYPES } from './creatures.js';
import { buildRifle, buildPistol } from './viewmodel.js';
import { audio } from './audio.js';

const IMG = 'assets/images/';
const $ = (id) => document.getElementById(id);

// Menu backdrop + damage overlay use the Step-1 images (relative paths so
// Capacitor file serving resolves them from the app root).
$('menu-bg').style.backgroundImage = `url("${IMG}title_bg.jpg")`;
$('hurt-vignette').style.backgroundImage = `url("${IMG}blood_vignette_alpha.png")`;

// ------------------------------------------------------------------ settings
const settings = { gfx: 'balanced', sensitivity: 1.0, audio: true };
const GFX_PRESETS = {
  low: { pixelRatio: 1.0, shadows: false, shadowSize: 512 },
  balanced: { pixelRatio: 1.25, shadows: true, shadowSize: 1024 },
  high: { pixelRatio: 1.4, shadows: true, shadowSize: 1024 },
};

// ------------------------------------------------- error overlay + early UI
// V1 bug: a WebGL init failure before handler registration left every menu
// button dead with no feedback. Register menu/settings handlers FIRST and
// surface any init/click error on screen instead of failing silently.
function showError(err) {
  try {
    const box = $('error-overlay');
    const msg = (err && (err.stack || err.message)) || String(err);
    box.textContent = 'ERROR: ' + msg;
    box.classList.remove('hidden');
  } catch (_) { /* overlay itself unavailable */ }
  console.error(err);
}
window.addEventListener('error', (e) => showError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => showError(e.reason));
const safe = (fn) => () => { try { fn(); } catch (err) { showError(err); } };

$('btn-play').addEventListener('click', safe(() => startMatch()));
$('btn-resume').addEventListener('click', safe(() => resumeGame()));
$('btn-restart').addEventListener('click', safe(() => startMatch()));
$('btn-quit').addEventListener('click', safe(() => quitToMenu()));
$('btn-retry').addEventListener('click', safe(() => startMatch()));
$('btn-defeat-menu').addEventListener('click', safe(() => quitToMenu()));
$('btn-again').addEventListener('click', safe(() => startMatch()));
$('btn-victory-menu').addEventListener('click', safe(() => quitToMenu()));
for (const segId of ['gfx-seg', 'gfx-seg-pause']) {
  for (const btn of $(segId).querySelectorAll('button')) {
    btn.addEventListener('click', safe(() => {
      settings.gfx = btn.dataset.gfx;
      applyGraphics();
    }));
  }
}
for (const sliderId of ['sens-slider', 'sens-slider-pause']) {
  $(sliderId).addEventListener('input', (e) => {
    settings.sensitivity = e.target.value / 100;
    $('sens-slider').value = e.target.value;
    $('sens-slider-pause').value = e.target.value;
  });
}
for (const toggleId of ['audio-toggle', 'audio-toggle-pause']) {
  $(toggleId).addEventListener('click', safe(() => {
    settings.audio = !settings.audio;
    audio.setEnabled(settings.audio);
    for (const id of ['audio-toggle', 'audio-toggle-pause']) {
      $(id).textContent = settings.audio ? 'ON' : 'OFF';
      $(id).classList.toggle('on', settings.audio);
    }
  }));
}

// ------------------------------------------------------------------ renderer
const canvas = $('game');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  // Some Mali WebViews reject high-performance/antialias combos; retry plain.
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  } catch (err2) {
    showError(err2);
    throw err2;
  }
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2e1a10);
scene.fog = new THREE.Fog(0x40240f, 60, 210);

const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 400);
camera.rotation.order = 'YXZ';
scene.add(camera);

// ------------------------------------------------------------------ textures
const texLoader = new THREE.TextureLoader();
const fallbackCanvas = document.createElement('canvas');
fallbackCanvas.width = fallbackCanvas.height = 64;
{
  const g = fallbackCanvas.getContext('2d');
  g.fillStyle = '#6b563e'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#59452f'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
}
const texCache = new Map();
function loadTex(path, { srgb = true } = {}) {
  const key = path + (srgb ? '|srgb' : '|lin');
  if (texCache.has(key)) return texCache.get(key);
  const tex = texLoader.load(path, undefined, undefined, () => {
    tex.image = fallbackCanvas;
    tex.needsUpdate = true;
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, tex);
  return tex;
}
// Scale a geometry's UVs so a shared texture repeats (no extra GPU uploads).
function scaleUVs(geo, rx, ry) {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rx, uv.getY(i) * ry);
  return geo;
}
// PBR material from <base>.png + derived <base>_normal/_roughness.png.
const matCache = new Map();
function pbrMat(base, opts = {}) {
  const key = `${base}|${opts.color ?? ''}|${opts.roughness ?? ''}|${opts.metalness ?? ''}`;
  if (matCache.has(key)) return matCache.get(key);
  const mat = new THREE.MeshStandardMaterial({
    map: loadTex(`${IMG}${base}.png`),
    normalMap: loadTex(`${IMG}${base}_normal.png`, { srgb: false }),
    roughnessMap: loadTex(`${IMG}${base}_roughness.png`, { srgb: false }),
    roughness: opts.roughness ?? 1,
    metalness: opts.metalness ?? 0,
    color: opts.color ?? 0xffffff,
  });
  matCache.set(key, mat);
  return mat;
}

// Sky dome + PMREM environment from sky_dusk.
{
  const skyTex = loadTex(`${IMG}sky_dusk.jpg`);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(320, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }));
  scene.add(dome);
  // PMREM only AFTER the sky image has loaded: baking from an unloaded
  // texture renders with an incomplete texture and can throw on Mali GPUs,
  // which killed all menu handlers in V1.
  texLoader.load(`${IMG}sky_dusk.jpg`, (envTex) => {
    try {
      envTex.colorSpace = THREE.SRGBColorSpace;
      envTex.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromEquirectangular(envTex).texture;
      scene.environmentIntensity = 0.5;
      pmrem.dispose();
    } catch (err) { console.warn('PMREM env skipped', err); }
  });
}

// -------------------------------------------------------------------- lights
const hemi = new THREE.HemisphereLight(0xffd9b0, 0x4a3226, 0.55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffa050, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -48; sun.shadow.camera.right = 48;
sun.shadow.camera.top = 48; sun.shadow.camera.bottom = -48;
sun.shadow.camera.near = 5; sun.shadow.camera.far = 180;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(sun.target);
const muzzleLight = new THREE.PointLight(0xffb050, 0, 14, 1.8);
scene.add(muzzleLight);

// ------------------------------------------------------------------ colliders
const colliders = []; // {minX,maxX,minZ,maxZ,h}
function addCollider(x, z, w, d, h, rotY = 0) {
  const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
  const hx = (c * w + s * d) / 2, hz = (s * w + c * d) / 2;
  colliders.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, h });
}
const _push = { x: 0, z: 0 };
function resolveCollisions(pos, radius, feetY) {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (feetY >= b.h - 0.35) continue; // standing on / above it
    const nx = Math.max(b.minX, Math.min(pos.x, b.maxX));
    const nz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
    let dx = pos.x - nx, dz = pos.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= radius * radius) continue;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      pos.x = nx + (dx / d) * radius;
      pos.z = nz + (dz / d) * radius;
    } else {
      // Centre inside the box: push out along the smallest penetration.
      const pl = pos.x - b.minX, pr = b.maxX - pos.x;
      const pn = pos.z - b.minZ, ps = b.maxZ - pos.z;
      const m = Math.min(pl, pr, pn, ps);
      if (m === pl) pos.x = b.minX - radius;
      else if (m === pr) pos.x = b.maxX + radius;
      else if (m === pn) pos.z = b.minZ - radius;
      else pos.z = b.maxZ + radius;
    }
  }
  pos.x = Math.max(WORLD.min, Math.min(WORLD.max, pos.x));
  pos.z = Math.max(WORLD.min, Math.min(WORLD.max, pos.z));
}
function pointInCollider(x, z, pad) {
  for (const b of colliders) {
    if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) return b;
  }
  return null;
}
function groundHeightAt(x, z) {
  let g = 0;
  for (const p of PLATFORMS) {
    if (Math.abs(x - p.x) <= p.w / 2 && Math.abs(z - p.z) <= p.d / 2) g = Math.max(g, p.h);
  }
  for (const r of RAMPS) {
    if (Math.abs(x - r.x) > r.w / 2 || Math.abs(z - r.z) > r.d / 2) continue;
    let t = 0;
    if (r.dir === '-z') t = (r.z + r.d / 2 - z) / r.d;
    else if (r.dir === '+z') t = (z - (r.z - r.d / 2)) / r.d;
    else if (r.dir === '+x') t = (x - (r.x - r.w / 2)) / r.w;
    else if (r.dir === '-x') t = (r.x + r.w / 2 - x) / r.w;
    g = Math.max(g, r.h * Math.max(0, Math.min(1, t)));
  }
  return g;
}

// ---------------------------------------------------------------- world build
const worldHitMeshes = [];
function groundPlane(w, d, mat, x, z, y, uvScale = 7) {
  const geo = scaleUVs(new THREE.PlaneGeometry(w, d), w / uvScale, d / uvScale);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  m.receiveShadow = true;
  scene.add(m);
  worldHitMeshes.push(m);
  return m;
}

// Base earth under everything, then sidewalk slabs, roads, intersections, plaza.
groundPlane(340, 340, pbrMat('plaza_concrete', { color: 0x8a7460 }), 0, 0, -0.05, 8.5);
for (const s of SIDEWALKS) {
  groundPlane(s.w, s.d, pbrMat('sidewalk_tiles'), s.x, s.z, 0.02, 4);
}
for (const r of ROADS) {
  const base = r.kind === 'intersection' ? 'road_intersection' : 'road_asphalt';
  const y = r.kind === 'intersection' ? 0.045 : 0.03;
  groundPlane(r.w, r.d, pbrMat(base), r.x, r.z, y, 7);
}
groundPlane(PLAZA.w, PLAZA.d, pbrMat('plaza_concrete'), PLAZA.x, PLAZA.z, 0.055, 5);
// Plaza medallion ring at the drop point.
{
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.6, 3.1, 40),
    new THREE.MeshStandardMaterial({ color: 0xff9a3c, emissive: 0xcc5a10, emissiveIntensity: 0.55, roughness: 0.7 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.07, 2);
  scene.add(ring);
}

// Buildings: facade PBR textures, repeat scaled to footprint/height, flat roof cap.
const roofMat = pbrMat('plaza_concrete', { color: 0x5a4c40 });
function buildingGeometry(b) {
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each).
  const geo = new THREE.BoxGeometry(b.w, b.h, b.d);
  const uv = geo.getAttribute('uv');
  const faceRepeat = [
    [b.d / 7, b.h / 7], [b.d / 7, b.h / 7],
    [b.w / 7, b.d / 7], [b.w / 7, b.d / 7],
    [b.w / 7, b.h / 7], [b.w / 7, b.h / 7],
  ];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * faceRepeat[f][0], uv.getY(i) * faceRepeat[f][1]);
    }
  }
  return geo;
}
for (const b of BUILDINGS) {
  const facade = pbrMat(b.texture);
  const mesh = new THREE.Mesh(
    buildingGeometry(b),
    [facade, facade, roofMat, roofMat, facade, facade]);
  mesh.position.set(b.x, b.h / 2, b.z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  worldHitMeshes.push(mesh);
  addCollider(b.x, b.z, b.w, b.d, b.h);
  // Rooftop AC boxes for skyline detail.
  const ac = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1.2),
    new THREE.MeshStandardMaterial({ color: 0x6a6f72, roughness: 0.8, metalness: 0.4 }));
  ac.position.set(b.x + b.w * 0.22, b.h + 0.45, b.z - b.d * 0.2);
  ac.castShadow = true;
  scene.add(ac);
}

// Platforms + ramps (plaza stage / side decks).
const platformMat = pbrMat('plaza_concrete', { color: 0xcbb59a });
for (const p of PLATFORMS) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), platformMat);
  mesh.position.set(p.x, p.h / 2, p.z);
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
  worldHitMeshes.push(mesh);
  addCollider(p.x, p.z, p.w, p.d, p.h);
}
for (const r of RAMPS) {
  const along = (r.dir === '+x' || r.dir === '-x') ? r.w : r.d;
  const across = (r.dir === '+x' || r.dir === '-x') ? r.d : r.w;
  const len = Math.hypot(along, r.h);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(across, 0.16, len), platformMat);
  mesh.position.set(r.x, r.h / 2 - 0.04, r.z);
  const ang = Math.atan2(r.h, along);
  if (r.dir === '-z') mesh.rotation.x = ang;
  else if (r.dir === '+z') mesh.rotation.x = -ang;
  else if (r.dir === '+x') { mesh.rotation.z = -ang; mesh.rotation.y = Math.PI / 2; }
  else { mesh.rotation.z = ang; mesh.rotation.y = Math.PI / 2; }
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
  worldHitMeshes.push(mesh);
}

// Props: sliced prop textures on 3D shapes, InstancedMesh per type.
{
  const byType = {};
  for (const p of PROPS) (byType[p.type] = byType[p.type] || []).push(p);
  const dummy = new THREE.Object3D();
  for (const [type, list] of Object.entries(byType)) {
    const size = PROP_SIZES[type];
    let geo;
    if (type === 'prop_oil_barrel') geo = new THREE.CylinderGeometry(size.w / 2, size.w / 2, size.h, 12);
    else if (type === 'prop_dustbin') geo = new THREE.CylinderGeometry(size.w / 2, size.w * 0.4, size.h, 10);
    else if (type === 'prop_bollard') geo = new THREE.CylinderGeometry(size.w / 2, size.w / 2, size.h, 10);
    else geo = new THREE.BoxGeometry(size.w, size.h, size.d);
    const mat = new THREE.MeshStandardMaterial({
      map: loadTex(`${IMG}props/${type}.png`), roughness: 0.85, metalness: 0.08,
    });
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((p, i) => {
      dummy.position.set(p.x, (size.h * p.scale) / 2, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      addCollider(p.x, p.z, size.w * p.scale, size.d * p.scale, size.h * p.scale, p.rotY);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.instanceMatrix.needsUpdate = true;
    scene.add(inst);
    worldHitMeshes.push(inst);
  }
}

// Supply stack (props_cover_atlas) + street kiosk (props_street_sheet).
{
  const coverMat = new THREE.MeshStandardMaterial({
    map: loadTex(`${IMG}props_cover_atlas.png`), roughness: 0.9 });
  const stack = [[0, 0.55, 0, 0.2], [1.15, 0.55, 0.15, -0.15], [0.55, 1.62, 0.05, 0.45]];
  for (const [dx, y, dz, ry] of stack) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), coverMat);
    m.position.set(-6.2 + dx, y, -12.2 + dz);
    m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    worldHitMeshes.push(m);
  }
  addCollider(-5.65, -12.15, 2.4, 1.3, 2.2);

  const sheetMat = new THREE.MeshStandardMaterial({
    map: loadTex(`${IMG}props_street_sheet.png`), roughness: 0.85 });
  const kiosk = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.7, 2.6), sheetMat);
  kiosk.position.set(12.7, 1.35, -6.5);
  kiosk.castShadow = true; kiosk.receiveShadow = true;
  scene.add(kiosk);
  worldHitMeshes.push(kiosk);
  addCollider(12.7, -6.5, 0.5, 2.6, 2.7);
  const kiosk2 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.7, 0.5), sheetMat);
  kiosk2.position.set(-6.5, 1.35, 12.7);
  kiosk2.castShadow = true; kiosk2.receiveShadow = true;
  scene.add(kiosk2);
  worldHitMeshes.push(kiosk2);
  addCollider(-6.5, 12.7, 2.6, 0.5, 2.7);
}

// Trees: instanced trunks + crossed alphaTest foliage cards.
{
  const dummy = new THREE.Object3D();
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.2, 2.6, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3421, roughness: 1 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, TREES.length);
  TREES.forEach((t, i) => {
    dummy.position.set(t.x, 1.3 * t.scale, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    addCollider(t.x, t.z, 0.45, 0.45, 3);
  });
  trunks.castShadow = true;
  scene.add(trunks);

  const foliageMat = new THREE.MeshStandardMaterial({
    map: loadTex(`${IMG}prop_tree_foliage_alpha.png`),
    alphaTest: 0.42, side: THREE.DoubleSide, roughness: 1,
  });
  const cardGeo = new THREE.PlaneGeometry(3.6, 3.4);
  const cards = new THREE.InstancedMesh(cardGeo, foliageMat, TREES.length * 3);
  let ci = 0;
  for (const t of TREES) {
    for (let k = 0; k < 3; k++) {
      dummy.position.set(t.x, 3.6 * t.scale, t.z);
      dummy.rotation.set(0, t.rotY + (k * Math.PI) / 3, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      cards.setMatrixAt(ci++, dummy.matrix);
    }
  }
  cards.instanceMatrix.needsUpdate = true;
  scene.add(cards);
}

// Wrecked cars: extruded contoured body + cabin, car_wreck_side/front panels.
{
  const sideTex = loadTex(`${IMG}car_wreck_side.png`);
  const frontTex = loadTex(`${IMG}car_wreck_front.png`);
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x141c22, roughness: 0.25, metalness: 0.7 });
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x151312, roughness: 0.95 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.4, metalness: 0.8 });

  function carBodyGeometry() {
    // Side profile (length x height), extruded across the width.
    const s = new THREE.Shape();
    s.moveTo(-2.25, 0.28); s.lineTo(-2.28, 0.62); s.lineTo(-1.95, 0.78);
    s.lineTo(-0.95, 0.88); s.lineTo(0.75, 0.88); s.lineTo(1.8, 0.8);
    s.lineTo(2.24, 0.66); s.lineTo(2.25, 0.3); s.lineTo(1.7, 0.22);
    s.lineTo(-1.7, 0.22); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 1.66, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 2,
    });
    geo.translate(0, 0, -0.83);
    geo.rotateY(Math.PI / 2); // length now along z, front toward -z
    return geo;
  }
  function cabinGeometry() {
    const s = new THREE.Shape();
    s.moveTo(-1.05, 0.86); s.lineTo(-0.55, 1.38); s.lineTo(0.45, 1.42);
    s.lineTo(0.95, 0.88); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 1.44, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2,
    });
    geo.translate(0, 0, -0.72);
    geo.rotateY(Math.PI / 2);
    return geo;
  }
  const bodyGeo = carBodyGeometry();
  const cabinGeo = cabinGeometry();

  for (const car of CARS) {
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({
      color: car.tint, roughness: 0.55, metalness: 0.45 });
    const body = new THREE.Mesh(bodyGeo, paint);
    body.castShadow = true; body.receiveShadow = true;
    g.add(body);
    const cabin = new THREE.Mesh(cabinGeo, glassMat);
    cabin.castShadow = true;
    g.add(cabin);
    for (const sx of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(4.35, 1.02),
        new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.7, metalness: 0.25 }));
      panel.position.set(sx * 0.905, 0.56, 0);
      panel.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(panel);
    }
    const front = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 0.92),
      new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.7, metalness: 0.25 }));
    front.position.set(0, 0.55, -2.3);
    front.rotation.y = Math.PI;
    g.add(front);
    for (const [wx, wz] of [[-0.82, -1.45], [0.82, -1.45], [-0.82, 1.45], [0.82, 1.45]]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14), tyreMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.34, wz);
      wheel.castShadow = true;
      g.add(wheel);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.26, 10), hubMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.copy(wheel.position);
      g.add(hub);
    }
    g.position.set(car.x, 0, car.z);
    g.rotation.y = car.rotY;
    scene.add(g);
    worldHitMeshes.push(body);
    addCollider(car.x, car.z, CAR_SIZE.w, CAR_SIZE.d, CAR_SIZE.h, car.rotY);
  }
}

// ------------------------------------------------------------------- pickups
const pickups = [];
function makePickup(type, x, z, temporary = false) {
  const g = new THREE.Group();
  const isMed = type === 'medkit';
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.045, 8, 24),
    new THREE.MeshStandardMaterial({
      color: isMed ? 0x2fae5f : 0xff9a3c,
      emissive: isMed ? 0x1dcc6a : 0xff8a1a, emissiveIntensity: 1.4, roughness: 0.4 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.1;
  g.add(ring);
  const size = isMed ? PROP_SIZES.prop_medkit : PROP_SIZES.prop_ammo_box;
  const boxMesh = new THREE.Mesh(
    new THREE.BoxGeometry(size.w, size.h, size.d),
    new THREE.MeshStandardMaterial({
      map: loadTex(`${IMG}props/${isMed ? 'prop_medkit' : 'prop_ammo_box'}.png`),
      roughness: 0.7 }));
  boxMesh.position.y = 0.55;
  boxMesh.castShadow = true;
  g.add(boxMesh);
  g.position.set(x, groundHeightAt(x, z), z);
  scene.add(g);
  const p = { type, group: g, boxMesh, ring, x, z, active: true, respawnT: 0, temporary, phase: Math.random() * 6.28 };
  pickups.push(p);
  return p;
}
for (const p of PICKUPS) makePickup(p.type, p.x, p.z);

// ------------------------------------------------------------------- canopy
const canopy = new THREE.Group();
{
  const dome = new THREE.Mesh(
    new THREE.ConeGeometry(2.9, 1.05, 20, 1, true),
    new THREE.MeshStandardMaterial({
      map: loadTex(`${IMG}parachute_canopy.png`),
      side: THREE.DoubleSide, roughness: 0.9 }));
  dome.position.y = 3.6;
  dome.castShadow = true;
  canopy.add(dome);
  const strutMat = new THREE.LineBasicMaterial({ color: 0x2a2018 });
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * 2.85, 3.15, Math.sin(a) * 2.85));
    pts.push(new THREE.Vector3(Math.sign(Math.cos(a)) * 0.35, 0.1, Math.sign(Math.sin(a)) * 0.2));
  }
  const struts = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(pts), strutMat);
  canopy.add(struts);
  canopy.visible = false;
  scene.add(canopy);
}

// ---------------------------------------------------------------- viewmodels
const gunMats = {
  metal: pbrMat('weapon_ar_metal_tile', { roughness: 0.85, metalness: 0.55 }),
  darkMetal: new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.45, metalness: 0.8 }),
  polymer: new THREE.MeshStandardMaterial({ color: 0x3a332a, roughness: 0.9, metalness: 0.05 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x4c3d2a, roughness: 0.95 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x54503c, roughness: 1 }),
  sideTex: loadTex(`${IMG}weapon_ar_side.png`),
};
const rifleVM = buildRifle(gunMats);
const pistolVM = buildPistol(gunMats);
const gunRig = new THREE.Group();
gunRig.add(rifleVM.group);
gunRig.add(pistolVM.group);
pistolVM.group.visible = false;
gunRig.position.set(0.24, -0.24, -0.5);
camera.add(gunRig);
for (const vm of [rifleVM, pistolVM]) {
  vm.group.traverse((o) => {
    if (o.isMesh) {
      o.material = o.material.clone();
      o.material.depthTest = false;
      o.renderOrder = 999;
    }
  });
}
// Muzzle flash sprite (additive, pure-black background texture).
const muzzleFlash = new THREE.Sprite(new THREE.SpriteMaterial({
  map: loadTex(`${IMG}muzzle_flash_alpha.png`),
  blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
}));
muzzleFlash.scale.set(0.55, 0.55, 1);
muzzleFlash.visible = false;
muzzleFlash.renderOrder = 1000;
scene.add(muzzleFlash);
let muzzleFlashT = 0;

// ----------------------------------------------------------------- particles
// Impact sparks (hit_spark_alpha, additive).
const sparkPool = [];
for (let i = 0; i < 24; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: loadTex(`${IMG}hit_spark_alpha.png`),
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  sp.visible = false;
  scene.add(sp);
  sparkPool.push({ sp, life: 0, vel: new THREE.Vector3() });
}
let sparkIdx = 0;
function spawnSpark(pos, tint = 0xffc060, scale = 0.55) {
  const s = sparkPool[sparkIdx = (sparkIdx + 1) % sparkPool.length];
  s.sp.position.copy(pos);
  s.sp.material.color.setHex(tint);
  s.sp.material.rotation = Math.random() * Math.PI * 2;
  s.sp.scale.set(scale, scale, 1);
  s.sp.visible = true;
  s.life = 0.16;
  s.vel.set((Math.random() - 0.5) * 1.2, Math.random() * 1.4, (Math.random() - 0.5) * 1.2);
}
// Tracers.
const tracerPool = [];
for (let i = 0; i < 16; i++) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
    color: 0xffd9a0, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  line.frustumCulled = false;
  line.visible = false;
  scene.add(line);
  tracerPool.push({ line, life: 0 });
}
let tracerIdx = 0;
function spawnTracer(from, to) {
  const t = tracerPool[tracerIdx = (tracerIdx + 1) % tracerPool.length];
  const attr = t.line.geometry.getAttribute('position');
  attr.setXYZ(0, from.x, from.y, from.z);
  attr.setXYZ(1, to.x, to.y, to.z);
  attr.needsUpdate = true;
  t.line.visible = true;
  t.life = 0.07;
  t.line.material.opacity = 0.85;
}
// Ejected shells.
const shellPool = [];
{
  const shellGeo = new THREE.BoxGeometry(0.012, 0.012, 0.035);
  const shellMat = new THREE.MeshStandardMaterial({ color: 0xd8a83c, roughness: 0.35, metalness: 0.9 });
  for (let i = 0; i < 20; i++) {
    const m = new THREE.Mesh(shellGeo, shellMat);
    m.visible = false;
    scene.add(m);
    shellPool.push({ m, life: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3() });
  }
}
let shellIdx = 0;
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
function spawnShell() {
  const s = shellPool[shellIdx = (shellIdx + 1) % shellPool.length];
  camera.getWorldDirection(_v1);
  _v2.crossVectors(_v1, camera.up).normalize(); // right
  s.m.position.copy(camera.position)
    .addScaledVector(_v1, 0.35).addScaledVector(_v2, 0.18);
  s.m.position.y -= 0.12;
  s.vel.copy(_v2).multiplyScalar(1.1 + Math.random() * 0.5);
  s.vel.y = 1.6 + Math.random() * 0.6;
  s.spin.set(Math.random() * 18, Math.random() * 18, Math.random() * 18);
  s.m.visible = true;
  s.life = 0.85;
}
// Dust puffs (landing, creature deaths).
const DUST_N = 160;
const dustPos = new Float32Array(DUST_N * 3);
const dustVel = new Float32Array(DUST_N * 3);
const dustLife = new Float32Array(DUST_N);
let dustIdx = 0;
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
  color: 0xc9a878, size: 0.34, transparent: true, opacity: 0.55, depthWrite: false,
}));
dust.frustumCulled = false;
scene.add(dust);
for (let i = 0; i < DUST_N; i++) dustPos[i * 3 + 1] = -50;
function spawnDust(center, count, spread = 2.6, up = 1.6) {
  for (let n = 0; n < count; n++) {
    const i = dustIdx = (dustIdx + 1) % DUST_N;
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.7;
    dustPos[i * 3] = center.x + Math.cos(a) * r;
    dustPos[i * 3 + 1] = center.y + Math.random() * 0.25;
    dustPos[i * 3 + 2] = center.z + Math.sin(a) * r;
    dustVel[i * 3] = Math.cos(a) * spread * (0.4 + Math.random());
    dustVel[i * 3 + 1] = up * (0.4 + Math.random());
    dustVel[i * 3 + 2] = Math.sin(a) * spread * (0.4 + Math.random());
    dustLife[i] = 0.7 + Math.random() * 0.6;
  }
}

// -------------------------------------------------------------------- player
const player = {
  pos: new THREE.Vector3(PLAYER_SPAWN.x, 0, PLAYER_SPAWN.z), // feet
  vel: new THREE.Vector3(),
  velY: 0,
  yaw: PLAYER_SPAWN.yaw,
  pitch: 0,
  hp: 100,
  medkits: 1,
  crouch: false,
  grounded: true,
  eyeH: 1.66,
  bobT: 0,
  dipT: 0,
  shakeT: 0,
  hurtT: 0,
  radius: 0.42,
};
const weapons = {
  rifle: { name: 'AR RIFLE', mag: 30, magSize: 30, reserve: 120, auto: true, interval: 0.105, damage: 34, reloadTime: 1.6, vm: rifleVM },
  pistol: { name: 'P9 PISTOL', mag: 12, magSize: 12, reserve: 48, auto: false, interval: 0.27, damage: 27, reloadTime: 1.1, vm: pistolVM },
};
let currentWeapon = 'rifle';
let adsAmount = 0;
let adsOn = false;
let fireCooldown = 0;
let triggerHeld = false;
let triggerPressed = false;
let reloading = 0;
let swapping = 0;
let recoilPitch = 0;
let recoilYaw = 0;
let gunKick = 0;
let bloom = 0;
let drawAnimT = 0;

const stats = { kills: 0, headshots: 0, shots: 0, hits: 0, startTime: 0, elapsed: 0 };

// --------------------------------------------------------------------- input
const input = { joyX: 0, joyY: 0, joyMag: 0, keys: {} };
const joyEl = $('joystick');
const joyKnob = $('joy-knob');
let joyPointer = null;
function joyUpdate(e) {
  const rect = joyEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = (e.clientX - cx) / (rect.width / 2);
  let dy = (e.clientY - cy) / (rect.height / 2);
  const mag = Math.hypot(dx, dy);
  if (mag > 1) { dx /= mag; dy /= mag; }
  input.joyX = dx;
  input.joyY = -dy;
  input.joyMag = Math.min(1, mag);
  joyKnob.style.transform = `translate(${dx * 38}px, ${dy * 38}px)`;
}
joyEl.addEventListener('pointerdown', (e) => {
  joyPointer = e.pointerId;
  joyEl.setPointerCapture(e.pointerId);
  joyUpdate(e);
  e.preventDefault();
});
joyEl.addEventListener('pointermove', (e) => { if (e.pointerId === joyPointer) joyUpdate(e); });
function joyEnd(e) {
  if (e.pointerId !== joyPointer) return;
  joyPointer = null;
  input.joyX = input.joyY = input.joyMag = 0;
  joyKnob.style.transform = '';
}
joyEl.addEventListener('pointerup', joyEnd);
joyEl.addEventListener('pointercancel', joyEnd);

// Look: drag on the right half. Fire button also aim-drags while held.
const lookArea = $('look-area');
let lookPointer = null;
let lookLast = { x: 0, y: 0 };
let mouseFirePointer = null;
function applyLook(dx, dy) {
  const s = 0.0038 * settings.sensitivity;
  player.yaw -= dx * s;
  player.pitch -= dy * s;
  player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch));
}
lookArea.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button === 0) {
    // Desktop: left hold = fire + aim-drag; right/middle drag = look only.
    mouseFirePointer = e.pointerId;
    triggerHeld = true;
    triggerPressed = true;
  }
  lookPointer = e.pointerId;
  lookLast = { x: e.clientX, y: e.clientY };
  lookArea.setPointerCapture(e.pointerId);
  e.preventDefault();
});
lookArea.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookPointer) return;
  applyLook(e.clientX - lookLast.x, e.clientY - lookLast.y);
  lookLast = { x: e.clientX, y: e.clientY };
});
function lookEnd(e) {
  if (e.pointerId === lookPointer) lookPointer = null;
  if (e.pointerId === mouseFirePointer) { mouseFirePointer = null; triggerHeld = false; }
}
lookArea.addEventListener('pointerup', lookEnd);
lookArea.addEventListener('pointercancel', lookEnd);
lookArea.addEventListener('contextmenu', (e) => e.preventDefault());

const fireBtn = $('btn-fire');
let firePointer = null;
let fireLast = { x: 0, y: 0 };
fireBtn.addEventListener('pointerdown', (e) => {
  firePointer = e.pointerId;
  fireLast = { x: e.clientX, y: e.clientY };
  triggerHeld = true;
  triggerPressed = true;
  fireBtn.classList.add('pressed');
  fireBtn.setPointerCapture(e.pointerId);
  e.preventDefault();
});
fireBtn.addEventListener('pointermove', (e) => {
  if (e.pointerId !== firePointer) return;
  applyLook(e.clientX - fireLast.x, e.clientY - fireLast.y);
  fireLast = { x: e.clientX, y: e.clientY };
});
function fireEnd(e) {
  if (e.pointerId !== firePointer) return;
  firePointer = null;
  triggerHeld = false;
  fireBtn.classList.remove('pressed');
}
fireBtn.addEventListener('pointerup', fireEnd);
fireBtn.addEventListener('pointercancel', fireEnd);

function bindButton(id, fn) {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.classList.add('pressed');
    fn();
  });
  const off = () => el.classList.remove('pressed');
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('pointerleave', off);
  return el;
}
const adsBtn = bindButton('btn-ads', () => {
  adsOn = !adsOn;
  adsBtn.classList.toggle('toggled', adsOn);
});
bindButton('btn-reload', () => startReload());
bindButton('btn-jump', () => jump());
const crouchBtn = bindButton('btn-crouch', () => {
  player.crouch = !player.crouch;
  crouchBtn.classList.toggle('toggled', player.crouch);
});
bindButton('btn-medkit', () => useMedkit());
bindButton('btn-swap', () => swapWeapon());
bindButton('btn-pause', () => pauseGame());

window.addEventListener('keydown', (e) => {
  input.keys[e.code] = true;
  if (e.repeat) return;
  if (gameState !== 'playing' && gameState !== 'dropping') {
    if (e.code === 'Escape' && gameState === 'paused') resumeGame();
    return;
  }
  if (e.code === 'KeyR') startReload();
  else if (e.code === 'Space') { jump(); e.preventDefault(); }
  else if (e.code === 'KeyC') {
    player.crouch = !player.crouch;
    crouchBtn.classList.toggle('toggled', player.crouch);
  } else if (e.code === 'KeyQ' || e.code === 'Digit1' || e.code === 'Digit2') {
    if (e.code === 'Digit1' && currentWeapon !== 'rifle') swapWeapon('rifle');
    else if (e.code === 'Digit2' && currentWeapon !== 'pistol') swapWeapon('pistol');
    else if (e.code === 'KeyQ') swapWeapon();
  } else if (e.code === 'KeyH' || e.code === 'KeyF') useMedkit();
  else if (e.code === 'Escape' || e.code === 'KeyP') pauseGame();
});
window.addEventListener('keyup', (e) => { input.keys[e.code] = false; });
document.addEventListener('contextmenu', (e) => e.preventDefault());

function jump() {
  if (gameState !== 'playing') return;
  if (player.grounded && !player.crouch) {
    player.velY = 6.4;
    player.grounded = false;
  }
}
function useMedkit() {
  if (gameState !== 'playing') return;
  if (player.medkits <= 0) { showToast('NO MEDKITS'); return; }
  if (player.hp >= 100) { showToast('HP FULL'); return; }
  player.medkits--;
  player.hp = Math.min(100, player.hp + 55);
  audio.play('heal_chime', 0.8);
  const flash = $('heal-flash');
  flash.style.opacity = '1';
  setTimeout(() => { flash.style.opacity = '0'; }, 260);
  updateHUD();
}
function swapWeapon(to) {
  if (gameState !== 'playing' || swapping > 0) return;
  const next = to || (currentWeapon === 'rifle' ? 'pistol' : 'rifle');
  if (next === currentWeapon) return;
  currentWeapon = next;
  swapping = 0.34;
  reloading = 0;
  rifleVM.group.visible = next === 'rifle';
  pistolVM.group.visible = next === 'pistol';
  updateHUD();
}
function startReload() {
  if (gameState !== 'playing' || reloading > 0 || swapping > 0) return;
  const w = weapons[currentWeapon];
  if (w.mag >= w.magSize || w.reserve <= 0) return;
  reloading = w.reloadTime;
  audio.play('reload', 0.85);
}

// ------------------------------------------------------------------ shooting
const raycaster = new THREE.Raycaster();
raycaster.far = 220;
const _dir = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _hitPoint = new THREE.Vector3();
let hitmarkerT = 0;

function raySphere(origin, dir, center, radius) {
  _v3.copy(center).sub(origin);
  const tca = _v3.dot(dir);
  if (tca < 0) return -1;
  const d2 = _v3.lengthSq() - tca * tca;
  const r2 = radius * radius;
  if (d2 > r2) return -1;
  return tca - Math.sqrt(r2 - d2);
}

function shoot() {
  const w = weapons[currentWeapon];
  if (w.mag <= 0) {
    audio.play('dry_fire', 0.7);
    fireCooldown = 0.3;
    if (w.reserve > 0) startReload();
    return;
  }
  w.mag--;
  stats.shots++;
  fireCooldown = w.interval;
  audio.play(currentWeapon === 'rifle' ? 'rifle_fire' : 'pistol_fire', 0.9, 0.96 + Math.random() * 0.08);

  // Direction with spread (ADS tight, hip/moving/bloom wider).
  camera.getWorldDirection(_dir);
  const moving = Math.hypot(player.vel.x, player.vel.z) > 1.2 ? 0.008 : 0;
  const spread = (0.013 + moving + bloom) * (1 - adsAmount * 0.85);
  _dir.x += (Math.random() - 0.5) * 2 * spread;
  _dir.y += (Math.random() - 0.5) * 2 * spread;
  _dir.z += (Math.random() - 0.5) * 2 * spread;
  _dir.normalize();
  _origin.copy(camera.position);

  // Nearest creature hit (head sphere = 2x, torso/hip spheres = body).
  let bestT = Infinity;
  let bestCreature = null;
  let bestHead = false;
  for (const c of creatures) {
    if (c.state === 'death') continue;
    const s = c.cfg.scale;
    _v1.set(c.group.position.x, c.group.position.y + c.built.headY, c.group.position.z);
    let t = raySphere(_origin, _dir, _v1, 0.34 * s);
    if (t > 0 && t < bestT) { bestT = t; bestCreature = c; bestHead = true; }
    _v1.y = c.group.position.y + c.built.chestY;
    t = raySphere(_origin, _dir, _v1, 0.52 * s * c.cfg.bulk);
    if (t > 0 && t < bestT) { bestT = t; bestCreature = c; bestHead = false; }
    _v1.y = c.group.position.y + 0.75 * s;
    t = raySphere(_origin, _dir, _v1, 0.42 * s * c.cfg.bulk);
    if (t > 0 && t < bestT) { bestT = t; bestCreature = c; bestHead = false; }
  }
  // World occlusion.
  raycaster.set(_origin, _dir);
  const worldHits = raycaster.intersectObjects(worldHitMeshes, false);
  const worldT = worldHits.length ? worldHits[0].distance : Infinity;

  const endT = Math.min(bestT, worldT, 160);
  _hitPoint.copy(_origin).addScaledVector(_dir, endT);

  // Muzzle flash + light + tracer + shell.
  const muzzleWorld = new THREE.Vector3();
  w.vm.muzzle.getWorldPosition(muzzleWorld);
  muzzleFlash.position.copy(muzzleWorld);
  muzzleFlash.material.rotation = Math.random() * Math.PI * 2;
  const fs = currentWeapon === 'rifle' ? 0.6 : 0.42;
  muzzleFlash.scale.set(fs, fs, 1);
  muzzleFlash.visible = true;
  muzzleFlashT = 0.045;
  muzzleLight.position.copy(muzzleWorld);
  muzzleLight.intensity = 26;
  spawnTracer(muzzleWorld, _hitPoint);
  spawnShell();

  if (bestCreature && bestT < worldT) {
    stats.hits++;
    const dmg = Math.round(w.damage * (bestHead ? 2 : 1));
    if (bestHead) stats.headshots++;
    spawnSpark(_hitPoint, bestHead ? 0xff5040 : 0xffc060, bestHead ? 0.7 : 0.5);
    showHitmarker(bestHead);
    audio.play('hitmarker', 0.55);
    if (bestHead) audio.play('headshot', 0.8);
    spawnDamageNumber(_hitPoint, dmg, bestHead);
    damageCreature(bestCreature, dmg, bestHead);
  } else if (worldT < Infinity) {
    spawnSpark(_hitPoint, 0xffd9a0, 0.42);
  }

  // Recoil + bloom + crosshair flash.
  recoilPitch += currentWeapon === 'rifle' ? 0.012 : 0.02;
  recoilYaw += (Math.random() - 0.5) * 0.004;
  gunKick = Math.min(0.09, gunKick + (currentWeapon === 'rifle' ? 0.035 : 0.055));
  bloom = Math.min(0.02, bloom + 0.0045);
  const ch = $('crosshair');
  ch.classList.add('flash');
  setTimeout(() => ch.classList.remove('flash'), 60);
  updateHUD();
}

function showHitmarker(headshot) {
  const hm = $('hitmarker');
  hm.classList.toggle('headshot', headshot);
  hm.style.opacity = '1';
  hitmarkerT = 0.14;
}

// ----------------------------------------------------------------- creatures
const creatureMats = {
  skin: pbrMat('creature_skin_tile', { roughness: 0.92 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2e2119, roughness: 0.9 }),
};
const turnaroundDecalMat = {};
for (const type of ['runner', 'brute', 'boss']) {
  const tex = texLoader.load(`${IMG}creature_${type}_turnaround.png`);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(0.34, 0.72);
  tex.offset.set(0.33, 0.14);
  turnaroundDecalMat[type] = new THREE.MeshStandardMaterial({
    map: tex, roughness: 0.9, transparent: true, opacity: 0.55 });
}
const creatures = [];
let bossRef = null;

function spawnCreature(type) {
  // Pick a spawn point well away from the player.
  let best = CREATURE_SPAWNS[0];
  let bestScore = -1;
  for (let i = 0; i < 6; i++) {
    const s = CREATURE_SPAWNS[Math.floor(Math.random() * CREATURE_SPAWNS.length)];
    const d = Math.hypot(s.x - player.pos.x, s.z - player.pos.z);
    const score = d + Math.random() * 18;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  const built = buildCreature(type, { ...creatureMats, decalMat: turnaroundDecalMat[type] });
  built.group.position.set(best.x, 0, best.z);
  built.group.rotation.y = Math.atan2(player.pos.x - best.x, player.pos.z - best.z);
  scene.add(built.group);
  const c = {
    type, cfg: CREATURE_TYPES[type], built, group: built.group,
    hp: CREATURE_TYPES[type].hp, maxHp: CREATURE_TYPES[type].hp,
    state: 'run', stateT: 0, t: Math.random() * 10, attackCd: 0,
    flashT: 0, heading: Math.atan2(player.pos.x - best.x, player.pos.z - best.z),
    speedMul: 0.9 + Math.random() * 0.2, struck: false,
  };
  creatures.push(c);
  if (type === 'boss') {
    bossRef = c;
    $('boss-bar').classList.remove('hidden');
    audio.play('boss_roar', 1);
  } else if (type === 'runner' && Math.random() < 0.5) {
    audio.play('runner_scream', 0.35);
  } else if (type === 'brute') {
    audio.play('brute_thump', 0.6);
  }
  return c;
}

function damageCreature(c, dmg, headshot) {
  if (c.state === 'death') return;
  c.hp -= dmg;
  c.flashT = 0.12;
  c.built.parts.skinMat.emissive = new THREE.Color(0xff2a18);
  c.built.parts.skinMat.emissiveIntensity = 0.85;
  if (c.hp <= 0) {
    c.state = 'death';
    c.stateT = 0;
    stats.kills++;
    spawnDust(_v1.set(c.group.position.x, 0.4, c.group.position.z), 14, 2.2, 1.8);
    audio.play(c.type === 'boss' ? 'boss_roar' : 'creature_snarl', 0.7, 0.7);
    if (c === bossRef) $('boss-bar').classList.add('hidden');
    // Drops: medkit / ammo with a glowing ring.
    const roll = Math.random();
    if (c.type === 'boss' || roll < 0.16) {
      makePickup('medkit', c.group.position.x, c.group.position.z, true);
    } else if (roll < 0.42) {
      makePickup('ammo', c.group.position.x, c.group.position.z, true);
    }
    updateWaveHUD();
  } else if (headshot || dmg >= 60) {
    if (c.state === 'run') { c.state = 'stagger'; c.stateT = 0; }
  }
}

function updateCreatures(dt) {
  for (let i = creatures.length - 1; i >= 0; i--) {
    const c = creatures[i];
    c.t += dt;
    c.stateT += dt;
    c.attackCd = Math.max(0, c.attackCd - dt);
    if (c.flashT > 0) {
      c.flashT -= dt;
      if (c.flashT <= 0) c.built.parts.skinMat.emissiveIntensity = 0;
    }
    const pos = c.group.position;

    if (c.state === 'death') {
      const k = Math.min(1, c.stateT / 0.85);
      const e = 1 - Math.pow(1 - k, 2);
      c.group.rotation.x = e * Math.PI / 2; // collapse forward onto the ground
      animateCreature(c.built, 'death', c.t, k);
      if (c.stateT > 2.4) pos.y -= dt * 0.55; // sink away
      if (c.stateT > 3.4) {
        scene.remove(c.group);
        creatures.splice(i, 1);
        if (c === bossRef) bossRef = null;
      }
      continue;
    }

    const dx = player.pos.x - pos.x;
    const dz = player.pos.z - pos.z;
    const dist = Math.hypot(dx, dz);
    const attackRange = 1.55 * c.cfg.scale + 0.75;

    if (c.state === 'stagger') {
      animateCreature(c.built, 'stagger', c.t, Math.min(1, c.stateT / 0.38));
      if (c.stateT >= 0.38) { c.state = 'run'; c.stateT = 0; }
    } else if (c.state === 'telegraph') {
      const dur = c.type === 'runner' ? 0.5 : c.type === 'brute' ? 0.65 : 0.8;
      faceToward(c, Math.atan2(dx, dz), dt * 3.2);
      animateCreature(c.built, 'telegraph', c.t, Math.min(1, c.stateT / dur));
      if (c.stateT >= dur) {
        c.state = 'lunge';
        c.stateT = 0;
        c.struck = false;
      }
    } else if (c.state === 'lunge') {
      const dur = 0.34;
      const k = Math.min(1, c.stateT / dur);
      animateCreature(c.built, 'lunge', c.t, k);
      // Burst toward the player.
      const burst = c.cfg.speed * 2.1 * (1 - k * 0.6);
      pos.x += Math.sin(c.heading) * burst * dt;
      pos.z += Math.cos(c.heading) * burst * dt;
      resolveCollisions(pos, c.cfg.radius, 0);
      if (!c.struck && c.stateT > 0.1) {
        c.struck = true;
        if (dist < attackRange + 0.85 && player.pos.y < 2.3) {
          damagePlayer(c.cfg.damage);
        }
      }
      if (c.stateT >= dur) {
        c.state = 'run';
        c.stateT = 0;
        c.attackCd = c.type === 'boss' ? 0.65 : 0.95;
      }
    } else { // run: seek player, avoid obstacles, separate from packmates
      let mx = dx / (dist || 1);
      let mz = dz / (dist || 1);
      // Obstacle avoidance: probe ahead, steer tangentially around AABBs.
      const probeX = pos.x + mx * (c.cfg.radius + 1.1);
      const probeZ = pos.z + mz * (c.cfg.radius + 1.1);
      const hit = pointInCollider(probeX, probeZ, c.cfg.radius * 0.6);
      if (hit) {
        const cx = (hit.minX + hit.maxX) / 2;
        const cz = (hit.minZ + hit.maxZ) / 2;
        const side = ((pos.x - cx) * mz - (pos.z - cz) * mx) >= 0 ? 1 : -1;
        const txv = -mz * side, tzv = mx * side;
        mx += txv * 1.15;
        mz += tzv * 1.15;
        const ml = Math.hypot(mx, mz) || 1;
        mx /= ml; mz /= ml;
      }
      // Separation.
      for (const o of creatures) {
        if (o === c || o.state === 'death') continue;
        const sx = pos.x - o.group.position.x;
        const sz = pos.z - o.group.position.z;
        const sd = Math.hypot(sx, sz);
        const minD = c.cfg.radius + o.cfg.radius + 0.35;
        if (sd > 0.01 && sd < minD) {
          mx += (sx / sd) * (minD - sd) * 1.6;
          mz += (sz / sd) * (minD - sd) * 1.6;
        }
      }
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml; mz /= ml;
      if (dist > attackRange * 0.82) {
        const sp = c.cfg.speed * c.speedMul;
        pos.x += mx * sp * dt;
        pos.z += mz * sp * dt;
        resolveCollisions(pos, c.cfg.radius, 0);
        faceToward(c, Math.atan2(mx, mz), dt * 5);
        animateCreature(c.built, 'run', c.t);
        if (c.type === 'brute' && Math.random() < dt * 1.4) audio.play('brute_thump', 0.32);
      } else {
        faceToward(c, Math.atan2(dx, dz), dt * 5);
        animateCreature(c.built, 'idle', c.t);
      }
      pos.y = 0; // grounded
      if (dist < attackRange && c.attackCd <= 0 && player.pos.y < 2.6) {
        c.state = 'telegraph';
        c.stateT = 0;
        if (c.type === 'runner') audio.play('creature_snarl', 0.55, 1.1);
        else if (c.type === 'brute') audio.play('brute_thump', 0.8, 0.8);
        else audio.play('boss_roar', 0.85, 0.9);
      }
    }
    if (c === bossRef) {
      $('boss-fill').style.width = `${Math.max(0, (c.hp / c.maxHp) * 100)}%`;
    }
  }
}
function faceToward(c, targetHeading, maxStep) {
  let diff = targetHeading - c.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  c.heading += Math.max(-maxStep, Math.min(maxStep, diff));
  c.group.rotation.y = c.heading;
}

// --------------------------------------------------------------------- waves
const WAVES = [
  { runner: 8, brute: 0, boss: 0, title: 'WAVE 1', sub: 'RUNNERS INBOUND', img: 'creature_runner_turnaround.png' },
  { runner: 10, brute: 3, boss: 0, title: 'WAVE 2', sub: 'BRUTES APPROACHING', img: 'creature_brute_turnaround.png' },
  { runner: 8, brute: 4, boss: 1, title: 'FINAL WAVE', sub: 'THE OUTBREAK ALPHA', img: 'creature_boss_turnaround.png' },
];
let waveIndex = -1;
let spawnQueue = [];
let spawnTimer = 0;
let betweenWavesT = 0;

function startWave(idx) {
  waveIndex = idx;
  const w = WAVES[idx];
  spawnQueue = [];
  for (let i = 0; i < w.runner; i++) spawnQueue.push('runner');
  for (let i = 0; i < w.brute; i++) spawnQueue.push('brute');
  // Shuffle runners/brutes, boss arrives last.
  for (let i = spawnQueue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [spawnQueue[i], spawnQueue[j]] = [spawnQueue[j], spawnQueue[i]];
  }
  if (w.boss) spawnQueue.push('boss');
  spawnTimer = 0.4;
  showBanner(w);
  updateWaveHUD();
}
function enemiesLeft() {
  return spawnQueue.length + creatures.filter((c) => c.state !== 'death').length;
}
function updateWaveHUD() {
  $('wave-label').textContent = `WAVE ${Math.max(1, waveIndex + 1)}/3`;
  $('enemies-label').textContent = `ENEMIES LEFT ${enemiesLeft()}`;
}
let bannerTimer = null;
function showBanner(w) {
  const banner = $('wave-banner');
  $('banner-img').src = IMG + w.img;
  $('banner-title').textContent = w.title;
  $('banner-sub').textContent = w.sub;
  banner.classList.remove('hidden', 'show');
  void banner.offsetWidth;
  banner.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => banner.classList.add('hidden'), 2800);
}
let toastTimer = null;
function showToast(text) {
  const toast = $('toast');
  toast.textContent = text;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 1900);
}

// ------------------------------------------------------------- damage numbers
const dmgPool = [];
{
  const wrap = $('damage-numbers');
  for (let i = 0; i < 24; i++) {
    const el = document.createElement('div');
    el.className = 'dmg-num';
    el.style.display = 'none';
    wrap.appendChild(el);
    dmgPool.push({ el, pos: new THREE.Vector3(), life: 0 });
  }
}
let dmgIdx = 0;
function spawnDamageNumber(pos, dmg, headshot) {
  const d = dmgPool[dmgIdx = (dmgIdx + 1) % dmgPool.length];
  d.pos.copy(pos);
  d.pos.x += (Math.random() - 0.5) * 0.3;
  d.life = 0.75;
  d.el.textContent = String(dmg);
  d.el.className = 'dmg-num' + (headshot ? ' headshot' : '');
  d.el.style.display = 'block';
}
function updateDamageNumbers(dt) {
  for (const d of dmgPool) {
    if (d.life <= 0) continue;
    d.life -= dt;
    if (d.life <= 0) { d.el.style.display = 'none'; continue; }
    d.pos.y += dt * 1.1;
    _v1.copy(d.pos).project(camera);
    if (_v1.z > 1) { d.el.style.display = 'none'; continue; }
    d.el.style.display = 'block';
    d.el.style.left = `${((_v1.x + 1) / 2) * window.innerWidth}px`;
    d.el.style.top = `${((1 - _v1.y) / 2) * window.innerHeight}px`;
    d.el.style.opacity = String(Math.min(1, d.life / 0.4));
  }
}

// ------------------------------------------------------------------------ HUD
function updateHUD() {
  const w = weapons[currentWeapon];
  $('hp-fill').style.width = `${Math.max(0, player.hp)}%`;
  $('hp-fill').classList.toggle('low', player.hp <= 32);
  $('hp-num').textContent = String(Math.ceil(Math.max(0, player.hp)));
  const mag = $('ammo-mag');
  mag.textContent = String(w.mag);
  mag.classList.toggle('empty', w.mag === 0);
  $('ammo-reserve').textContent = `/ ${w.reserve}`;
  $('weapon-name').textContent = reloading > 0 ? 'RELOADING' : w.name;
  $('slot-rifle').classList.toggle('active', currentWeapon === 'rifle');
  $('slot-pistol').classList.toggle('active', currentWeapon === 'pistol');
  $('medkit-count').textContent = String(player.medkits);
  updateWaveHUD();
}

const radarCtx = $('radar').getContext('2d');
function drawRadar() {
  const ctx = radarCtx;
  const S = 132, C = S / 2, scale = S / 86; // ~43m radius view
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath();
  ctx.arc(C, C, C - 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(24,16,10,0.85)';
  ctx.fillRect(0, 0, S, S);
  ctx.translate(C, C);
  ctx.rotate(player.yaw);
  // Roads + plaza.
  ctx.fillStyle = 'rgba(255,190,120,0.16)';
  for (const r of ROADS) {
    if (r.kind !== 'road') continue;
    ctx.fillRect((r.x - r.w / 2 - player.pos.x) * scale,
      (r.z - r.d / 2 - player.pos.z) * scale, r.w * scale, r.d * scale);
  }
  ctx.fillStyle = 'rgba(255,170,80,0.28)';
  ctx.fillRect((-14 - player.pos.x) * scale, (-14 - player.pos.z) * scale, 28 * scale, 28 * scale);
  // Pickups.
  for (const p of pickups) {
    if (!p.active) continue;
    ctx.fillStyle = p.type === 'medkit' ? '#3fe07f' : '#ffb35c';
    ctx.beginPath();
    ctx.arc((p.x - player.pos.x) * scale, (p.z - player.pos.z) * scale, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Creatures.
  for (const c of creatures) {
    if (c.state === 'death') continue;
    const rx = (c.group.position.x - player.pos.x) * scale;
    const rz = (c.group.position.z - player.pos.z) * scale;
    if (Math.hypot(rx, rz) > C - 5) continue;
    ctx.fillStyle = c.type === 'boss' ? '#ff2010' : '#ff4438';
    ctx.beginPath();
    ctx.arc(rx, rz, c.type === 'boss' ? 5 : c.type === 'brute' ? 3.6 : 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Player arrow (always pointing up = facing).
  ctx.fillStyle = '#fff3e0';
  ctx.beginPath();
  ctx.moveTo(C, C - 7); ctx.lineTo(C - 5, C + 5); ctx.lineTo(C + 5, C + 5);
  ctx.closePath();
  ctx.fill();
  // Range rings.
  ctx.strokeStyle = 'rgba(255,220,180,0.22)';
  for (const r of [22, 44]) {
    ctx.beginPath(); ctx.arc(C, C, r, 0, Math.PI * 2); ctx.stroke();
  }
}

// ------------------------------------------------------------------ game flow
let gameState = 'menu'; // menu | dropping | playing | paused | dead | win
let dropVel = new THREE.Vector3();
let waveDelayT = 0;

function resetMatch() {
  for (const c of creatures) scene.remove(c.group);
  creatures.length = 0;
  bossRef = null;
  for (let i = pickups.length - 1; i >= 0; i--) {
    if (pickups[i].temporary) {
      scene.remove(pickups[i].group);
      pickups.splice(i, 1);
    } else {
      pickups[i].active = true;
      pickups[i].group.visible = true;
    }
  }
  player.pos.set(DROP_START.x, DROP_START.y, DROP_START.z);
  player.vel.set(0, 0, 0);
  player.velY = 0;
  player.yaw = 0;
  player.pitch = -0.32;
  player.hp = 100;
  player.medkits = 1;
  player.crouch = false;
  crouchBtn.classList.remove('toggled');
  adsOn = false;
  adsBtn.classList.remove('toggled');
  adsAmount = 0;
  weapons.rifle.mag = 30; weapons.rifle.reserve = 120;
  weapons.pistol.mag = 12; weapons.pistol.reserve = 48;
  currentWeapon = 'rifle';
  rifleVM.group.visible = true;
  pistolVM.group.visible = false;
  reloading = 0; swapping = 0; triggerHeld = false;
  recoilPitch = 0; recoilYaw = 0; bloom = 0;
  stats.kills = 0; stats.headshots = 0; stats.shots = 0; stats.hits = 0;
  stats.elapsed = 0;
  waveIndex = -1;
  spawnQueue = [];
  $('boss-bar').classList.add('hidden');
  $('hurt-vignette').style.opacity = '0';
  updateHUD();
}

function startMatch() {
  audio.unlock();
  audio.setEnabled(settings.audio);
  resetMatch();
  gameState = 'dropping';
  canopy.visible = true;
  gunRig.visible = false;
  dropVel.set(0, -5.2, -4.2);
  $('menu').classList.add('hidden');
  $('pause-menu').classList.add('hidden');
  $('defeat').classList.add('hidden');
  $('victory').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('drop-hint').classList.remove('hidden');
  audio.startLoop('ambience_loop', 0.34);
  audio.startLoop('wind_loop', 0.75);
  stats.startTime = performance.now();
  updateHUD();
}

function landPlayer() {
  player.pos.y = groundHeightAt(player.pos.x, player.pos.z);
  player.velY = 0;
  player.grounded = true;
  canopy.visible = false;
  gunRig.visible = true;
  drawAnimT = 0.55;
  player.dipT = 0.32;
  gameState = 'playing';
  triggerHeld = false;
  triggerPressed = false;
  $('drop-hint').classList.add('hidden');
  audio.stopLoop('wind_loop');
  audio.play('landing_thud', 1);
  spawnDust(_v1.set(player.pos.x, player.pos.y + 0.15, player.pos.z), 42, 3.4, 1.7);
  waveDelayT = 1.1;
  showToast('PLAZA REACHED — HOLD THE DROP ZONE');
}

function damagePlayer(dmg) {
  if (gameState !== 'playing') return;
  player.hp -= dmg;
  player.hurtT = 0.55;
  player.shakeT = 0.3;
  audio.play('hurt_grunt', 0.85);
  updateHUD();
  if (player.hp <= 0) {
    player.hp = 0;
    gameState = 'dead';
    triggerHeld = false;
    audio.stopLoop('wind_loop');
    fillStats($('defeat-stats'));
    $('defeat-sub').textContent = `YOU FELL ON WAVE ${waveIndex + 1} OF 3`;
    setTimeout(() => $('defeat').classList.remove('hidden'), 700);
  }
}

function winMatch() {
  gameState = 'win';
  triggerHeld = false;
  fillStats($('victory-stats'));
  setTimeout(() => $('victory').classList.remove('hidden'), 600);
}

function fillStats(el) {
  const secs = Math.floor(stats.elapsed);
  const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const acc = stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0;
  el.innerHTML =
    `<span class="k">TIME</span><span class="v">${time}</span>` +
    `<span class="k">KILLS</span><span class="v">${stats.kills}</span>` +
    `<span class="k">HEADSHOTS</span><span class="v">${stats.headshots}</span>` +
    `<span class="k">ACCURACY</span><span class="v">${acc}%</span>`;
}

function pauseGame() {
  if (gameState !== 'playing' && gameState !== 'dropping') return;
  gameState = 'paused';
  triggerHeld = false;
  $('pause-menu').classList.remove('hidden');
  audio.pauseAll();
}
let pausedFrom = 'playing';
const _origPause = pauseGame;
pauseGame = function () {
  if (gameState !== 'playing' && gameState !== 'dropping') return;
  pausedFrom = gameState;
  _origPause();
};
function resumeGame() {
  if (gameState !== 'paused') return;
  gameState = pausedFrom;
  $('pause-menu').classList.add('hidden');
  audio.resumeLoops();
}
function quitToMenu() {
  gameState = 'menu';
  triggerHeld = false;
  canopy.visible = false;
  $('pause-menu').classList.add('hidden');
  $('defeat').classList.add('hidden');
  $('victory').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('menu').classList.remove('hidden');
  audio.stopLoop('wind_loop');
  audio.resumeLoops();
}

// Menu handlers registered early at top of file (V2 fix).

// ------------------------------------------------------------------- settings
function applyGraphics() {
  const preset = GFX_PRESETS[settings.gfx];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatio));
  sun.castShadow = preset.shadows;
  if (sun.shadow.mapSize.x !== preset.shadowSize) {
    sun.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  onResize();
  for (const segId of ['gfx-seg', 'gfx-seg-pause']) {
    for (const btn of $(segId).querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.gfx === settings.gfx);
    }
  }
}
// Settings handlers registered early at top of file (V2 fix).

// -------------------------------------------------------------------- resize
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  $('rotate-hint').classList.toggle('hidden', w >= h);
}
window.addEventListener('resize', onResize);

// ------------------------------------------------------------------ lifecycle
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (gameState === 'playing' || gameState === 'dropping') pauseGame();
    else audio.pauseAll();
  }
});
import('@capacitor/app')
  .then(({ App }) => {
    App.addListener('pause', () => {
      if (gameState === 'playing' || gameState === 'dropping') pauseGame();
      else audio.pauseAll();
    });
    App.addListener('resume', () => {
      if (gameState !== 'paused') audio.resumeLoops();
    });
  })
  .catch(() => { /* web build without native bridge */ });

// ---------------------------------------------------------------------- loop
const clock = new THREE.Clock();
let radarT = 0;
let menuOrbitT = 0;

function updatePlayer(dt) {
  // Movement input (joystick + WASD).
  let ix = input.joyX;
  let iz = input.joyY;
  if (input.keys.KeyW || input.keys.ArrowUp) iz += 1;
  if (input.keys.KeyS || input.keys.ArrowDown) iz -= 1;
  if (input.keys.KeyA || input.keys.ArrowLeft) ix -= 1;
  if (input.keys.KeyD || input.keys.ArrowRight) ix += 1;
  const mag = Math.min(1, Math.hypot(ix, iz));
  if (mag > 0.01) { ix = (ix / Math.hypot(ix, iz)) * mag; iz = (iz / Math.hypot(ix, iz)) * mag; }
  const sprint = (input.joyMag > 0.92 || input.keys.ShiftLeft || input.keys.ShiftRight) && iz > 0.3 && !player.crouch && adsAmount < 0.4;
  const speed = player.crouch ? 2.8 : adsAmount > 0.5 ? 3.3 : sprint ? 7.6 : 5.3;
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  // Forward = (-sin, -cos), right = (cos, -sin) in xz for yaw about Y.
  const tx = (-sin * iz + cos * ix) * speed;
  const tz = (-cos * iz - sin * ix) * speed;
  const accel = player.grounded ? 11 : 3.2;
  player.vel.x += (tx - player.vel.x) * Math.min(1, accel * dt);
  player.vel.z += (tz - player.vel.z) * Math.min(1, accel * dt);
  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  resolveCollisions(player.pos, player.radius, player.pos.y);

  // Vertical: gravity, ground/platforms/ramps.
  const ground = groundHeightAt(player.pos.x, player.pos.z);
  if (player.grounded) {
    if (ground >= player.pos.y - 0.02 && ground - player.pos.y <= 0.55) {
      player.pos.y = ground; // step / ramp follow
    } else if (ground < player.pos.y - 0.02) {
      player.grounded = false;
      player.velY = 0;
    } else {
      player.pos.y = ground;
    }
  }
  if (!player.grounded) {
    player.velY -= 19 * dt;
    player.pos.y += player.velY * dt;
    if (player.pos.y <= ground) {
      player.pos.y = ground;
      if (player.velY < -7) { player.dipT = 0.22; audio.play('landing_thud', 0.5); }
      player.velY = 0;
      player.grounded = true;
    }
  }

  // Head bob + eye height.
  const hSpeed = Math.hypot(player.vel.x, player.vel.z);
  if (player.grounded && hSpeed > 0.6) player.bobT += dt * hSpeed * 1.55;
  const targetEye = player.crouch ? 1.14 : 1.66;
  player.eyeH += (targetEye - player.eyeH) * Math.min(1, dt * 10);
  player.dipT = Math.max(0, player.dipT - dt);
  player.shakeT = Math.max(0, player.shakeT - dt);
  const bobY = Math.sin(player.bobT * 2) * 0.028 * Math.min(1, hSpeed / 5) * (1 - adsAmount * 0.8);
  const dipY = -Math.sin(Math.min(1, player.dipT / 0.32) * Math.PI) * 0.22;
  const shake = player.shakeT > 0 ? (Math.random() - 0.5) * 0.05 * (player.shakeT / 0.3) : 0;
  camera.position.set(
    player.pos.x + shake,
    player.pos.y + player.eyeH + bobY + dipY,
    player.pos.z + shake);
  recoilPitch *= Math.pow(0.0001, dt); // fast recovery
  recoilYaw *= Math.pow(0.0001, dt);
  camera.rotation.y = player.yaw + recoilYaw;
  camera.rotation.x = player.pitch + recoilPitch;
  camera.rotation.z = -ix * 0.012 + shake * 0.4;
  return hSpeed;
}

function updateWeapons(dt, hSpeed) {
  fireCooldown = Math.max(0, fireCooldown - dt);
  bloom = Math.max(0, bloom - dt * 0.045);
  adsAmount += ((adsOn && gameState === 'playing' ? 1 : 0) - adsAmount) * Math.min(1, dt * 11);
  const targetFov = 72 - adsAmount * (currentWeapon === 'rifle' ? 22 : 15);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 12);
    camera.updateProjectionMatrix();
  }
  if (reloading > 0) {
    reloading -= dt;
    if (reloading <= 0) {
      const w = weapons[currentWeapon];
      const need = w.magSize - w.mag;
      const take = Math.min(need, w.reserve);
      w.mag += take;
      w.reserve -= take;
      updateHUD();
    }
  }
  swapping = Math.max(0, swapping - dt);
  drawAnimT = Math.max(0, drawAnimT - dt);

  if (gameState === 'playing' && swapping <= 0 && reloading <= 0 && fireCooldown <= 0) {
    const w = weapons[currentWeapon];
    if ((w.auto && triggerHeld) || triggerPressed) shoot();
  }
  triggerPressed = false;

  // Viewmodel pose: hip <-> ADS, sway, reload dip, swap/draw lower, kick.
  gunKick *= Math.pow(0.00001, dt);
  const swayX = Math.sin(player.bobT) * 0.012 * Math.min(1, hSpeed / 5);
  const swayY = Math.abs(Math.cos(player.bobT)) * 0.014 * Math.min(1, hSpeed / 5);
  const lower = (swapping > 0 ? Math.sin((swapping / 0.34) * Math.PI) * 0.34 : 0)
    + (drawAnimT > 0 ? (drawAnimT / 0.55) * 0.5 : 0)
    + (reloading > 0 ? Math.sin(Math.min(1, (weapons[currentWeapon].reloadTime - reloading) / weapons[currentWeapon].reloadTime) * Math.PI) * 0.13 : 0);
  const hipX = 0.24, hipY = -0.24, hipZ = -0.5;
  const adsX = 0, adsY = currentWeapon === 'rifle' ? -0.095 : -0.062, adsZ = -0.44;
  gunRig.position.set(
    hipX + (adsX - hipX) * adsAmount + swayX * (1 - adsAmount),
    hipY + (adsY - hipY) * adsAmount - swayY * (1 - adsAmount) - lower,
    hipZ + (adsZ - hipZ) * adsAmount + gunKick);
  gunRig.rotation.set(
    gunKick * 1.6 + lower * 0.7,
    (1 - adsAmount) * 0.045,
    0);
  // Magazine drop during reload.
  const vm = weapons[currentWeapon].vm;
  if (vm.mag) {
    const w = weapons[currentWeapon];
    const rk = reloading > 0
      ? Math.sin(Math.min(1, (w.reloadTime - reloading) / w.reloadTime) * Math.PI)
      : 0;
    vm.mag.position.y = (currentWeapon === 'rifle' ? -0.04 : -0.02) - rk * 0.17;
    vm.mag.rotation.x = rk * 0.35;
  }

  // Crosshair spread.
  const gap = 5 + bloom * 620 + (hSpeed > 1.2 ? 5 : 0) - adsAmount * 3.5;
  const lines = $('crosshair').children;
  lines[0].style.transform = `translateY(${-gap - 9}px)`;
  lines[1].style.transform = `translateY(${gap}px)`;
  lines[2].style.transform = `translateX(${-gap - 9}px)`;
  lines[3].style.transform = `translateX(${gap}px)`;
  if (hitmarkerT > 0) {
    hitmarkerT -= dt;
    if (hitmarkerT <= 0) $('hitmarker').style.opacity = '0';
  }
}

function updateDrop(dt) {
  // Steer with joystick (relative to view yaw), glide toward the plaza.
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  const steerX = (-sin * input.joyY + cos * input.joyX) * 7;
  const steerZ = (-cos * input.joyY - sin * input.joyX) * 7;
  const toPlazaX = (0 - player.pos.x) * 0.16;
  const toPlazaZ = (2 - player.pos.z) * 0.16;
  dropVel.x += ((steerX + toPlazaX) - dropVel.x) * Math.min(1, dt * 1.4);
  dropVel.z += ((steerZ + toPlazaZ) - dropVel.z) * Math.min(1, dt * 1.4);
  const ground = groundHeightAt(player.pos.x, player.pos.z);
  const alt = player.pos.y - ground;
  const targetSink = alt < 7 ? -2.1 : -5.4; // flare near the ground
  dropVel.y += (targetSink - dropVel.y) * Math.min(1, dt * 1.8);
  player.pos.addScaledVector(dropVel, dt);
  player.pos.x = Math.max(WORLD.min, Math.min(WORLD.max, player.pos.x));
  player.pos.z = Math.max(WORLD.min, Math.min(WORLD.max, player.pos.z));
  audio.setLoopVolume('wind_loop', 0.35 + Math.min(0.55, Math.abs(dropVel.y) / 9));

  camera.position.set(player.pos.x, player.pos.y + 1.66, player.pos.z);
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;
  camera.rotation.z = Math.sin(clock.elapsedTime * 0.9) * 0.02 - input.joyX * 0.05;
  canopy.position.set(player.pos.x, player.pos.y + 1.55, player.pos.z);
  canopy.rotation.z = Math.sin(clock.elapsedTime * 0.9 + 0.6) * 0.045 - input.joyX * 0.09;
  canopy.rotation.x = Math.cos(clock.elapsedTime * 0.7) * 0.035;

  if (alt <= 0.05) landPlayer();
}

function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    if (!p.active) {
      p.respawnT -= dt;
      if (p.respawnT <= 0 && !p.temporary) {
        p.active = true;
        p.group.visible = true;
      }
      continue;
    }
    p.boxMesh.rotation.y += dt * 1.8;
    p.boxMesh.position.y = 0.55 + Math.sin(clock.elapsedTime * 2.6 + p.phase) * 0.09;
    p.ring.rotation.z += dt * 1.2;
    const d = Math.hypot(player.pos.x - p.x, player.pos.z - p.z);
    if (gameState === 'playing' && d < 1.35 && player.pos.y < 2.2) {
      p.active = false;
      p.group.visible = false;
      p.respawnT = 26;
      audio.play('pickup', 0.85);
      if (p.type === 'medkit') {
        player.medkits = Math.min(4, player.medkits + 1);
        showToast('MEDKIT +1');
      } else {
        weapons.rifle.reserve += 60;
        weapons.pistol.reserve += 24;
        showToast('AMMO +60 / +24');
      }
      updateHUD();
      if (p.temporary) {
        scene.remove(p.group);
        pickups.splice(i, 1);
      }
    }
  }
}

function updateParticles(dt) {
  if (muzzleFlashT > 0) {
    muzzleFlashT -= dt;
    if (muzzleFlashT <= 0) muzzleFlash.visible = false;
  }
  muzzleLight.intensity *= Math.pow(0.000001, dt);
  for (const s of sparkPool) {
    if (s.life <= 0) continue;
    s.life -= dt;
    s.sp.position.addScaledVector(s.vel, dt);
    s.sp.material.opacity = Math.max(0, s.life / 0.16);
    if (s.life <= 0) s.sp.visible = false;
  }
  for (const t of tracerPool) {
    if (t.life <= 0) continue;
    t.life -= dt;
    t.line.material.opacity = Math.max(0, (t.life / 0.07) * 0.85);
    if (t.life <= 0) t.line.visible = false;
  }
  for (const s of shellPool) {
    if (s.life <= 0) continue;
    s.life -= dt;
    s.vel.y -= 9.5 * dt;
    s.m.position.addScaledVector(s.vel, dt);
    s.m.rotation.x += s.spin.x * dt;
    s.m.rotation.y += s.spin.y * dt;
    if (s.life <= 0) s.m.visible = false;
  }
  let dustDirty = false;
  for (let i = 0; i < DUST_N; i++) {
    if (dustLife[i] <= 0) continue;
    dustDirty = true;
    dustLife[i] -= dt;
    dustVel[i * 3] *= (1 - dt * 1.6);
    dustVel[i * 3 + 2] *= (1 - dt * 1.6);
    dustVel[i * 3 + 1] += dt * 0.55;
    dustPos[i * 3] += dustVel[i * 3] * dt;
    dustPos[i * 3 + 1] += dustVel[i * 3 + 1] * dt;
    dustPos[i * 3 + 2] += dustVel[i * 3 + 2] * dt;
    if (dustLife[i] <= 0) dustPos[i * 3 + 1] = -50;
  }
  if (dustDirty) dustGeo.getAttribute('position').needsUpdate = true;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());

  if (gameState === 'menu') {
    menuOrbitT += dt * 0.045;
    camera.position.set(Math.sin(menuOrbitT) * 34, 15, Math.cos(menuOrbitT) * 34);
    camera.lookAt(0, 2, 0);
    gunRig.visible = false;
  } else if (gameState === 'dropping') {
    stats.elapsed += dt;
    updateDrop(dt);
    updateParticles(dt);
  } else if (gameState === 'playing') {
    stats.elapsed += dt;
    const hSpeed = updatePlayer(dt);
    updateWeapons(dt, hSpeed);
    updateCreatures(dt);
    updatePickups(dt);
    updateParticles(dt);
    updateDamageNumbers(dt);

    // Wave spawning / progression.
    if (waveDelayT > 0) {
      waveDelayT -= dt;
      if (waveDelayT <= 0) startWave(0);
    } else if (spawnQueue.length > 0) {
      spawnTimer -= dt;
      const alive = creatures.filter((c) => c.state !== 'death').length;
      if (spawnTimer <= 0 && alive < 13) {
        spawnCreature(spawnQueue.shift());
        spawnTimer = 0.75;
        updateWaveHUD();
      }
    } else if (waveIndex >= 0 && enemiesLeft() === 0) {
      if (waveIndex >= 2) {
        winMatch();
      } else {
        betweenWavesT += dt;
        if (betweenWavesT > 2.6) {
          betweenWavesT = 0;
          weapons.rifle.reserve += 45;
          showToast('WAVE CLEARED — AMMO +45');
          audio.play('pickup', 0.7);
          startWave(waveIndex + 1);
          updateHUD();
        }
      }
    }

    // Hurt vignette: flash on hit + pulse at low HP.
    player.hurtT = Math.max(0, player.hurtT - dt);
    const lowPulse = player.hp <= 32
      ? 0.34 + Math.sin(clock.elapsedTime * 5) * 0.14 : 0;
    $('hurt-vignette').style.opacity =
      String(Math.min(0.95, player.hurtT * 1.5 + lowPulse));

    radarT -= dt;
    if (radarT <= 0) {
      radarT = 0.1;
      drawRadar();
    }
  } else if (gameState === 'dead' || gameState === 'win') {
    updateCreatures(dt);
    updateParticles(dt);
    if (gameState === 'dead') {
      camera.position.y += (player.pos.y + 0.55 - camera.position.y) * Math.min(1, dt * 2.2);
      camera.rotation.z += (0.55 - camera.rotation.z) * Math.min(1, dt * 2.2);
      $('hurt-vignette').style.opacity = '0.9';
    }
  }
  // paused: render the frozen frame only.

  // Sun shadow frustum follows the player.
  const focus = gameState === 'menu' ? _v1.set(0, 0, 0) : player.pos;
  sun.position.set(focus.x - 55, 62, focus.z - 30);
  sun.target.position.set(focus.x, 0, focus.z);

  renderer.render(scene, camera);
}

applyGraphics();
updateHUD();
onResize();
animate();
