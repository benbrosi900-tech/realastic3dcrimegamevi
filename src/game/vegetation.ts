import * as THREE from 'three';
import { RNG } from './noise';
import { terrainHeight, regionAt, insideCity, distToHighway, slopeAt, WORLD_W, WORLD_H, WATER_LEVEL, islandField } from './terrain';

interface Placement {
  x: number;
  y: number;
  z: number;
  s: number;
  r: number;
}

function placeMany(rng: RNG, count: number, accept: (x: number, z: number, h: number) => boolean): Placement[] {
  const out: Placement[] = [];
  let tries = 0;
  while (out.length < count && tries < count * 12) {
    tries++;
    const x = rng.range(-WORLD_W / 2 + 20, WORLD_W / 2 - 20);
    const z = rng.range(-WORLD_H / 2 + 20, WORLD_H / 2 - 20);
    const h = terrainHeight(x, z);
    if (h < WATER_LEVEL + 1.5) continue;
    if (insideCity(x, z)) continue;
    if (!accept(x, z, h)) continue;
    if (distToHighway(x, z) < 14) continue;
    out.push({ x, y: h, z, s: rng.range(0.75, 1.35), r: rng.range(0, Math.PI * 2) });
  }
  return out;
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, places: Placement[], yOff: (s: number) => number, group: THREE.Group, shadow = true) {
  if (!places.length) return;
  const m = new THREE.InstancedMesh(geo, mat, places.length);
  const d = new THREE.Object3D();
  places.forEach((p, i) => {
    d.position.set(p.x, p.y + yOff(p.s), p.z);
    d.rotation.set(0, p.r, 0);
    d.scale.setScalar(p.s);
    d.updateMatrix();
    m.setMatrixAt(i, d.matrix);
  });
  m.castShadow = shadow;
  m.receiveShadow = false;
  m.instanceMatrix.needsUpdate = true;
  group.add(m);
}

export function buildVegetation(): THREE.Group {
  const group = new THREE.Group();
  const rng = new RNG(99);

  // --- Pines (north highlands)
  const pines = placeMany(rng, 2600, (x, z, h) => {
    if (regionAt(x, z) !== 'north') return false;
    if (h > 160 || slopeAt(x, z) > 0.9) return false;
    const f = islandField(x, z).f;
    return f > 0.1 && rng.chance(0.3 + Math.min(0.6, h / 100));
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3b26, roughness: 1 });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x24512b, roughness: 1 });
  const pineGeo = new THREE.ConeGeometry(2.4, 7, 7);
  pineGeo.translate(0, 3.5, 0);
  const pineGeo2 = new THREE.ConeGeometry(1.7, 5, 7);
  pineGeo2.translate(0, 7, 0);
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.4, 3, 6);
  trunkGeo.translate(0, 1.5, 0);
  instanced(trunkGeo, trunkMat, pines, () => 0, group, false);
  instanced(pineGeo, pineMat, pines, () => 2, group);
  instanced(pineGeo2, pineMat, pines, () => 2.5, group, false);

  // --- Deciduous / bushy trees (east + lowlands)
  const leafy = placeMany(rng, 1700, (x, z, h) => {
    const r = regionAt(x, z);
    if (r === 'vice') return h > 8 && rng.chance(0.6);
    if (r === 'east') return h < 40;
    if (r === 'north') return h < 25 && rng.chance(0.4);
    // south: bayou band
    const v = z / WORLD_H + 0.5;
    return v < 0.68 || (x > 150 && v < 0.8);
  });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7a35, roughness: 1 });
  const leafGeo = new THREE.IcosahedronGeometry(2.6, 1);
  leafGeo.translate(0, 5.2, 0);
  const leafTrunk = new THREE.CylinderGeometry(0.22, 0.35, 3.6, 6);
  leafTrunk.translate(0, 1.8, 0);
  instanced(leafTrunk, trunkMat, leafy, () => 0, group, false);
  instanced(leafGeo, leafMat, leafy, () => 0, group);

  // --- Palms (coast + south-west)
  const palms = placeMany(rng, 1300, (x, z, h) => {
    const r = regionAt(x, z);
    if (h > 14) return false;
    if (r === 'vice') return rng.chance(0.9);
    if (r === 'north') return x < 100 && rng.chance(0.8);
    if (r === 'south') return rng.chance(0.5);
    return rng.chance(0.2);
  });
  const palmTrunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 7, 6);
  palmTrunkGeo.translate(0, 3.5, 0);
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x8a6a46, roughness: 1 });
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x3e8a3a, roughness: 1, side: THREE.DoubleSide });
  // fronds: several flattened cones around top
  const frondParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const f = new THREE.ConeGeometry(0.6, 3.6, 4);
    f.scale(1, 1, 0.25);
    f.translate(0, 1.8, 0);
    f.rotateX(-Math.PI / 2 + 0.9);
    f.rotateY((i / 7) * Math.PI * 2);
    f.translate(0, 7, 0);
    frondParts.push(f);
  }
  const frondGeo = mergeGeos(frondParts);
  instanced(palmTrunkGeo, palmTrunkMat, palms, () => 0, group, false);
  instanced(frondGeo, frondMat, palms, () => 0, group);

  // --- Cacti & Joshua trees (south desert)
  const cacti = placeMany(rng, 1500, (x, z) => {
    if (regionAt(x, z) !== 'south') return false;
    const v = z / WORLD_H + 0.5;
    return v > 0.66 && !(x > 150 && v < 0.8);
  });
  const cactusMat = new THREE.MeshStandardMaterial({ color: 0x4e7d3c, roughness: 1 });
  const cactusParts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.3, 0.35, 3.4, 7);
  main.translate(0, 1.7, 0);
  cactusParts.push(main);
  const arm = new THREE.CylinderGeometry(0.2, 0.2, 1.4, 6);
  arm.translate(0, 0.7, 0);
  const armH = new THREE.CylinderGeometry(0.2, 0.2, 0.8, 6);
  armH.rotateZ(Math.PI / 2);
  const a1 = arm.clone().translate(0.8, 1.6, 0);
  const a1h = armH.clone().translate(0.45, 1.6, 0);
  const a2 = arm.clone().translate(-0.75, 1.2, 0);
  const a2h = armH.clone().translate(-0.4, 1.2, 0);
  cactusParts.push(a1, a1h, a2, a2h);
  instanced(mergeGeos(cactusParts), cactusMat, cacti, () => 0, group);

  // --- Shrubs everywhere (no shadows)
  const shrubs = placeMany(rng, 2500, (x, z, h) => h < 120 && slopeAt(x, z) < 0.8);
  const shrubGeo = new THREE.IcosahedronGeometry(0.9, 0);
  shrubGeo.scale(1, 0.6, 1);
  shrubGeo.translate(0, 0.4, 0);
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x6e7f3a, roughness: 1 });
  instanced(shrubGeo, shrubMat, shrubs, () => 0, group, false);

  // --- Rocks
  const rocks = placeMany(rng, 700, (x, z, h) => h > 15 || regionAt(x, z) === 'south');
  const rockGeo = new THREE.DodecahedronGeometry(1.4, 0);
  rockGeo.scale(1.3, 0.8, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x7d746a, roughness: 1 });
  instanced(rockGeo, rockMat, rocks, () => 0.2, group);

  return group;
}

function mergeGeos(list: THREE.BufferGeometry[]) {
  // simple merge of non-indexed geometries (all converted)
  const parts = list.map((g) => g.toNonIndexed());
  let total = 0;
  for (const p of parts) total += p.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const p of parts) {
    const n = p.attributes.position.count;
    pos.set(p.attributes.position.array as Float32Array, o * 3);
    nor.set(p.attributes.normal.array as Float32Array, o * 3);
    if (p.attributes.uv) uv.set(p.attributes.uv.array as Float32Array, o * 2);
    o += n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
