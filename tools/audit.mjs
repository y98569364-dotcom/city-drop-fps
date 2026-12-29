#!/usr/bin/env node
// CITY DROP: OUTBREAK — asset + spatial audit. No dependencies.
// Run from project root:  node tools/audit.mjs
// Exits non-zero if any check FAILs. Tolerant of missing game code:
// missing src/layout.js etc. are reported as FAIL items, never a crash.
//
// Expected layout contract (src/layout.js, plain data exports):
//   ROADS, BUILDINGS : arrays of rects. Rect forms accepted:
//                      {x, z, w, d[, rot]}        (x/z = centre, rot = radians about Y)
//                      {x, z, width, depth[, rotation]}
//                      {minX, maxX, minZ, maxZ}   (axis-aligned corners)
//                      {x1, z1, x2, z2}           (opposite corners)
//   PROPS            : [{x, y?, z, grounded?}]    (y defaults to 0)
//   TREES, PICKUPS   : arrays (counted; pickups also spawn-checked if x/z present)
//   PLAYER_SPAWN     : {x, z} or [x, z]
//   CREATURE_SPAWNS  : [{x, z}, ...] or grouped object of such arrays
//   WORLD_BOUNDS / WORLD_SIZE / MAP_SIZE (optional): {minX,maxX,minZ,maxZ}
//                      or a number (half-extent). If absent, world bounds are
//                      derived from the union of road + building extents.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IMG_DIR = join(ROOT, 'public/assets/images');
const PROPS_DIR = join(IMG_DIR, 'props');
const AUDIO_DIR = join(ROOT, 'public/assets/audio');
const SRC_DIR = join(ROOT, 'src');
const INDEX_HTML = join(ROOT, 'index.html');
const LAYOUT_JS = join(SRC_DIR, 'layout.js');

const STEP1_IMAGES = [
  'sky_dusk.jpg', 'title_bg.jpg',
  'road_asphalt.png', 'road_intersection.png', 'sidewalk_tiles.png', 'plaza_concrete.png',
  'building_apartment.png', 'building_commercial.png', 'building_shopfront.png', 'building_warehouse.png',
  'props_street_sheet.png', 'props_cover_atlas.png', 'prop_tree_foliage_alpha.png',
  'car_wreck_side.png', 'car_wreck_front.png',
  'weapon_ar_side.png', 'weapon_ar_metal_tile.png',
  'creature_runner_turnaround.png', 'creature_brute_turnaround.png', 'creature_boss_turnaround.png',
  'creature_skin_tile.png', 'parachute_canopy.png',
  'muzzle_flash_alpha.png', 'hit_spark_alpha.png', 'blood_vignette_alpha.png',
];

const PBR_BASES = [
  'road_asphalt', 'road_intersection', 'sidewalk_tiles', 'plaza_concrete',
  'building_apartment', 'building_commercial', 'building_shopfront', 'building_warehouse',
  'weapon_ar_metal_tile', 'creature_skin_tile',
];

const AUDIO_FILES = [
  'wind_loop', 'landing_thud', 'rifle_fire', 'pistol_fire', 'reload', 'dry_fire',
  'hitmarker', 'headshot', 'creature_snarl', 'runner_scream', 'brute_thump',
  'boss_roar', 'hurt_grunt', 'heal_chime', 'pickup', 'ambience_loop',
].map((n) => `${n}.mp3`);

const EXPECTED_SLICED_PROPS = 8;
const SPAWN_CLEARANCE_M = 3;

// ---------------------------------------------------------------- results
const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), detail: detail || '' });
}
const listDir = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile()) : []);

function walkTextFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTextFiles(p));
    else if (/\.(js|mjs|ts|html|css|json)$/i.test(entry.name)) out.push(p);
  }
  return out;
}

// ------------------------------------------------------------ asset checks
const imageFiles = listDir(IMG_DIR);
const missingImages = STEP1_IMAGES.filter((f) => !imageFiles.includes(f));
check(
  `Step-1 images present (${STEP1_IMAGES.length - missingImages.length}/${STEP1_IMAGES.length})`,
  missingImages.length === 0,
  missingImages.length ? `missing: ${missingImages.join(', ')}` : 'all 25 in public/assets/images/',
);

const srcFiles = walkTextFiles(SRC_DIR);
const codeFiles = [...srcFiles, ...(existsSync(INDEX_HTML) ? [INDEX_HTML] : [])];
const codeText = codeFiles.map((f) => readFileSync(f, 'utf8')).join('\n');

if (codeFiles.length === 0) {
  check('Step-1 images referenced in src/** or index.html (0/25)', false,
    'no src/** or index.html found yet — game code not present');
} else {
  const unreferenced = [];
  const stemOnly = [];
  for (const f of STEP1_IMAGES) {
    if (codeText.includes(f)) continue;
    const stem = f.slice(0, -extname(f).length);
    if (codeText.includes(stem)) stemOnly.push(f);
    else unreferenced.push(f);
  }
  check(
    `Step-1 images referenced in src/** or index.html (${STEP1_IMAGES.length - unreferenced.length}/${STEP1_IMAGES.length})`,
    unreferenced.length === 0,
    [
      unreferenced.length ? `unreferenced: ${unreferenced.join(', ')}` : 'every image is loaded/used',
      stemOnly.length ? `referenced by stem only (built filename?): ${stemOnly.join(', ')}` : '',
    ].filter(Boolean).join('; '),
  );
}

// Derived PBR maps: <base>_normal.* and <base>_roughness.* (any image ext)
const missingDerived = [];
for (const base of PBR_BASES) {
  for (const suffix of ['_normal', '_roughness']) {
    if (!imageFiles.some((f) => f.startsWith(base + suffix + '.'))) missingDerived.push(base + suffix);
  }
}
check(
  `Derived PBR maps present (${PBR_BASES.length * 2 - missingDerived.length}/${PBR_BASES.length * 2})`,
  missingDerived.length === 0,
  missingDerived.length ? `missing: ${missingDerived.join(', ')}` : '_normal + _roughness for all 10 bases',
);

const slicedProps = listDir(PROPS_DIR).filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f));
check(
  `Sliced prop images in public/assets/images/props/ (${slicedProps.length}/${EXPECTED_SLICED_PROPS})`,
  slicedProps.length >= EXPECTED_SLICED_PROPS,
  slicedProps.length ? slicedProps.join(', ') : 'props/ directory missing or empty',
);

const audioFiles = listDir(AUDIO_DIR);
const missingAudio = AUDIO_FILES.filter((f) => !audioFiles.includes(f));
check(
  `Audio files present (${AUDIO_FILES.length - missingAudio.length}/${AUDIO_FILES.length})`,
  missingAudio.length === 0,
  missingAudio.length ? `missing: ${missingAudio.join(', ')}` : 'all 16 mp3 in public/assets/audio/',
);

// ------------------------------------------------------- code hygiene scan
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{203C}\u{2049}\u{3030}\u{303D}\u{3297}\u{3299}]/gu;
const URL_RE = /https?:\/\/[^\s"'`)<]+/g;
let emojiHits = 0;
let urlHits = [];
for (const f of codeFiles) {
  const text = readFileSync(f, 'utf8');
  emojiHits += (text.match(EMOJI_RE) || []).length;
  for (const m of text.match(URL_RE) || []) urlHits.push(`${f.slice(ROOT.length + 1)}: ${m}`);
}
check(
  `Unicode emojis in src/** + index.html (${emojiHits} found, want 0)`,
  codeFiles.length > 0 && emojiHits === 0,
  codeFiles.length === 0 ? 'no src/** or index.html to scan yet' : (emojiHits ? 'remove emojis (use image/SVG icons)' : 'clean'),
);
check(
  `External http/https URLs in src/** + index.html (${urlHits.length} found, want 0)`,
  codeFiles.length > 0 && urlHits.length === 0,
  codeFiles.length === 0 ? 'no src/** or index.html to scan yet'
    : (urlHits.length ? urlHits.slice(0, 8).join('; ') + (urlHits.length > 8 ? ` (+${urlHits.length - 8} more)` : '') : 'fully offline, no external URLs'),
);

// ------------------------------------------------------------ spatial audit
function toRect(r) {
  if (!r || typeof r !== 'object') return null;
  if ([r.minX, r.maxX, r.minZ, r.maxZ].every(Number.isFinite)) {
    return { cx: (r.minX + r.maxX) / 2, cz: (r.minZ + r.maxZ) / 2, hw: Math.abs(r.maxX - r.minX) / 2, hd: Math.abs(r.maxZ - r.minZ) / 2, rot: 0 };
  }
  if ([r.x1, r.z1, r.x2, r.z2].every(Number.isFinite)) {
    return { cx: (r.x1 + r.x2) / 2, cz: (r.z1 + r.z2) / 2, hw: Math.abs(r.x2 - r.x1) / 2, hd: Math.abs(r.z2 - r.z1) / 2, rot: 0 };
  }
  const cx = r.cx ?? r.x, cz = r.cz ?? r.z;
  const w = r.w ?? r.width ?? r.sizeX, d = r.d ?? r.depth ?? r.sizeZ;
  if (![cx, cz, w, d].every(Number.isFinite)) return null;
  return { cx, cz, hw: Math.abs(w) / 2, hd: Math.abs(d) / 2, rot: r.rot ?? r.rotY ?? r.rotation ?? r.rotationY ?? 0 };
}
function rectCorners(r) {
  const c = Math.cos(r.rot), s = Math.sin(r.rot);
  return [[-r.hw, -r.hd], [r.hw, -r.hd], [r.hw, r.hd], [-r.hw, r.hd]]
    .map(([x, z]) => [r.cx + x * c - z * s, r.cz + x * s + z * c]);
}
// Separating-axis test for two (possibly rotated) rects; touching edges OK.
function rectsOverlap(a, b) {
  const EPS = 1e-6;
  const polys = [rectCorners(a), rectCorners(b)];
  const axes = [];
  for (const r of [a, b]) {
    axes.push([Math.cos(r.rot), Math.sin(r.rot)], [-Math.sin(r.rot), Math.cos(r.rot)]);
  }
  for (const [ax, az] of axes) {
    const proj = polys.map((poly) => poly.map(([x, z]) => x * ax + z * az));
    const [aMin, aMax] = [Math.min(...proj[0]), Math.max(...proj[0])];
    const [bMin, bMax] = [Math.min(...proj[1]), Math.max(...proj[1])];
    if (aMax <= bMin + EPS || bMax <= aMin + EPS) return false;
  }
  return true;
}
function pointInRect(px, pz, r) {
  const dx = px - r.cx, dz = pz - r.cz;
  const c = Math.cos(-r.rot), s = Math.sin(-r.rot);
  return Math.abs(dx * c - dz * s) <= r.hw && Math.abs(dx * s + dz * c) <= r.hd;
}
function pointRectDistance(px, pz, r) {
  const dx = px - r.cx, dz = pz - r.cz;
  const c = Math.cos(-r.rot), s = Math.sin(-r.rot);
  const lx = Math.abs(dx * c - dz * s) - r.hw;
  const lz = Math.abs(dx * s + dz * c) - r.hd;
  return Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
}
const toPoint = (p) => {
  if (Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite)) return { x: p[0], z: p[p.length - 1] };
  if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) return { x: p.x, z: p.z };
  return null;
};
function flattenPoints(v, out = []) {
  const p = toPoint(v);
  if (p) { out.push(p); return out; }
  if (Array.isArray(v)) v.forEach((i) => flattenPoints(i, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((i) => flattenPoints(i, out));
  return out;
}

async function spatialAudit() {
  if (!existsSync(LAYOUT_JS)) {
    check('Spatial audit (src/layout.js)', false, 'src/layout.js missing yet — game code not present');
    return;
  }
  let layout;
  try {
    layout = await import(pathToFileURL(LAYOUT_JS).href);
  } catch (err) {
    check('Spatial audit (src/layout.js)', false, `layout.js failed to import: ${err.message}`);
    return;
  }
  const roads = (layout.ROADS || []).map(toRect).filter(Boolean);
  const buildings = (layout.BUILDINGS || []).map(toRect).filter(Boolean);
  const props = Array.isArray(layout.PROPS) ? layout.PROPS : [];
  const trees = Array.isArray(layout.TREES) ? layout.TREES : [];
  const pickups = Array.isArray(layout.PICKUPS) ? layout.PICKUPS : [];
  const spawn = toPoint(layout.PLAYER_SPAWN);
  const creatureSpawns = flattenPoints(layout.CREATURE_SPAWNS || []);

  check(
    `Layout exports present (roads ${roads.length}, buildings ${buildings.length}, props ${props.length}, trees ${trees.length}, pickups ${pickups.length}, creature spawns ${creatureSpawns.length})`,
    roads.length > 0 && buildings.length > 0 && Boolean(spawn) && creatureSpawns.length > 0,
    spawn ? `player spawn (${spawn.x}, ${spawn.z})` : 'PLAYER_SPAWN missing/unparseable',
  );

  let overlaps = 0;
  const overlapPairs = [];
  buildings.forEach((b, bi) => roads.forEach((r, ri) => {
    if (rectsOverlap(b, r)) { overlaps++; if (overlapPairs.length < 6) overlapPairs.push(`building[${bi}] x road[${ri}]`); }
  }));
  check(`Buildings overlapping roads (${overlaps} found, want 0)`, overlaps === 0,
    overlaps ? overlapPairs.join('; ') : 'no building intrudes on a road');

  const floating = props.filter((p) => Number.isFinite(p?.y) && Math.abs(p.y) > 0.01 && !p.grounded);
  check(`Floating props (${floating.length} found, want 0)`, floating.length === 0,
    floating.length ? `props with y!=0 and no grounded flag: ${floating.map((p) => `(${p.x},${p.y},${p.z})`).join(' ')}`
      : 'every prop at y=0 or flagged grounded');

  if (spawn) {
    const nearProps = props.filter((p) => Number.isFinite(p?.x) && Math.hypot(p.x - spawn.x, p.z - spawn.z) < SPAWN_CLEARANCE_M);
    const nearBuildings = buildings.filter((b) => pointRectDistance(spawn.x, spawn.z, b) < SPAWN_CLEARANCE_M);
    check(
      `Props/buildings within ${SPAWN_CLEARANCE_M}m of PLAYER_SPAWN (${nearProps.length + nearBuildings.length} found, want 0)`,
      nearProps.length + nearBuildings.length === 0,
      (nearProps.length || nearBuildings.length)
        ? `${nearProps.length} prop(s), ${nearBuildings.length} building(s) too close to spawn`
        : 'spawn area clear',
    );
  } else {
    check(`Props/buildings within ${SPAWN_CLEARANCE_M}m of PLAYER_SPAWN`, false, 'no PLAYER_SPAWN to measure from');
  }

  // World bounds: explicit export if present, else union of road/building extents.
  let bounds = null;
  let boundsSource = '';
  const wb = layout.WORLD_BOUNDS ?? layout.WORLD_SIZE ?? layout.MAP_SIZE ?? layout.BOUNDS ?? layout.WORLD;
  if (Number.isFinite(wb)) { bounds = { minX: -wb, maxX: wb, minZ: -wb, maxZ: wb }; boundsSource = 'exported half-extent'; }
  else if (wb && [wb.minX, wb.maxX, wb.minZ, wb.maxZ].every(Number.isFinite)) { bounds = wb; boundsSource = 'exported WORLD_BOUNDS'; }
  else if (wb && Number.isFinite(wb.min) && Number.isFinite(wb.max)) { bounds = { minX: wb.min, maxX: wb.max, minZ: wb.min, maxZ: wb.max }; boundsSource = 'exported WORLD {min,max}'; }
  else if (roads.length || buildings.length) {
    const corners = [...roads, ...buildings].flatMap(rectCorners);
    bounds = {
      minX: Math.min(...corners.map((c) => c[0])), maxX: Math.max(...corners.map((c) => c[0])),
      minZ: Math.min(...corners.map((c) => c[1])), maxZ: Math.max(...corners.map((c) => c[1])),
    };
    boundsSource = 'derived from road+building extents (no WORLD_BOUNDS export)';
  }
  if (bounds) {
    const outside = props.filter((p) => Number.isFinite(p?.x) &&
      (p.x < bounds.minX || p.x > bounds.maxX || p.z < bounds.minZ || p.z > bounds.maxZ));
    check(`Props outside world bounds (${outside.length} found, want 0)`, outside.length === 0,
      `bounds x[${bounds.minX.toFixed(1)}, ${bounds.maxX.toFixed(1)}] z[${bounds.minZ.toFixed(1)}, ${bounds.maxZ.toFixed(1)}], ${boundsSource}` +
      (outside.length ? `; outside: ${outside.map((p) => `(${p.x},${p.z})`).join(' ')}` : ''));
  } else {
    check('Props outside world bounds', false, 'no bounds derivable (no roads/buildings)');
  }

  const spawnsInBuildings = creatureSpawns.filter((s) => buildings.some((b) => pointInRect(s.x, s.z, b)));
  check(`Creature spawns inside buildings (${spawnsInBuildings.length} found, want 0)`,
    spawnsInBuildings.length === 0 && creatureSpawns.length > 0,
    creatureSpawns.length === 0 ? 'no CREATURE_SPAWNS exported'
      : spawnsInBuildings.length ? spawnsInBuildings.map((s) => `(${s.x},${s.z})`).join(' ') : 'all spawns in open ground');
}

await spatialAudit();

// ------------------------------------------------------------------- report
const pad = Math.max(...results.map((r) => r.name.length));
console.log('\nCITY DROP: OUTBREAK — audit\n' + '-'.repeat(pad + 12));
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name.padEnd(pad)}  ${r.detail}`);
}
const failed = results.filter((r) => !r.pass).length;
console.log('-'.repeat(pad + 12));
console.log(`${results.length - failed}/${results.length} checks passed${failed ? ` — ${failed} FAIL` : ' — ALL PASS'}\n`);
process.exit(failed ? 1 : 0);
