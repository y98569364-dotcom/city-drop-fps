// CITY DROP: OUTBREAK — pure layout data.
// Shared by the game (src/main.js) and any spatial audit. No Three.js here.
//
// Coordinate system: x = east, z = south, y = up. Ground level is y = 0.
// City = 3x3 blocks (28m each, centres at -40 / 0 / +40 on both axes),
// 12m roads between blocks (centres at -20 / +20), 8m perimeter road.
// The centre block is the open plaza the player drops into.
// Buildings are placed ONLY inside outer blocks (inset >= 1m from block
// edges), so building/road overlap is zero by construction.

export const WORLD = {
  min: -60,
  max: 60,
  blockCenters: [-40, 0, 40],
  blockHalf: 14,
  roadCenters: [-20, 20],
  roadWidth: 12,
  plazaHalf: 14,
};

// Road rectangles: {x, z} = centre, {w, d} = size, kind = surface texture.
export const ROADS = [];
for (const c of WORLD.roadCenters) {
  ROADS.push({ x: c, z: 0, w: WORLD.roadWidth, d: 124, kind: 'road' });
  ROADS.push({ x: 0, z: c, w: 124, d: WORLD.roadWidth, kind: 'road' });
}
// Perimeter ring road (block edge 54 -> world edge 62).
ROADS.push({ x: 0, z: -58, w: 124, d: 8, kind: 'road' });
ROADS.push({ x: 0, z: 58, w: 124, d: 8, kind: 'road' });
ROADS.push({ x: -58, z: 0, w: 8, d: 124, kind: 'road' });
ROADS.push({ x: 58, z: 0, w: 8, d: 124, kind: 'road' });
// Intersections get their own texture, drawn just above the asphalt.
for (const x of WORLD.roadCenters) {
  for (const z of WORLD.roadCenters) {
    ROADS.push({ x, z, w: WORLD.roadWidth, d: WORLD.roadWidth, kind: 'intersection' });
  }
}

// Sidewalk slabs under every block (plaza block gets plaza concrete instead).
export const SIDEWALKS = [];
for (const cx of WORLD.blockCenters) {
  for (const cz of WORLD.blockCenters) {
    if (cx === 0 && cz === 0) continue;
    SIDEWALKS.push({ x: cx, z: cz, w: 28, d: 28 });
  }
}
export const PLAZA = { x: 0, z: 0, w: 28, d: 28 };

// ---------------------------------------------------------------- buildings
const FACADE_TEXTURES = [
  'building_apartment',
  'building_commercial',
  'building_shopfront',
  'building_warehouse',
];

// Building patterns inside one 28x28 block: [dx, dz, w, d, h].
// Every pattern keeps |dx| + w/2 <= 13 and |dz| + d/2 <= 13 (1m sidewalk
// inset) and leaves 1.8m-3m alleyways between neighbouring buildings.
const BLOCK_PATTERNS = [
  [[-6.5, -3, 12, 19, 22], [6.8, 4, 11, 15, 16], [6.8, -9.5, 11, 7, 9]],
  [[-7, 6, 11, 14, 18], [6, -6, 13, 15, 26], [-7, -8, 11, 9, 11]],
  [[0, -7, 20, 11, 20], [-7, 6.5, 11, 12, 14], [7, 6.5, 11, 12, 17]],
  [[-6, -6, 13, 13, 24], [7, -7, 10, 11, 15], [-6, 7.5, 13, 10, 12], [7, 6, 10, 13, 19]],
];

function rotatePatternEntry([dx, dz, w, d, h], rot) {
  // rot = number of 90-degree turns about the block centre.
  for (let i = 0; i < rot; i++) {
    const ndx = -dz;
    const ndz = dx;
    dx = ndx; dz = ndz;
    const t = w; w = d; d = t;
  }
  return [dx, dz, w, d, h];
}

export const BUILDINGS = [];
{
  let blockIndex = 0;
  for (const cx of WORLD.blockCenters) {
    for (const cz of WORLD.blockCenters) {
      if (cx === 0 && cz === 0) continue; // central plaza stays open
      const pattern = BLOCK_PATTERNS[blockIndex % BLOCK_PATTERNS.length];
      const rot = blockIndex % 4;
      pattern.forEach((entry, i) => {
        const [dx, dz, w, d, h] = rotatePatternEntry(entry, rot);
        BUILDINGS.push({
          x: cx + dx,
          z: cz + dz,
          w, d, h,
          texture: FACADE_TEXTURES[(blockIndex + i) % FACADE_TEXTURES.length],
        });
      });
      blockIndex++;
    }
  }
}

// --------------------------------------------------------------------- props
// Footprint/height per prop type (metres, before per-prop scale).
export const PROP_SIZES = {
  prop_crate: { w: 1.15, h: 1.15, d: 1.15 },
  prop_ammo_box: { w: 0.75, h: 0.45, d: 0.55 },
  prop_road_barrier: { w: 2.1, h: 0.9, d: 0.55 },
  prop_oil_barrel: { w: 0.68, h: 1.0, d: 0.68 },
  prop_dustbin: { w: 0.72, h: 1.05, d: 0.72 },
  prop_bollard: { w: 0.36, h: 0.92, d: 0.36 },
  prop_barricade: { w: 2.3, h: 1.15, d: 0.6 },
  prop_medkit: { w: 0.58, h: 0.42, d: 0.58 },
};

// Props are grounded (y = 0) on sidewalks, plaza corners and road edges.
// The plaza spawn lane (|x| < 4 around the drop point) is kept clear.
export const PROPS = [];
function prop(type, x, z, rotY = 0, scale = 1) {
  PROPS.push({ type, x, z, rotY, scale, y: 0 });
}

// Plaza corner cover clusters.
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    prop('prop_crate', sx * 11.2, sz * 11.2, sx * sz * 0.4);
    prop('prop_crate', sx * 9.9, sz * 11.6, 0.2, 0.85);
    prop('prop_oil_barrel', sx * 11.8, sz * 9.6);
    prop('prop_barricade', sx * 8.2, sz * 12.3, sz > 0 ? 0 : Math.PI);
    prop('prop_dustbin', sx * 12.6, sz * 12.6);
  }
}
// Plaza entrance bollards (flanking the lanes, never blocking them).
for (const s of [-1, 1]) {
  prop('prop_bollard', -3.6, s * 14.6); prop('prop_bollard', 3.6, s * 14.6);
  prop('prop_bollard', s * 14.6, -3.6); prop('prop_bollard', s * 14.6, 3.6);
  prop('prop_road_barrier', s * 15.4, -8, Math.PI / 2);
  prop('prop_road_barrier', s * 15.4, 8, Math.PI / 2);
  prop('prop_road_barrier', -8, s * 15.4);
  prop('prop_road_barrier', 8, s * 15.4);
}
// Road-edge cover along the inner roads.
const roadEdgeSpots = [-46, -34, -8, 8, 34, 46];
for (const t of roadEdgeSpots) {
  prop('prop_crate', -25.1, t, 0.3);
  prop('prop_oil_barrel', 25.1, t + 2);
  prop('prop_barricade', t, -25.1);
  prop('prop_crate', t + 2, 25.1, -0.25);
  prop('prop_dustbin', -14.9, t - 3);
  prop('prop_oil_barrel', 14.9, t - 3);
}
// Sidewalk clutter near block corners.
for (const cx of WORLD.blockCenters) {
  for (const cz of WORLD.blockCenters) {
    if (cx === 0 && cz === 0) continue;
    const sx = Math.sign(cx) || 1;
    const sz = Math.sign(cz) || 1;
    prop('prop_dustbin', cx - sx * 13.2, cz - sz * 13.2);
    prop('prop_crate', cx - sx * 12.4, cz + sz * 13.1, 0.5, 0.9);
    prop('prop_ammo_box', cx + sx * 13.1, cz - sz * 12.5, 0.4);
    prop('prop_bollard', cx - sx * 13.4, cz - sz * 10);
  }
}

// --------------------------------------------------------------------- trees
export const TREES = [];
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    TREES.push({ x: sx * 12.8, z: sz * 6.5, scale: 1.05, rotY: sx * 1.3 });
    TREES.push({ x: sx * 6.5, z: sz * 12.8, scale: 0.95, rotY: sz * 2.1 });
  }
}
for (const t of [-48, -32, 32, 48]) {
  TREES.push({ x: -14.6, z: t, scale: 1, rotY: t * 0.1 });
  TREES.push({ x: 14.6, z: -t, scale: 1.1, rotY: t * 0.07 });
  TREES.push({ x: t, z: 14.6, scale: 0.92, rotY: t * 0.13 });
  TREES.push({ x: -t, z: -14.6, scale: 1.02, rotY: t * 0.05 });
}

// ---------------------------------------------------------------------- cars
// Wrecked cars parked/driven into the roads, offset to one lane.
export const CARS = [
  { x: 17.6, z: -38, rotY: 0.06, tint: 0x8a4a3a },
  { x: -22.4, z: 33, rotY: Math.PI - 0.1, tint: 0x4a5a6a },
  { x: -37, z: -22.4, rotY: Math.PI / 2 + 0.08, tint: 0x6a6a52 },
  { x: 41, z: 17.6, rotY: -Math.PI / 2 - 0.05, tint: 0x7a3a3a },
  { x: -17.6, z: -47, rotY: -0.14, tint: 0x555f6b },
  { x: 22.4, z: 47, rotY: Math.PI + 0.12, tint: 0x8a7a4a },
  { x: 47, z: -17.6, rotY: Math.PI / 2, tint: 0x4f6355 },
  { x: -47, z: 22.4, rotY: -Math.PI / 2 + 0.1, tint: 0x74584a },
];
export const CAR_SIZE = { w: 1.9, h: 1.5, d: 4.5 };

// ------------------------------------------------------- platforms and ramps
// Low elevated platforms (plaza stage + side decks) with walk-up ramps.
// dir = direction you walk to ascend the ramp.
export const PLATFORMS = [
  { x: 0, z: -10.8, w: 11, d: 4.4, h: 0.95 },
  { x: 10.8, z: 2.5, w: 4.4, d: 8, h: 0.95 },
  { x: -10.8, z: -2.5, w: 4.4, d: 8, h: 0.95 },
  { x: 0, z: 11.4, w: 7, d: 3.4, h: 0.6 },
];
export const RAMPS = [
  { x: 0, z: -7.3, w: 4.2, d: 2.6, h: 0.95, dir: '-z' },
  { x: 7.3, z: 2.5, w: 2.6, d: 4.2, h: 0.95, dir: '+x' },
  { x: -7.3, z: -2.5, w: 2.6, d: 4.2, h: 0.95, dir: '-x' },
  { x: 0, z: 8.6, w: 3.6, d: 2.2, h: 0.6, dir: '+z' },
];

// ------------------------------------------------------------------- pickups
export const PICKUPS = [
  { type: 'medkit', x: 10.8, z: -10.8 },
  { type: 'ammo', x: -10.8, z: 10.8 },
  { type: 'ammo', x: 10.8, z: 10.8 },
  { type: 'medkit', x: -10.8, z: -10.8 },
  { type: 'ammo', x: 20, z: -20 },
  { type: 'medkit', x: -20, z: 20 },
  { type: 'ammo', x: -20, z: -38 },
  { type: 'ammo', x: 38, z: 20 },
  { type: 'medkit', x: 20, z: 38 },
  { type: 'medkit', x: -38, z: -20 },
];

// -------------------------------------------------------------------- spawns
export const PLAYER_SPAWN = { x: 0, z: 4, yaw: 0 }; // yaw 0 faces -z (north)
export const DROP_START = { x: 0, y: 56, z: 30 };

export const CREATURE_SPAWNS = [
  { x: 20, z: -56 }, { x: -20, z: -56 }, { x: 20, z: 56 }, { x: -20, z: 56 },
  { x: -56, z: -20 }, { x: 56, z: -20 }, { x: -56, z: 20 }, { x: 56, z: 20 },
  { x: 20, z: -20 }, { x: -20, z: -20 }, { x: 20, z: 20 }, { x: -20, z: 20 },
  { x: 0, z: -58 }, { x: 0, z: 58 }, { x: -58, z: 0 }, { x: 58, z: 0 },
];
