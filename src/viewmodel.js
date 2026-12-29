// Layered rifle + pistol viewmodels for CITY DROP: OUTBREAK.
// Rifle side panels carry weapon_ar_side; metal parts use the
// weapon_ar_metal_tile PBR material. Built from many small parts
// (receiver, handguard, barrel, optic, magazine, grip, stock, gloves)
// so it reads as a sculpted weapon, not a flat cutout.

import * as THREE from 'three';

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(r1, r2, len, mat, x = 0, y = 0, z = 0, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg), mat);
  m.position.set(x, y, z);
  return m;
}

export function buildRifle(mats) {
  const metal = mats.metal;
  const darkMetal = mats.darkMetal;
  const polymer = mats.polymer;
  const glove = mats.glove;

  const gun = new THREE.Group();

  // Receiver with weapon_ar_side textured side panels.
  gun.add(box(0.055, 0.085, 0.34, metal, 0, 0, 0.02));
  for (const sx of [-1, 1]) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.36, 0.11),
      new THREE.MeshStandardMaterial({ map: mats.sideTex, roughness: 0.55, metalness: 0.35 }));
    panel.position.set(sx * 0.029, 0.005, 0.0);
    panel.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    gun.add(panel);
  }
  // Top rail + charging handle.
  gun.add(box(0.03, 0.018, 0.4, darkMetal, 0, 0.055, -0.02));
  gun.add(box(0.05, 0.02, 0.05, darkMetal, 0, 0.04, 0.21));

  // Handguard with vent slots, barrel, muzzle brake.
  const guard = cyl(0.032, 0.032, 0.3, polymer, 0, 0.005, -0.3);
  guard.rotation.x = Math.PI / 2;
  gun.add(guard);
  for (let i = 0; i < 4; i++) {
    gun.add(box(0.07, 0.012, 0.03, darkMetal, 0, 0.005, -0.2 - i * 0.07));
  }
  const barrel = cyl(0.011, 0.011, 0.22, darkMetal, 0, 0.012, -0.53);
  barrel.rotation.x = Math.PI / 2;
  gun.add(barrel);
  const brake = cyl(0.02, 0.02, 0.07, metal, 0, 0.012, -0.66);
  brake.rotation.x = Math.PI / 2;
  gun.add(brake);
  gun.add(box(0.012, 0.05, 0.015, darkMetal, 0, 0.05, -0.58)); // front post

  // Optic: tube, mounts, glass lens.
  const optic = new THREE.Group();
  optic.position.set(0, 0.095, -0.04);
  const tube = cyl(0.026, 0.026, 0.15, darkMetal, 0, 0, 0);
  tube.rotation.x = Math.PI / 2;
  optic.add(tube);
  const bell = cyl(0.034, 0.028, 0.04, darkMetal, 0, 0, -0.085);
  bell.rotation.x = Math.PI / 2;
  optic.add(bell);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.028, 16),
    new THREE.MeshStandardMaterial({ color: 0x1a2f3a, emissive: 0x2a6a8a, emissiveIntensity: 0.7, roughness: 0.15, metalness: 0.6 }));
  lens.position.z = -0.106;
  lens.rotation.y = Math.PI;
  optic.add(lens);
  optic.add(box(0.02, 0.035, 0.03, darkMetal, 0, -0.04, 0.03));
  optic.add(box(0.02, 0.035, 0.03, darkMetal, 0, -0.04, -0.05));
  optic.add(cyl(0.014, 0.014, 0.03, metal, 0, 0.038, 0.01)); // turret
  gun.add(optic);

  // Curved magazine (three angled segments) — animated on reload.
  const mag = new THREE.Group();
  mag.position.set(0, -0.04, -0.06);
  const magSegs = [
    [0, -0.05, 0, 0.1], [0, -0.13, -0.015, 0.28], [0, -0.2, -0.045, 0.48],
  ];
  for (const [x, y, z, tilt] of magSegs) {
    const seg = box(0.042, 0.09, 0.07, metal, x, y, z);
    seg.rotation.x = tilt;
    mag.add(seg);
  }
  gun.add(mag);

  // Pistol grip, trigger guard, stock.
  const grip = box(0.045, 0.13, 0.06, polymer, 0, -0.1, 0.1);
  grip.rotation.x = 0.42;
  gun.add(grip);
  gun.add(box(0.015, 0.05, 0.09, darkMetal, 0, -0.065, 0.02));
  const stock = box(0.045, 0.09, 0.24, polymer, 0, -0.015, 0.32);
  stock.rotation.x = 0.06;
  gun.add(stock);
  gun.add(box(0.05, 0.13, 0.03, polymer, 0, -0.03, 0.45)); // buttpad
  const tube2 = cyl(0.018, 0.018, 0.14, metal, 0, 0.03, 0.24);
  tube2.rotation.x = Math.PI / 2;
  gun.add(tube2);

  // Gloved hands: support hand on handguard, firing hand on grip.
  const handL = new THREE.Group();
  handL.position.set(0.01, -0.045, -0.32);
  const palmL = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), glove);
  palmL.scale.set(0.9, 0.75, 1.5);
  handL.add(palmL);
  for (let i = 0; i < 4; i++) {
    const finger = cyl(0.011, 0.01, 0.055, glove, -0.03 + i * 0.02, 0.028, 0.01);
    finger.rotation.z = 0.9;
    finger.rotation.x = 0.4;
    handL.add(finger);
  }
  const forearmL = cyl(0.038, 0.045, 0.34, mats.sleeve, -0.06, -0.12, 0.16);
  forearmL.rotation.x = 1.15;
  forearmL.rotation.z = 0.35;
  handL.add(forearmL);
  gun.add(handL);

  const handR = new THREE.Group();
  handR.position.set(0.005, -0.11, 0.115);
  const palmR = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glove);
  palmR.scale.set(0.85, 1.25, 1.0);
  palmR.rotation.x = 0.42;
  handR.add(palmR);
  const forearmR = cyl(0.04, 0.048, 0.36, mats.sleeve, 0.05, -0.14, 0.17);
  forearmR.rotation.x = 1.25;
  forearmR.rotation.z = -0.3;
  handR.add(forearmR);
  gun.add(handR);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.012, -0.71);
  gun.add(muzzle);

  gun.traverse((o) => { o.frustumCulled = false; });
  return { group: gun, muzzle, mag, optic };
}

export function buildPistol(mats) {
  const metal = mats.metal;
  const darkMetal = mats.darkMetal;
  const polymer = mats.polymer;
  const glove = mats.glove;

  const gun = new THREE.Group();
  // Slide + frame with metal-tile material, side panel texture strip.
  gun.add(box(0.04, 0.045, 0.21, metal, 0, 0.035, -0.03));
  gun.add(box(0.038, 0.04, 0.19, polymer, 0, -0.005, -0.02));
  for (const sx of [-1, 1]) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.045),
      new THREE.MeshStandardMaterial({ map: mats.sideTex, roughness: 0.55, metalness: 0.35 }));
    panel.position.set(sx * 0.021, 0.035, -0.03);
    panel.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    gun.add(panel);
    for (let i = 0; i < 3; i++) {
      gun.add(box(0.004, 0.03, 0.008, darkMetal, sx * 0.021, 0.035, 0.045 - i * 0.016));
    }
  }
  gun.add(box(0.008, 0.025, 0.01, darkMetal, 0, 0.07, -0.125)); // front sight
  gun.add(box(0.03, 0.02, 0.012, darkMetal, 0, 0.068, 0.065)); // rear sight
  const barrelTip = cyl(0.012, 0.012, 0.03, darkMetal, 0, 0.035, -0.145);
  barrelTip.rotation.x = Math.PI / 2;
  gun.add(barrelTip);

  const mag = new THREE.Group();
  mag.position.set(0, -0.02, 0.035);
  const grip = box(0.042, 0.14, 0.06, polymer, 0, -0.07, 0.012);
  grip.rotation.x = 0.28;
  mag.add(grip);
  mag.add(box(0.048, 0.02, 0.07, darkMetal, 0, -0.145, 0.032));
  gun.add(mag);
  gun.add(box(0.012, 0.045, 0.07, darkMetal, 0, -0.045, -0.045)); // trigger guard

  const handR = new THREE.Group();
  handR.position.set(0.004, -0.085, 0.05);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.047, 10, 8), glove);
  palm.scale.set(0.85, 1.3, 1.05);
  palm.rotation.x = 0.28;
  handR.add(palm);
  const forearm = cyl(0.04, 0.048, 0.36, mats.sleeve, 0.045, -0.13, 0.18);
  forearm.rotation.x = 1.25;
  forearm.rotation.z = -0.28;
  handR.add(forearm);
  gun.add(handR);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.035, -0.17);
  gun.add(muzzle);

  gun.traverse((o) => { o.frustumCulled = false; });
  return { group: gun, muzzle, mag, optic: null };
}
