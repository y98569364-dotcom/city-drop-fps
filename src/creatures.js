// Sculpted creature meshes for CITY DROP: OUTBREAK.
// No image-to-3D and no flat boxes: each creature is a group of tapered
// torso / head / articulated arm + leg segments skinned with the
// creature_skin_tile PBR material, with glowing eyes and back spikes.
// The turnaround sheet for each type is used as a chest decal here and as
// the wave-banner / boss portrait in the HUD.

import * as THREE from 'three';

export const CREATURE_TYPES = {
  runner: { scale: 1.0, bulk: 0.82, hp: 60, speed: 4.6, damage: 12, radius: 0.42, eye: 0xffd9a0, tint: 0xb8a08a },
  brute: { scale: 1.42, bulk: 1.35, hp: 260, speed: 3.1, damage: 26, radius: 0.62, eye: 0xffa018, tint: 0x9a7a62 },
  boss: { scale: 2.05, bulk: 1.55, hp: 1100, speed: 2.7, damage: 42, radius: 0.85, eye: 0xff2020, tint: 0x8a5f52 },
};

function capsule(r, len, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), mat);
  m.castShadow = true;
  return m;
}

export function buildCreature(type, mats) {
  const cfg = CREATURE_TYPES[type];
  const s = cfg.scale;
  const b = cfg.bulk;
  const skin = mats.skin.clone();
  skin.color = new THREE.Color(cfg.tint);
  const dark = mats.dark;

  const group = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.98 * s;
  group.add(hips);

  // Pelvis + tapered torso leaning into the run.
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.24 * s * b, 10, 8), skin);
  pelvis.scale.set(1.15, 0.8, 0.9);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const torso = new THREE.Group();
  torso.position.y = 0.08 * s;
  hips.add(torso);
  const chest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.30 * s * b, 0.17 * s * b, 0.72 * s, 10), skin);
  chest.position.y = 0.36 * s;
  chest.scale.z = 0.78;
  chest.castShadow = true;
  torso.add(chest);
  const pecs = new THREE.Mesh(new THREE.SphereGeometry(0.30 * s * b, 10, 8), skin);
  pecs.position.set(0, 0.62 * s, 0.02 * s);
  pecs.scale.set(1.25, 0.72, 0.8);
  pecs.castShadow = true;
  torso.add(pecs);

  // Chest decal from the turnaround sheet (centre figure of the sheet).
  if (mats.decalMat) {
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34 * s * b, 0.5 * s), mats.decalMat);
    decal.position.set(0, 0.42 * s, 0.245 * s * b);
    decal.rotation.x = -0.08;
    torso.add(decal);
  }

  // Back spikes.
  const spikeMat = dark;
  for (let i = 0; i < (type === 'runner' ? 3 : 5); i++) {
    const spike = new THREE.Mesh(
      new THREE.ConeGeometry(0.05 * s, (0.22 + i * 0.05) * s, 6), spikeMat);
    spike.position.set(0, (0.18 + i * 0.15) * s, -0.22 * s * b);
    spike.rotation.x = -0.7;
    torso.add(spike);
  }

  // Boss: glowing crimson cracks across the chest and shoulders.
  const crackMat = new THREE.MeshStandardMaterial({
    color: 0x1a0505, emissive: 0xff1a1a, emissiveIntensity: 2.2, roughness: 0.6,
  });
  if (type === 'boss') {
    for (let i = 0; i < 6; i++) {
      const crack = new THREE.Mesh(
        new THREE.BoxGeometry(0.035 * s, (0.3 + (i % 3) * 0.14) * s, 0.02 * s), crackMat);
      crack.position.set((i - 2.5) * 0.11 * s, 0.45 * s, 0.26 * s * b);
      crack.rotation.z = (i % 2 ? 0.5 : -0.4);
      torso.add(crack);
    }
  }

  // Head: elongated skull, jaw, glowing eyes.
  const head = new THREE.Group();
  head.position.set(0, 0.86 * s, 0.05 * s);
  torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.19 * s, 12, 10), skin);
  skull.scale.set(0.88, 1.12, 1.05);
  skull.castShadow = true;
  head.add(skull);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.13 * s, 10, 8), skin);
  jaw.position.set(0, -0.14 * s, 0.07 * s);
  jaw.scale.set(0.85, 0.6, 1.1);
  head.add(jaw);
  for (let i = 0; i < 4; i++) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.018 * s, 0.07 * s, 5),
      new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.5 }));
    tooth.position.set((i - 1.5) * 0.055 * s, -0.1 * s, 0.17 * s);
    tooth.rotation.x = Math.PI;
    head.add(tooth);
  }
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x110a05, emissive: cfg.eye, emissiveIntensity: 3.2, roughness: 0.4,
  });
  const eyes = [];
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032 * s, 8, 6), eyeMat);
    eye.position.set(sx * 0.075 * s, 0.03 * s, 0.165 * s);
    head.add(eye);
    eyes.push(eye);
  }
  if (type !== 'runner') {
    for (const sx of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.05 * s, 0.34 * s, 6), dark);
      horn.position.set(sx * 0.16 * s, 0.14 * s, -0.04 * s);
      horn.rotation.z = sx * -0.7;
      head.add(horn);
    }
  }

  // Arms: shoulder -> upper arm -> elbow -> forearm + claws.
  function buildArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.36 * s * b, 0.66 * s, 0);
    torso.add(shoulder);
    const upper = capsule(0.105 * s * b, 0.34 * s, skin);
    upper.position.y = -0.24 * s;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.48 * s;
    shoulder.add(elbow);
    const fore = capsule(0.085 * s * b, 0.36 * s, skin);
    fore.position.y = -0.24 * s;
    elbow.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1 * s * b, 8, 7), skin);
    hand.position.y = -0.5 * s;
    hand.scale.set(0.9, 1.25, 0.9);
    elbow.add(hand);
    for (let i = 0; i < 3; i++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.022 * s, 0.17 * s, 5), dark);
      claw.position.set((i - 1) * 0.06 * s, -0.66 * s, 0.03 * s);
      claw.rotation.x = 0.5;
      elbow.add(claw);
    }
    shoulder.rotation.z = side * 0.22;
    return { shoulder, elbow };
  }
  const armL = buildArm(-1);
  const armR = buildArm(1);

  // Legs: hip -> thigh -> knee -> shin + foot.
  function buildLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.16 * s * b, -0.05 * s, 0);
    hips.add(hip);
    const thigh = capsule(0.13 * s * b, 0.32 * s, skin);
    thigh.position.y = -0.24 * s;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.48 * s;
    hip.add(knee);
    const shin = capsule(0.09 * s * b, 0.32 * s, skin);
    shin.position.y = -0.22 * s;
    knee.add(shin);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.1 * s, 8, 6), dark);
    foot.position.set(0, -0.46 * s, 0.06 * s);
    foot.scale.set(0.85, 0.45, 1.7);
    knee.add(foot);
    return { hip, knee };
  }
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  group.traverse((o) => { o.userData.creaturePart = true; });

  return {
    type, cfg, group,
    parts: {
      hips, torso, head, eyes, eyeMat, skinMat: skin, crackMat,
      armL: armL.shoulder, foreL: armL.elbow,
      armR: armR.shoulder, foreR: armR.elbow,
      legL: legL.hip, shinL: legL.knee,
      legR: legR.hip, shinR: legR.knee,
    },
    height: 2.05 * s,
    headY: 1.92 * s,
    chestY: 1.35 * s,
    radius: cfg.radius,
  };
}

// Procedural animation. mode: run | telegraph | lunge | stagger | death | idle
// t = creature-local clock, k = 0..1 progress for telegraph/death.
export function animateCreature(c, mode, t, k = 0) {
  const p = c.parts;
  const runFreq = c.type === 'runner' ? 11 : c.type === 'brute' ? 7.5 : 6;
  const sw = Math.sin(t * runFreq);
  const sw2 = Math.sin(t * runFreq + Math.PI);

  if (mode === 'run') {
    p.hips.position.y = 0.98 * c.cfg.scale + Math.abs(Math.cos(t * runFreq)) * 0.07 * c.cfg.scale;
    p.torso.rotation.x = 0.38;
    p.head.rotation.x = -0.25;
    p.armL.rotation.x = sw * 0.95 - 0.5;
    p.armR.rotation.x = sw2 * 0.95 - 0.5;
    p.foreL.rotation.x = -0.7 - Math.max(0, sw2) * 0.5;
    p.foreR.rotation.x = -0.7 - Math.max(0, sw) * 0.5;
    p.legL.rotation.x = sw2 * 0.95;
    p.legR.rotation.x = sw * 0.95;
    p.shinL.rotation.x = Math.max(0, -sw2) * 1.15 + 0.12;
    p.shinR.rotation.x = Math.max(0, -sw) * 1.15 + 0.12;
    p.torso.rotation.y = sw * 0.14;
  } else if (mode === 'telegraph') {
    // Crouch, lean back, arms raised — readable wind-up before the strike.
    const e = k * k;
    p.hips.position.y = (0.98 - 0.2 * e) * c.cfg.scale;
    p.torso.rotation.x = 0.38 - 0.55 * e;
    p.head.rotation.x = -0.25 + 0.35 * e;
    p.armL.rotation.x = -0.5 - 1.7 * e;
    p.armR.rotation.x = -0.5 - 1.7 * e;
    p.foreL.rotation.x = -0.9 * e;
    p.foreR.rotation.x = -0.9 * e;
    p.legL.rotation.x = 0.45 * e;
    p.legR.rotation.x = -0.35 * e;
    p.shinL.rotation.x = 0.5 * e;
    p.shinR.rotation.x = 0.25 * e;
    p.eyeMat.emissiveIntensity = 3.2 + e * 5;
  } else if (mode === 'lunge') {
    const e = Math.sin(Math.min(1, k) * Math.PI);
    p.torso.rotation.x = 0.15 + 0.75 * e;
    p.armL.rotation.x = -2.2 + 1.5 * e;
    p.armR.rotation.x = -2.2 + 1.5 * e;
    p.foreL.rotation.x = -0.2;
    p.foreR.rotation.x = -0.2;
    p.head.rotation.x = 0.25 * e;
    p.eyeMat.emissiveIntensity = 6;
  } else if (mode === 'stagger') {
    const e = Math.sin(Math.min(1, k) * Math.PI);
    p.torso.rotation.x = 0.38 - 0.5 * e;
    p.head.rotation.x = -0.25 - 0.4 * e;
    p.armL.rotation.x = -0.5 - 1.1 * e;
    p.armR.rotation.x = -0.5 + 0.7 * e;
    p.armL.rotation.z = -0.22 - 0.7 * e;
    p.armR.rotation.z = 0.22 + 0.7 * e;
  } else if (mode === 'death') {
    const e = 1 - Math.pow(1 - Math.min(1, k), 3);
    p.armL.rotation.x = -0.5 - 1.4 * e;
    p.armR.rotation.x = -0.5 - 0.9 * e;
    p.legL.rotation.x = 0.35 * e;
    p.legR.rotation.x = -0.25 * e;
    p.shinL.rotation.x = 0.4 * e;
    p.torso.rotation.x = 0.38 * (1 - e);
    p.eyeMat.emissiveIntensity = 3.2 * (1 - e);
    if (p.crackMat) p.crackMat.emissiveIntensity = 2.2 * (1 - e);
  } else { // idle
    const br = Math.sin(t * 2.2) * 0.04;
    p.torso.rotation.x = 0.3 + br;
    p.armL.rotation.x = -0.45 + br;
    p.armR.rotation.x = -0.45 - br;
    p.foreL.rotation.x = -0.6;
    p.foreR.rotation.x = -0.6;
  }
  if (mode !== 'stagger') {
    p.armL.rotation.z = -0.22;
    p.armR.rotation.z = 0.22;
  }
  if (mode !== 'telegraph' && mode !== 'lunge' && mode !== 'death') {
    p.eyeMat.emissiveIntensity = 3.2;
  }
}
