import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CITIES } from './terrain';
import { RNG } from './noise';

/**
 * Street life props (1.6): traffic lights with a working cycle, crosswalks, hydrants, trash cans,
 * benches, newspaper boxes, bus shelters, street signs and an elevated railway with a train.
 */

export interface StreetProps {
  group: THREE.Group;
  /** phase 0 = north/south green, 1 = east/west green */
  setPhase(phase: number): void;
  update(dt: number): void;
  trainPos: THREE.Vector3;
}

const colorOf = (hex: number) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.7, metalness: 0.2 });

export function buildStreetProps(): StreetProps {
  const group = new THREE.Group();
  const rng = new RNG(2024);
  const d = new THREE.Object3D();

  const crosswalks: THREE.Matrix4[] = [];
  const lightPoles: THREE.Matrix4[] = [];
  const lightHeads: { m: THREE.Matrix4; ns: boolean }[] = [];
  const hydrants: THREE.Matrix4[] = [];
  const trash: THREE.Matrix4[] = [];
  const benches: THREE.Matrix4[] = [];
  const newsboxes: THREE.Matrix4[] = [];
  const signs: THREE.Matrix4[] = [];
  const shelters: THREE.Matrix4[] = [];
  const cones: THREE.Matrix4[] = [];

  const put = (list: THREE.Matrix4[], x: number, y: number, z: number, ry = 0, s = 1) => {
    d.position.set(x, y, z);
    d.rotation.set(0, ry, 0);
    d.scale.setScalar(s);
    d.updateMatrix();
    list.push(d.matrix.clone());
  };

  for (const c of CITIES) {
    if (c.dirt) continue; // frontier towns keep their look
    const pitch = c.block + c.road;
    const cols = Math.max(2, Math.floor(c.w / pitch));
    const rows = Math.max(2, Math.floor(c.d / pitch));
    const x0 = c.x - (cols * pitch) / 2;
    const z0 = c.z - (rows * pitch) / 2;
    const y = c.height + 0.08;
    const hr = c.road / 2;
    // intersections
    for (let i = 0; i <= cols; i++) {
      for (let j = 0; j <= rows; j++) {
        const ix = x0 + i * pitch;
        const iz = z0 + j * pitch;
        // crosswalks on each arm (skip arms that leave the grid)
        if (j > 0) put(crosswalks, ix, y, iz - hr - 1.6, 0, c.road / 14);
        if (j < rows) put(crosswalks, ix, y, iz + hr + 1.6, 0, c.road / 14);
        if (i > 0) put(crosswalks, ix - hr - 1.6, y, iz, Math.PI / 2, c.road / 14);
        if (i < cols) put(crosswalks, ix + hr + 1.6, y, iz, Math.PI / 2, c.road / 14);
        // two traffic lights per intersection on opposite corners
        const corner = hr + 0.9;
        put(lightPoles, ix + corner, c.height + 0.25, iz - corner, 0);
        lightHeads.push({ m: mk(d, ix + corner, c.height + 0.25, iz - corner, 0), ns: true });
        put(lightPoles, ix - corner, c.height + 0.25, iz + corner, Math.PI);
        lightHeads.push({ m: mk(d, ix - corner, c.height + 0.25, iz + corner, Math.PI), ns: false });
        // street sign on the remaining corner
        if (rng.chance(0.7)) put(signs, ix - corner, c.height + 0.25, iz - corner, rng.range(0, Math.PI));
      }
    }
    // along block sides
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const bx = x0 + i * pitch + c.road / 2 + c.block / 2;
        const bz = z0 + j * pitch + c.road / 2 + c.block / 2;
        const edge = c.block / 2 + 0.3; // on the sidewalk
        const yb = c.height + 0.25;
        // hydrant
        if (rng.chance(0.7)) put(hydrants, bx + rng.pick([-1, 1]) * edge, yb, bz + rng.range(-c.block / 3, c.block / 3), 0);
        // trash cans
        for (let k = 0; k < 2; k++) if (rng.chance(0.8)) put(trash, bx + rng.range(-c.block / 3, c.block / 3), yb, bz + rng.pick([-1, 1]) * edge, 0);
        // bench
        if (rng.chance(0.45)) put(benches, bx + rng.pick([-1, 1]) * (edge - 0.5), yb, bz + rng.range(-c.block / 4, c.block / 4), Math.PI / 2);
        // newspaper boxes near corners
        if (rng.chance(0.5)) put(newsboxes, bx - edge, yb, bz - c.block / 2 + 2 + rng.range(0, 2), Math.PI / 2);
        // bus shelter
        if (rng.chance(0.18)) put(shelters, bx + rng.range(-c.block / 4, c.block / 4), yb, bz + rng.pick([-1, 1]) * (edge - 1.1), 0);
        // roadworks cones
        if (rng.chance(0.08)) for (let k = 0; k < 4; k++) put(cones, bx + c.block / 2 + 2.2, y, bz - 6 + k * 4, 0);
      }
    }
  }

  // ---- geometries
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], shadow = false) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = shadow;
    im.receiveShadow = !shadow;
    group.add(im);
    return im;
  };

  // crosswalk: 7 zebra stripes across a 14 m road (scaled per road width)
  const stripes: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 7; k++) {
    const s = new THREE.BoxGeometry(0.7, 0.02, 2.4);
    s.translate(-5.4 + k * 1.8, 0, 0);
    stripes.push(s);
  }
  inst(mergeGeometries(stripes)!, new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.9 }), crosswalks);

  // traffic light: pole + arm (+ head box). Lamps are separate instanced meshes so they can change colour
  const pole = new THREE.CylinderGeometry(0.09, 0.12, 5.6, 8);
  pole.translate(0, 2.8, 0);
  const arm = new THREE.CylinderGeometry(0.06, 0.08, 4.2, 8);
  arm.rotateZ(Math.PI / 2);
  arm.translate(-2.1, 5.4, 0);
  const headBox = new THREE.BoxGeometry(0.36, 1.0, 0.36);
  headBox.translate(-3.6, 4.9, 0);
  const pedBox = new THREE.BoxGeometry(0.28, 0.5, 0.2);
  pedBox.translate(0, 3.0, 0.2);
  inst(mergeGeometries([pole, arm, headBox, pedBox])!, colorOf(0x2b2f33), lightPoles, true);
  const lampGeo = new THREE.SphereGeometry(0.11, 8, 6);
  const redGeo = lampGeo.clone().translate(-3.6, 5.2, 0.19);
  const yellowGeo = lampGeo.clone().translate(-3.6, 4.9, 0.19);
  const greenGeo = lampGeo.clone().translate(-3.6, 4.6, 0.19);
  const lampMat = () => new THREE.MeshBasicMaterial({ color: 0xffffff });
  const headMats = lightHeads.map((h) => h.m);
  const red = inst(redGeo, lampMat(), headMats)!;
  const yellow = inst(yellowGeo, lampMat(), headMats)!;
  const green = inst(greenGeo, lampMat(), headMats)!;

  // hydrant
  const hyd = mergeGeometries([new THREE.CylinderGeometry(0.16, 0.18, 0.8, 8).translate(0, 0.4, 0), new THREE.SphereGeometry(0.17, 8, 6).translate(0, 0.82, 0), new THREE.CylinderGeometry(0.07, 0.07, 0.5, 6).rotateZ(Math.PI / 2).translate(0, 0.55, 0)])!;
  inst(hyd, colorOf(0xb91c1c), hydrants);
  // trash can
  const can = mergeGeometries([new THREE.CylinderGeometry(0.32, 0.28, 0.95, 10).translate(0, 0.475, 0), new THREE.CylinderGeometry(0.34, 0.34, 0.08, 10).translate(0, 0.99, 0)])!;
  inst(can, colorOf(0x2f3a2f), trash);
  // bench
  const bench = mergeGeometries([
    new THREE.BoxGeometry(1.8, 0.08, 0.45).translate(0, 0.45, 0),
    new THREE.BoxGeometry(1.8, 0.4, 0.06).translate(0, 0.7, -0.22),
    new THREE.BoxGeometry(0.08, 0.45, 0.45).translate(-0.8, 0.22, 0),
    new THREE.BoxGeometry(0.08, 0.45, 0.45).translate(0.8, 0.22, 0),
  ])!;
  inst(bench, colorOf(0x5a3b22), benches);
  // newspaper box
  inst(new THREE.BoxGeometry(0.5, 1.1, 0.45).translate(0, 0.55, 0), colorOf(0x1d4ed8), newsboxes);
  // street sign post with green plates
  const signPost = mergeGeometries([
    new THREE.CylinderGeometry(0.04, 0.05, 3.2, 6).translate(0, 1.6, 0),
    new THREE.BoxGeometry(1.0, 0.22, 0.03).translate(0.4, 3.0, 0),
    new THREE.BoxGeometry(0.03, 0.22, 1.0).translate(0, 2.75, 0.4),
    new THREE.BoxGeometry(0.6, 0.6, 0.03).translate(0, 2.2, 0),
  ])!;
  inst(signPost, colorOf(0x166534), signs);
  // bus shelter
  const shelter = mergeGeometries([
    new THREE.BoxGeometry(3.4, 0.1, 1.6).translate(0, 2.5, 0),
    new THREE.BoxGeometry(0.08, 2.5, 0.08).translate(-1.6, 1.25, -0.7),
    new THREE.BoxGeometry(0.08, 2.5, 0.08).translate(1.6, 1.25, -0.7),
    new THREE.BoxGeometry(0.08, 2.5, 0.08).translate(-1.6, 1.25, 0.7),
    new THREE.BoxGeometry(0.08, 2.5, 0.08).translate(1.6, 1.25, 0.7),
    new THREE.BoxGeometry(3.4, 1.9, 0.04).translate(0, 1.3, -0.72),
    new THREE.BoxGeometry(3.0, 0.08, 0.4).translate(0, 0.5, -0.4),
  ])!;
  inst(shelter, new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.3, metalness: 0.5, transparent: true, opacity: 0.85 }), shelters, true);
  // cones
  inst(mergeGeometries([new THREE.ConeGeometry(0.22, 0.7, 8).translate(0, 0.35, 0), new THREE.BoxGeometry(0.5, 0.04, 0.5).translate(0, 0.02, 0)])!, colorOf(0xf97316), cones);

  // ---- elevated railway in Liberty City (along the third avenue) + a train
  const trainPos = new THREE.Vector3();
  let trainDir = 1;
  let trainT = 0;
  let train: THREE.Group | null = null;
  let railA = 0;
  let railB = 0;
  let railX = 0;
  let railY = 0;
  const lc = CITIES.find((c) => c.id === 'lc');
  if (lc) {
    const pitch = lc.block + lc.road;
    const cols = Math.max(2, Math.floor(lc.w / pitch));
    const rows = Math.max(2, Math.floor(lc.d / pitch));
    const x0 = lc.x - (cols * pitch) / 2;
    const z0 = lc.z - (rows * pitch) / 2;
    railX = x0 + 2 * pitch; // road line
    railA = z0 - 20;
    railB = z0 + rows * pitch + 20;
    railY = lc.height + 7.5;
    const parts: THREE.BufferGeometry[] = [];
    const steel = colorOf(0x4b4f55);
    for (let z = railA; z <= railB; z += 10) {
      for (const sx of [-1, 1]) {
        parts.push(new THREE.BoxGeometry(0.5, railY - lc.height, 0.5).translate(railX + sx * 4.6, lc.height + (railY - lc.height) / 2, z));
        parts.push(new THREE.BoxGeometry(0.3, 2.4, 0.3).rotateZ(sx * 0.6).translate(railX + sx * 3.6, railY - 1.6, z));
      }
      parts.push(new THREE.BoxGeometry(10, 0.5, 0.5).translate(railX, railY - 0.6, z));
    }
    parts.push(new THREE.BoxGeometry(9.4, 0.3, railB - railA).translate(railX, railY - 0.2, (railA + railB) / 2));
    for (const sx of [-1, 1]) {
      parts.push(new THREE.BoxGeometry(0.12, 0.18, railB - railA).translate(railX + sx * 0.72, railY, (railA + railB) / 2));
      parts.push(new THREE.BoxGeometry(0.1, 1.1, railB - railA).translate(railX + sx * 4.5, railY + 0.55, (railA + railB) / 2));
    }
    for (let z = railA; z <= railB; z += 0.9) parts.push(new THREE.BoxGeometry(2.4, 0.1, 0.25).translate(railX, railY - 0.05, z));
    const rail = new THREE.Mesh(mergeGeometries(parts)!, steel);
    rail.castShadow = true;
    rail.receiveShadow = true;
    group.add(rail);
    // train
    train = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xa8adb3, roughness: 0.4, metalness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1a2a38, roughness: 0.1, metalness: 0.6 });
    for (let k = 0; k < 3; k++) {
      const car = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.0, 15), bodyMat);
      car.position.set(0, 1.6, (k - 1) * 16);
      car.castShadow = true;
      train.add(car);
      const win = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.9, 13), glass);
      win.position.set(0, 2.1, (k - 1) * 16);
      train.add(win);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.25, 14.8), colorOf(0x1d4ed8));
      stripe.position.set(0, 1.2, (k - 1) * 16);
      train.add(stripe);
    }
    group.add(train);
    trainT = 0.3;
  }

  const setPhase = (phase: number) => {
    const c = new THREE.Color();
    lightHeads.forEach((h, i) => {
      const go = h.ns ? phase === 0 : phase === 1;
      red.setColorAt(i, c.setHex(go ? 0x3a0a0a : 0xff2020));
      yellow.setColorAt(i, c.setHex(0x3a2a00));
      green.setColorAt(i, c.setHex(go ? 0x20ff50 : 0x0a3a14));
    });
    for (const m of [red, yellow, green]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  };
  setPhase(0);

  const update = (dt: number) => {
    if (!train) return;
    const len = railB - railA;
    trainT += (trainDir * 22 * dt) / len;
    if (trainT > 1) {
      trainT = 1;
      trainDir = -1;
    } else if (trainT < 0) {
      trainT = 0;
      trainDir = 1;
    }
    trainPos.set(railX, railY, railA + trainT * len);
    train.position.copy(trainPos);
  };

  return { group, setPhase, update, trainPos };
}

function mk(d: THREE.Object3D, x: number, y: number, z: number, ry: number) {
  d.position.set(x, y, z);
  d.rotation.set(0, ry, 0);
  d.scale.setScalar(1);
  d.updateMatrix();
  return d.matrix.clone();
}
