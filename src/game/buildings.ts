import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RNG } from './noise';
import { City, CITIES, DistrictKind, terrainHeight, Segment, regionAt, insideCity, distToHighway, slopeAt } from './terrain';
import { FACADES, TILE_H, TILE_W, facadeTextures, roadTexture, sidewalkTexture, signTexture } from './textures';
import { POIS, SIGNS, BANK_NAMES, SHOP_NAMES, PoiType } from './pois';

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  h: number;
}

export interface RoadLane {
  // straight road lane used by AI traffic
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y: number;
}

export interface CityBuildResult {
  group: THREE.Group;
  colliders: AABB[];
  lanes: RoadLane[];
  lamps: THREE.Vector3[];
  roadSegments: Segment[];
}

const _c = new THREE.Color();

/** Accumulates geometry into material batches */
class GeoBatch {
  solid: THREE.BufferGeometry[] = [];
  facade = new Map<string, THREE.BufferGeometry[]>();

  private colorize(g: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
    _c.set(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = _c.r;
      arr[i * 3 + 1] = _c.g;
      arr[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }

  box(w: number, h: number, d: number, x: number, yb: number, z: number, color: THREE.ColorRepresentation, ry = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, yb + h / 2, z);
    this.colorize(g, color);
    this.solid.push(g);
  }

  cyl(
    rt: number,
    rb: number,
    h: number,
    x: number,
    yb: number,
    z: number,
    color: THREE.ColorRepresentation,
    seg = 8,
    rx = 0,
    rz = 0,
  ) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    g.translate(x, yb + (rx || rz ? 0 : h / 2), z);
    this.colorize(g, color);
    this.solid.push(g);
  }

  /** Gabled roof prism: ridge along x axis (length w), span d, height h */
  gable(w: number, h: number, d: number, x: number, yb: number, z: number, color: THREE.ColorRepresentation, ry = 0) {
    const hw = w / 2;
    const hd = d / 2;
    // vertices
    const p = [
      // front slope
      -hw, 0, hd, hw, 0, hd, hw, h, 0, -hw, h, 0,
      // back slope
      hw, 0, -hd, -hw, 0, -hd, -hw, h, 0, hw, h, 0,
      // left triangle
      -hw, 0, -hd, -hw, 0, hd, -hw, h, 0,
      // right triangle
      hw, 0, hd, hw, 0, -hd, hw, h, 0,
      // bottom
      -hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd,
    ];
    const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 14, 16, 17];
    const uv = new Float32Array((p.length / 3) * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    if (ry) g.rotateY(ry);
    g.translate(x, yb, z);
    this.colorize(g, color);
    this.solid.push(g);
  }

  /** Four textured facade walls (no top/bottom) */
  facadeBox(key: string, w: number, h: number, d: number, x: number, yb: number, z: number, uOff = 0) {
    const hw = w / 2;
    const hd = d / 2;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const vT = h / TILE_H;
    const addWall = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      nx: number,
      nz: number,
      len: number,
    ) => {
      const base = pos.length / 3;
      const uT = len / TILE_W;
      pos.push(ax, 0, az, bx, 0, bz, bx, h, bz, ax, h, az);
      for (let i = 0; i < 4; i++) nor.push(nx, 0, nz);
      uv.push(uOff, 0, uOff + uT, 0, uOff + uT, vT, uOff, vT);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    addWall(-hw, hd, hw, hd, 0, 1, w); // front (+z)
    addWall(hw, hd, hw, -hd, 1, 0, d); // right (+x)
    addWall(hw, -hd, -hw, -hd, 0, -1, w); // back
    addWall(-hw, -hd, -hw, hd, -1, 0, d); // left
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.translate(x, yb, z);
    if (!this.facade.has(key)) this.facade.set(key, []);
    this.facade.get(key)!.push(g);
  }

  /** Textured box with roof slab on top */
  building(key: string, w: number, h: number, d: number, x: number, yb: number, z: number, roofColor: THREE.ColorRepresentation, uOff = 0) {
    this.facadeBox(key, w, h, d, x, yb, z, uOff);
    this.box(w, 0.3, d, x, yb + h - 0.3, z, roofColor);
  }
}

// ---------------------------------------------------------------------------
// Building archetypes
// ---------------------------------------------------------------------------

const ROOF_COLORS = ['#56544f', '#4a4946', '#6a6761', '#5f5a52'];
const ACCENTS = ['#c0392b', '#2980b9', '#27ae60', '#f39c12', '#8e44ad', '#16a085', '#d35400'];
const HOUSE_COLORS = ['#e8dcc4', '#d9c7a8', '#c8d3dc', '#e3e8d8', '#f0e2c0', '#d8c4b4'];
const HOUSE_ROOFS = ['#6b3f2e', '#4d4a46', '#7a5a3a', '#3f4a52'];

interface Lot {
  x: number;
  z: number;
  w: number;
  d: number;
  y: number;
  facing: number; // 0 = +z, 1 = +x, 2 = -z, 3 = -x (which side faces a street)
}

function skyscraper(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[], tall: boolean, tower?: City) {
  const floors = tower ? 46 : tall ? rng.int(20, 52) : rng.int(14, 40);
  const h = floors * 3.5;
  const w = lot.w * rng.range(0.6, 0.85);
  const d = lot.d * rng.range(0.6, 0.85);
  const key = rng.pick(['glass', 'glass', 'glassDark', 'office', 'concrete']);
  const roof = rng.pick(ROOF_COLORS);
  const uOff = rng.range(0, 4);
  // podium
  const pw = lot.w * 0.92;
  const pd = lot.d * 0.92;
  const podiumH = 7;
  b.building(rng.pick(['office', 'concrete', 'glassDark']), pw, podiumH, pd, lot.x, lot.y, lot.z, roof, uOff);
  // entrance canopy
  b.box(pw * 0.4, 0.4, 3, lot.x, lot.y + 4, lot.z + pd / 2 + 1.5, '#222');
  // tower with setbacks
  let curW = w;
  let curD = d;
  let y = lot.y + podiumH;
  const tiers = rng.int(1, 3);
  let remaining = h;
  for (let t = 0; t < tiers; t++) {
    const th = t === tiers - 1 ? remaining : remaining * rng.range(0.45, 0.65);
    b.building(key, curW, th, curD, lot.x, y, lot.z, roof, uOff);
    // parapet
    b.box(curW + 0.4, 0.8, curD + 0.4, lot.x, y + th - 0.6, lot.z, '#2a2a2a');
    y += th;
    remaining -= th;
    curW *= rng.range(0.7, 0.85);
    curD *= rng.range(0.7, 0.85);
  }
  // roof furniture
  const mech = rng.range(3, 6);
  if (tower) {
    // flat rooftop with a helipad, an elevator bulkhead and safety rails
    b.box(curW + 0.8, 0.5, curD + 0.8, lot.x, y, lot.z, '#3f4247');
    b.cyl(5.5, 5.5, 0.25, lot.x, y + 0.5, lot.z, '#2b2e33', 24);
    b.cyl(4.6, 4.6, 0.3, lot.x, y + 0.5, lot.z, '#d9d9d9', 24);
    b.cyl(3.8, 3.8, 0.35, lot.x, y + 0.5, lot.z, '#2b2e33', 24);
    b.box(1.2, 0.4, 3.6, lot.x, y + 0.6, lot.z, '#d9d9d9');
    b.box(3.6, 0.4, 1.2, lot.x, y + 0.6, lot.z, '#d9d9d9');
    b.box(4, 3.2, 3, lot.x - curW / 2 + 2.6, y + 0.5, lot.z - curD / 2 + 2.2, '#6d6f72');
    b.box(1.6, 2.4, 0.2, lot.x - curW / 2 + 2.6, y + 0.5, lot.z - curD / 2 + 3.75, '#9aa3ad');
    SIGNS.push({ text: 'MAZE BANK TOWER', bg: '#7f1d1d', fg: '#fee2e2', x: lot.x, y: y - 6, z: lot.z + curD / 2 + 0.3, w: Math.min(curW * 0.9, 16), h: 2 });
    POIS.push({
      id: `tower_${tower.id}_${POIS.length}`,
      type: 'tower',
      name: 'Maze Bank Tower',
      cityId: tower.id,
      x: lot.x,
      z: lot.z + pd / 2 + 6.5,
      y: lot.y,
      bx: lot.x,
      bz: lot.z,
      height: y - lot.y,
      minCash: 0,
      maxCash: 0,
      roofY: y + 0.85,
    });
    colliders.push({ minX: lot.x - pw / 2, maxX: lot.x + pw / 2, minZ: lot.z - pd / 2, maxZ: lot.z + pd / 2, h: y - lot.y + 0.85 });
    return;
  }
  b.box(curW * 0.5, mech, curD * 0.5, lot.x, y, lot.z, '#55565a');
  if (rng.chance(0.6)) {
    const ah = rng.range(8, 25);
    b.cyl(0.15, 0.4, ah, lot.x, y + mech, lot.z, '#aaa', 6);
    b.box(0.6, 0.6, 0.6, lot.x, y + mech + ah, lot.z, '#ff3030');
  }
  if (rng.chance(0.3)) {
    b.cyl(curW * 0.3, curW * 0.3, 0.3, lot.x + curW * 0.1, y + mech, lot.z, '#333', 16);
  }
  if (rng.chance(0.25)) {
    // crown spire
    b.cyl(0, curW * 0.35, 10, lot.x, y + mech, lot.z, '#8a9bb0', 4);
  }
  colliders.push({ minX: lot.x - pw / 2, maxX: lot.x + pw / 2, minZ: lot.z - pd / 2, maxZ: lot.z + pd / 2, h: h + podiumH });
}

function midrise(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  const floors = rng.int(5, 14);
  const h = floors * 3.5;
  const w = lot.w * rng.range(0.78, 0.95);
  const d = lot.d * rng.range(0.78, 0.95);
  const key = rng.pick(['office', 'concrete', 'brick', 'stucco', 'glass']);
  const roof = rng.pick(ROOF_COLORS);
  const uOff = rng.range(0, 4);
  // ground floor retail
  b.building('glassDark', w + 0.3, 4.2, d + 0.3, lot.x, lot.y, lot.z, '#333', uOff);
  b.building(key, w, h - 4.2, d, lot.x, lot.y + 4.2, lot.z, roof, uOff);
  b.box(w + 0.3, 0.7, d + 0.3, lot.x, lot.y + h - 0.5, lot.z, '#3a3a3a'); // parapet/cornice
  // rooftop AC units
  const n = rng.int(1, 4);
  for (let i = 0; i < n; i++) {
    b.box(rng.range(1.5, 3), rng.range(1, 2), rng.range(1.5, 3), lot.x + rng.range(-w / 3, w / 3), lot.y + h, lot.z + rng.range(-d / 3, d / 3), '#9a9da0');
  }
  if (rng.chance(0.4)) b.box(3, 3, 3, lot.x - w / 4, lot.y + h, lot.z - d / 4, '#6d6f72'); // stair bulkhead
  // awning
  b.box(w * 0.5, 0.2, 2, lot.x, lot.y + 3.6, lot.z + d / 2 + 1, rng.pick(ACCENTS));
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h });
}

function brownstone(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  const floors = rng.int(4, 7);
  const h = floors * 3.5;
  const w = lot.w * 0.95;
  const d = lot.d * rng.range(0.8, 0.92);
  const key = rng.pick(['brownstone', 'brick', 'brick', 'stucco']);
  const roof = rng.pick(ROOF_COLORS);
  const uOff = rng.range(0, 4);
  b.building(key, w, h, d, lot.x, lot.y, lot.z, roof, uOff);
  // cornice
  b.box(w + 0.6, 0.8, d + 0.6, lot.x, lot.y + h - 0.9, lot.z, '#2d241f');
  const fz = lot.z + d / 2;
  if (rng.chance(0.55)) {
    // street-level storefront: glass band, awning, roll-up shutter, AC units in windows
    b.facadeBox('glassDark', w + 0.2, 3.2, d + 0.2, lot.x, lot.y + 0.1, lot.z, rng.range(0, 4));
    b.box(w * 0.55, 0.14, 1.5, lot.x - w * 0.18, lot.y + 3.0, fz + 0.75, rng.pick(['#b91c1c', '#15803d', '#1d4ed8', '#ca8a04', '#7c2d12', '#065f46']));
    b.box(w * 0.55, 0.5, 0.05, lot.x - w * 0.18, lot.y + 2.95, fz + 1.5, '#f3f4f6');
    b.box(w * 0.28, 2.7, 0.12, lot.x + w * 0.32, lot.y + 0.1, fz + 0.12, rng.pick(['#6b7280', '#4b5563', '#9ca3af']));
    for (let k = 0; k < 4; k++) b.box(0.08, 0.1, 0.12, lot.x + w * 0.32 - w * 0.12 + k * (w * 0.08), lot.y + 0.6 + k * 0.5, fz + 0.2, '#374151');
    b.box(1.1, 2.3, 0.1, lot.x - w * 0.18, lot.y + 0.1, fz + 0.12, '#1f2937');
    if (rng.chance(0.6)) b.box(0.7, 0.5, 0.5, lot.x - w * 0.3, lot.y + 5.2, fz + 0.2, '#9ca3af');
  } else {
    // stoop
    b.box(3, 1.2, 2.2, lot.x + w * 0.25, lot.y, fz + 1.1, '#6b5a4c');
  }
  // fire escape on the front
  for (let f = 1; f < floors; f++) {
    b.box(3.2, 0.12, 1.2, lot.x - w * 0.15, lot.y + f * 3.5, fz + 0.6, '#1d1d1d');
    b.box(3.2, 1, 0.08, lot.x - w * 0.15, lot.y + f * 3.5, fz + 1.2, '#262626');
  }
  // water tank
  if (rng.chance(0.5)) {
    const tx = lot.x + rng.range(-w / 4, w / 4);
    const tz = lot.z + rng.range(-d / 4, d / 4);
    b.cyl(1.3, 1.3, 2.6, tx, lot.y + h + 2, tz, '#5a4232', 10);
    b.cyl(0, 1.5, 1, tx, lot.y + h + 4.6, tz, '#3f2e22', 10);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      b.box(0.15, 2, 0.15, tx + Math.cos(a) * 1, lot.y + h, tz + Math.sin(a) * 1, '#333');
    }
  }
  if (rng.chance(0.4)) b.box(1, 0.8, 1, lot.x, lot.y + h, lot.z, '#8a8d90');
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h });
}

function shop(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  const floors = rng.int(1, 3);
  const h = floors * 3.5 + 0.5;
  const w = lot.w * 0.95;
  const d = lot.d * rng.range(0.7, 0.9);
  const key = rng.pick(['stucco', 'brick', 'concrete']);
  b.building(key, w, h, d, lot.x, lot.y, lot.z, rng.pick(ROOF_COLORS), rng.range(0, 4));
  const fz = lot.z + d / 2;
  // storefront glass band
  b.facadeBox('glassDark', w + 0.2, 3.2, d + 0.2, lot.x, lot.y + 0.1, lot.z, 0);
  // sign + awning
  b.box(w * 0.8, 1, 0.3, lot.x, lot.y + 3.5, fz + 0.2, rng.pick(ACCENTS));
  b.box(w * 0.7, 0.15, 1.6, lot.x, lot.y + 3.2, fz + 0.8, rng.pick(ACCENTS));
  b.box(w + 0.3, 0.6, d + 0.3, lot.x, lot.y + h - 0.4, lot.z, '#3a3a3a');
  if (rng.chance(0.5)) b.box(1.6, 1.2, 1.6, lot.x + rng.range(-w / 3, w / 3), lot.y + h, lot.z, '#9a9da0');
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h });
}

function house(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  const two = rng.chance(0.4);
  const h = two ? 6.4 : 3.4;
  const garage = rng.chance(0.7);
  const w = garage ? Math.min(lot.w * 0.55, 10) : Math.min(lot.w * 0.7, 12);
  const d = Math.min(lot.d * 0.65, 10);
  const col = rng.pick(HOUSE_COLORS);
  const roofC = rng.pick(HOUSE_ROOFS);
  const key = rng.pick(['stucco', 'wood', 'stucco']);
  b.facadeBox(key, w, h, d, lot.x, lot.y, lot.z, rng.range(0, 4));
  b.box(w, 0.2, d, lot.x, lot.y + h - 0.2, lot.z, col);
  b.gable(w + 1, 2.4, d + 1, lot.x, lot.y + h, lot.z, roofC);
  // chimney
  b.box(0.8, 3, 0.8, lot.x + w / 3, lot.y + h, lot.z - d / 4, '#7a5a4a');
  // door & porch
  const fz = lot.z + d / 2;
  b.box(1.1, 2.2, 0.15, lot.x - w / 5, lot.y, fz + 0.05, '#4a2e1a');
  b.box(3, 0.15, 1.6, lot.x - w / 5, lot.y + 2.6, fz + 0.8, roofC);
  b.cyl(0.08, 0.08, 2.6, lot.x - w / 5 - 1.3, lot.y, fz + 1.5, '#eee', 6);
  b.cyl(0.08, 0.08, 2.6, lot.x - w / 5 + 1.3, lot.y, fz + 1.5, '#eee', 6);
  // garage
  if (garage) {
    const gx = lot.x + w / 2 + 2.8;
    b.box(5.4, 3, 6, gx, lot.y, lot.z + d / 2 - 3, col);
    b.box(5.4, 0.2, 6, gx, lot.y + 3, lot.z + d / 2 - 3, roofC);
    b.box(3.2, 2.3, 0.15, gx, lot.y, lot.z + d / 2 + 0.05, '#cfcfcf');
    colliders.push({ minX: gx - 2.7, maxX: gx + 2.7, minZ: lot.z + d / 2 - 6, maxZ: lot.z + d / 2, h: 3 });
  }
  // fence & tree
  if (rng.chance(0.5)) {
    b.cyl(0.25, 0.3, 2.5, lot.x - w / 2 - 2.5, lot.y, lot.z, '#5a3f2a', 6);
    b.cyl(0, 2.2, 4, lot.x - w / 2 - 2.5, lot.y + 2, lot.z, '#3f7a3a', 7);
  }
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h });
}

function warehouse(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  const h = rng.range(8, 14);
  const w = lot.w * 0.9;
  const d = lot.d * 0.85;
  const key = rng.pick(['metal', 'concrete', 'metal']);
  b.facadeBox(key, w, h, d, lot.x, lot.y, lot.z, rng.range(0, 4));
  // curved-ish roof: low gable
  b.gable(w + 0.4, 2.2, d + 0.4, lot.x, lot.y + h - 0.1, lot.z, '#6f7478');
  // loading doors
  const fz = lot.z + d / 2;
  for (let i = -1; i <= 1; i++) {
    b.box(4, 4.5, 0.2, lot.x + i * (w / 3.2), lot.y, fz + 0.05, '#4a5058');
  }
  // roof vents & pipes
  for (let i = 0; i < 3; i++) {
    b.cyl(0.5, 0.5, 1.6, lot.x + rng.range(-w / 3, w / 3), lot.y + h + 0.6, lot.z + rng.range(-d / 3, d / 3), '#9aa0a6', 8);
  }
  if (rng.chance(0.5)) b.cyl(0.6, 0.6, h + 10, lot.x + w / 2 - 1.5, lot.y, lot.z - d / 2 + 1.5, '#8e6a4a', 8); // smokestack
  // storage tanks / crates
  if (rng.chance(0.5)) {
    b.cyl(2.5, 2.5, 5, lot.x - w / 2 - 3.5, lot.y, lot.z, '#cfd3d6', 14);
    b.box(2, 2, 2, lot.x + w / 2 + 2, lot.y, lot.z + 4, '#8a6a3a');
    b.box(2, 2, 2, lot.x + w / 2 + 2, lot.y, lot.z + 1.5, '#5a7a9a');
  }
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h });
}

function western(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  const two = rng.chance(0.5);
  const h = two ? 7 : 4;
  const w = lot.w * rng.range(0.7, 0.9);
  const d = lot.d * rng.range(0.6, 0.85);
  b.facadeBox('wood', w, h, d, lot.x, lot.y, lot.z, rng.range(0, 4));
  const fz = lot.z + d / 2;
  // false front
  b.box(w + 0.4, h + 2, 0.3, lot.x, lot.y, fz + 0.15, rng.pick(['#8c6a46', '#a07a50', '#6f5236', '#b58a5a']));
  b.box(w + 0.8, 0.4, 0.5, lot.x, lot.y + h + 1.8, fz + 0.2, '#3d2a1a');
  // sign board
  b.box(w * 0.6, 1, 0.1, lot.x, lot.y + h + 0.5, fz + 0.35, rng.pick(['#f1e4c2', '#d9b26a', '#e8d4a8']));
  // roof: gable or flat
  if (rng.chance(0.6)) b.gable(w + 0.6, 1.8, d + 0.6, lot.x, lot.y + h, lot.z, '#5a4030');
  else b.box(w, 0.3, d, lot.x, lot.y + h - 0.3, lot.z, '#4a3a2a');
  // porch
  b.box(w + 0.4, 0.25, 3, lot.x, lot.y + 0.3, fz + 1.5, '#7a5a3a');
  b.box(w + 0.4, 0.15, 3.2, lot.x, lot.y + 3.4, fz + 1.6, '#5c4330');
  const posts = Math.max(2, Math.round(w / 3.5));
  for (let i = 0; i < posts; i++) {
    const px = lot.x - w / 2 + (i / (posts - 1)) * w;
    b.box(0.2, 3.2, 0.2, px, lot.y + 0.4, fz + 2.9, '#3d2a1a');
  }
  // balcony for 2 storey
  if (two) {
    b.box(w, 0.15, 1.6, lot.x, lot.y + 3.7, fz + 0.8, '#6a4a30');
    b.box(w, 0.9, 0.08, lot.x, lot.y + 3.85, fz + 1.55, '#4a3320');
  }
  // door
  b.box(1.2, 2.3, 0.1, lot.x, lot.y + 0.5, fz + 0.32, '#3a2616');
  // barrels / hitching post
  b.cyl(0.4, 0.4, 0.9, lot.x + w / 2 + 0.9, lot.y, fz + 2, '#6a4a2a', 8);
  b.box(2.4, 0.12, 0.12, lot.x - w / 4, lot.y + 1, fz + 4, '#4a3320');
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2 + 3, h });
}

function adobe(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  const h = rng.range(3.4, 4.5);
  const w = lot.w * rng.range(0.6, 0.85);
  const d = lot.d * rng.range(0.6, 0.85);
  b.facadeBox('adobe', w, h, d, lot.x, lot.y, lot.z, rng.range(0, 4));
  b.box(w, 0.3, d, lot.x, lot.y + h - 0.3, lot.z, '#a98258');
  b.box(w + 0.3, 0.6, d + 0.3, lot.x, lot.y + h - 0.3, lot.z, '#c2a079'); // parapet
  const fz = lot.z + d / 2;
  // vigas (beams poking out)
  const n = Math.round(w / 1.2);
  for (let i = 0; i < n; i++) {
    const px = lot.x - w / 2 + 0.6 + i * 1.2;
    b.cyl(0.12, 0.12, 1, px, lot.y + h - 0.8, fz + 0.3, '#5a3e28', 6, Math.PI / 2);
  }
  b.box(1.1, 2.2, 0.15, lot.x, lot.y, fz + 0.05, '#4a3220');
  // ramada
  if (rng.chance(0.5)) {
    b.box(w * 0.7, 0.15, 2.4, lot.x, lot.y + 2.6, fz + 1.2, '#7a5a3a');
    b.box(0.15, 2.6, 0.15, lot.x - w * 0.3, lot.y, fz + 2.3, '#5a3e28');
    b.box(0.15, 2.6, 0.15, lot.x + w * 0.3, lot.y, fz + 2.3, '#5a3e28');
  }
  if (rng.chance(0.4)) {
    // small annex
    b.facadeBox('adobe', w * 0.5, h * 0.7, d * 0.5, lot.x + w * 0.6, lot.y, lot.z - d * 0.1, 1);
    b.box(w * 0.5, 0.3, d * 0.5, lot.x + w * 0.6, lot.y + h * 0.7 - 0.3, lot.z - d * 0.1, '#a98258');
  }
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h });
}

function trailer(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  if (rng.chance(0.3)) {
    // small shack / diner
    const w = 10;
    const d = 7;
    b.facadeBox('metal', w, 3.6, d, lot.x, lot.y, lot.z, rng.range(0, 4));
    b.box(w + 0.5, 0.3, d + 0.5, lot.x, lot.y + 3.5, lot.z, '#7a7f84');
    b.box(w * 0.7, 1.6, 0.2, lot.x, lot.y + 3.8, lot.z + d / 2, rng.pick(ACCENTS));
    colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h: 4 });
    return;
  }
  const w = 10;
  const d = 3.4;
  const ry = rng.chance(0.5) ? 0 : Math.PI / 2;
  const col = rng.pick(['#d8d6cc', '#c9d4c4', '#e0d0b8', '#b9c7d1']);
  b.box(w, 2.8, d, lot.x, lot.y + 0.6, lot.z, col, ry);
  b.box(w + 0.3, 0.25, d + 0.3, lot.x, lot.y + 3.4, lot.z, '#8a8d90', ry);
  b.box(w - 0.4, 1, 0.1, lot.x, lot.y + 1.6, lot.z + (ry ? 0 : d / 2 + 0.05), '#3b4a58', ry);
  b.box(3, 0.1, 2, lot.x + (ry ? d / 2 + 1 : 0), lot.y + 2.8, lot.z + (ry ? 0 : d / 2 + 1), rng.pick(ACCENTS));
  for (let i = -1; i <= 1; i += 2) b.box(0.6, 0.6, 0.6, lot.x + (ry ? 0 : i * 3), lot.y, lot.z + (ry ? i * 3 : 0), '#555');
  colliders.push({ minX: lot.x - (ry ? d : w) / 2, maxX: lot.x + (ry ? d : w) / 2, minZ: lot.z - (ry ? w : d) / 2, maxZ: lot.z + (ry ? w : d) / 2, h: 3.4 });
}

function waterTower(b: GeoBatch, x: number, y: number, z: number) {
  b.cyl(2.2, 2.2, 4, x, y + 9, z, '#7a5a3a', 12);
  b.cyl(0, 2.6, 1.8, x, y + 13, z, '#4a3320', 12);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    b.box(0.25, 9.2, 0.25, x + Math.cos(a) * 1.6, y, z + Math.sin(a) * 1.6, '#3d2a1a');
  }
  b.box(4, 0.3, 4, x, y + 8.8, z, '#5a4030');
}

function gasStation(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[]) {
  const w = Math.min(lot.w * 0.8, 20);
  // canopy
  b.box(w, 0.8, 10, lot.x, lot.y + 5, lot.z + 2, '#e8e8e8');
  b.box(w, 0.5, 10.2, lot.x, lot.y + 5.3, lot.z + 2, rng.pick(ACCENTS));
  for (let i = -1; i <= 1; i += 2) {
    b.cyl(0.3, 0.3, 5, lot.x + i * (w / 3), lot.y, lot.z + 2, '#cfcfcf', 8);
    b.box(1, 1.8, 0.6, lot.x + i * (w / 3) + 1.4, lot.y, lot.z + 2, '#d4d4d4');
  }
  // shop
  b.facadeBox('glassDark', w * 0.7, 4, 7, lot.x, lot.y, lot.z - 7, 0);
  b.box(w * 0.7 + 0.3, 0.4, 7.3, lot.x, lot.y + 4, lot.z - 7, '#555');
  // price sign
  b.box(0.4, 7, 0.4, lot.x + w / 2 - 1, lot.y, lot.z + 8, '#888');
  b.box(3, 2.2, 0.4, lot.x + w / 2 - 1, lot.y + 7, lot.z + 8, rng.pick(ACCENTS));
  colliders.push({ minX: lot.x - w * 0.35, maxX: lot.x + w * 0.35, minZ: lot.z - 10.5, maxZ: lot.z - 3.5, h: 4 });
}

function bank(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[], city: City) {
  const frontier = city.kind === 'western' || city.kind === 'adobe';
  const h = frontier ? 8 : 11.5;
  const w = lot.w * 0.9;
  const d = lot.d * 0.85;
  const key = frontier ? (city.kind === 'adobe' ? 'adobe' : 'wood') : rng.pick(['stucco', 'concrete']);
  const stone = frontier ? '#8c6a46' : '#d9d2c2';
  b.facadeBox(key, w, h, d, lot.x, lot.y, lot.z, rng.range(0, 4));
  b.box(w, 0.3, d, lot.x, lot.y + h - 0.3, lot.z, '#55524c');
  b.box(w + 0.6, 1.0, d + 0.6, lot.x, lot.y + h - 0.8, lot.z, stone); // cornice
  const fz = lot.z + d / 2;
  // steps
  b.box(w * 0.7, 0.3, 3.2, lot.x, lot.y, fz + 1.6, '#bdb6a8');
  b.box(w * 0.6, 0.3, 2.2, lot.x, lot.y + 0.3, fz + 1.1, '#bdb6a8');
  // columns + entablature + pediment
  const cols = frontier ? 4 : 6;
  const span = w * 0.7;
  for (let i = 0; i < cols; i++) {
    const cx = lot.x - span / 2 + (i / (cols - 1)) * span;
    b.cyl(0.32, 0.38, h - 2.4, cx, lot.y + 0.6, fz + 1.4, stone, 10);
    b.box(0.9, 0.3, 0.9, cx, lot.y + h - 1.9, fz + 1.4, stone);
  }
  b.box(span + 1.6, 0.9, 2.6, lot.x, lot.y + h - 1.6, fz + 1.3, stone);
  b.gable(span + 2, 1.8, 3, lot.x, lot.y + h - 0.7, fz + 1.3, stone);
  // vault-style door
  b.box(2.4, 3.4, 0.2, lot.x, lot.y + 0.6, fz + 0.05, '#2a2622');
  b.box(2.8, 0.3, 0.3, lot.x, lot.y + 4, fz + 0.1, '#b08d4a');
  // sign
  const name = BANK_NAMES[city.id] ?? 'Bank';
  SIGNS.push({ text: name.toUpperCase(), bg: frontier ? '#3b2a1a' : '#0b3d2e', fg: frontier ? '#f1dfb0' : '#c9f0d6', x: lot.x, y: lot.y + h - 1.6, z: fz + 2.75, w: Math.min(span + 1.2, 14), h: 1.6 });
  // ATM boxes
  b.box(0.8, 1.8, 0.5, lot.x + w / 2 - 1, lot.y, fz + 0.3, '#3f6f5a');
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2 + 2.6, h });
  POIS.push({
    id: `bank_${city.id}_${POIS.length}`,
    type: 'bank',
    name,
    cityId: city.id,
    x: lot.x,
    z: fz + 6.5,
    y: lot.y,
    bx: lot.x,
    bz: lot.z,
    height: h,
    minCash: frontier ? 4000 : 9000,
    maxCash: frontier ? 9000 : 22000,
  });
}

function store(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[], city: City, index: number) {
  const frontier = city.kind === 'western' || city.kind === 'adobe';
  const h = frontier ? 5 : 4.6;
  const w = lot.w * 0.92;
  const d = lot.d * rng.range(0.6, 0.8);
  const key = frontier ? (city.kind === 'adobe' ? 'adobe' : 'wood') : rng.pick(['stucco', 'brick', 'concrete']);
  b.facadeBox(key, w, h, d, lot.x, lot.y, lot.z, rng.range(0, 4));
  b.box(w, 0.3, d, lot.x, lot.y + h - 0.3, lot.z, '#4d4a45');
  b.box(w + 0.4, 0.6, d + 0.4, lot.x, lot.y + h - 0.4, lot.z, frontier ? '#3d2a1a' : '#333');
  const fz = lot.z + d / 2;
  if (!frontier) b.facadeBox('glassDark', w + 0.2, 3, d + 0.2, lot.x, lot.y + 0.1, lot.z, 0);
  else {
    b.box(w + 0.4, 0.15, 3, lot.x, lot.y + 3.3, fz + 1.5, '#5c4330');
    for (let i = 0; i < 3; i++) b.box(0.2, 3.3, 0.2, lot.x - w / 2 + (i / 2) * w, lot.y, fz + 2.9, '#3d2a1a');
  }
  b.box(1.4, 2.4, 0.15, lot.x, lot.y, fz + 0.1, '#1f2a33');
  const accent = rng.pick(ACCENTS);
  b.box(w * 0.8, 0.15, 1.8, lot.x, lot.y + 3.1, fz + 0.9, accent);
  // ice box / vending / newspaper stands
  b.box(0.9, 1.4, 0.7, lot.x - w / 2 + 1, lot.y, fz + 0.5, '#2f6fd1');
  b.box(0.7, 1.2, 0.5, lot.x + w / 2 - 1, lot.y, fz + 0.4, '#d13a2f');
  if (rng.chance(0.5)) b.box(1.6, 1.2, 1.6, lot.x, lot.y + h, lot.z, '#9a9da0');
  const names = SHOP_NAMES[city.id] ?? ['Store'];
  const name = names[index % names.length];
  SIGNS.push({ text: name.toUpperCase(), bg: accent, fg: '#ffffff', x: lot.x, y: lot.y + h - 0.9, z: fz + 0.25, w: Math.min(w * 0.85, 10), h: 1.3 });
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h });
  POIS.push({
    id: `shop_${city.id}_${POIS.length}`,
    type: 'shop',
    name,
    cityId: city.id,
    x: lot.x,
    z: fz + 5.5,
    y: lot.y,
    bx: lot.x,
    bz: lot.z,
    height: h,
    minCash: 300,
    maxCash: 1200,
  });
}

/** Specialty shops added in 1.5.1 (jewelry, car showroom, clothes, guns, car pawn) */
function specialty(b: GeoBatch, lot: Lot, rng: RNG, colliders: AABB[], city: City, type: PoiType) {
  const cfg = {
    jewelry: { name: 'Vangelico Jewelry', sign: '#1f1a2e', fg: '#e9d5ff', h: 5.5, key: 'stucco', accent: '#7c3aed', cash: [15000, 32000] },
    carshop: { name: 'Premium Deluxe Motorsport', sign: '#0f172a', fg: '#fdba74', h: 7, key: 'glass', accent: '#f97316', cash: [0, 0] },
    clothes: { name: 'Ponsonbys Clothing', sign: '#3b0a2a', fg: '#fbcfe8', h: 5, key: 'stucco', accent: '#ec4899', cash: [0, 0] },
    gunshop: { name: 'Ammu-Nation', sign: '#1a1a1a', fg: '#fca5a5', h: 5, key: 'concrete', accent: '#ef4444', cash: [0, 0] },
    pawn: { name: 'Los Santos Customs · Car Pawn', sign: '#2a2000', fg: '#fde68a', h: 6.5, key: 'metal', accent: '#eab308', cash: [0, 0] },
  }[type as 'jewelry' | 'carshop' | 'clothes' | 'gunshop' | 'pawn'];
  const w = lot.w * 0.92;
  const d = lot.d * rng.range(0.7, 0.85);
  const h = cfg.h;
  b.facadeBox(cfg.key, w, h, d, lot.x, lot.y, lot.z, rng.range(0, 4));
  b.box(w, 0.3, d, lot.x, lot.y + h - 0.3, lot.z, '#4d4a45');
  b.box(w + 0.4, 0.6, d + 0.4, lot.x, lot.y + h - 0.4, lot.z, '#2a2a2a');
  const fz = lot.z + d / 2;
  if (type === 'carshop') {
    // glass showroom with a display plinth
    b.facadeBox('glass', w + 0.2, h - 0.5, d + 0.2, lot.x, lot.y + 0.1, lot.z, 0);
    b.box(w * 0.6, 0.4, 4, lot.x, lot.y, fz + 2.5, '#d4d4d8');
    b.cyl(0.25, 0.25, 6, lot.x - w / 2 + 1, lot.y, fz + 5, '#999', 8);
    b.box(3, 1.2, 0.2, lot.x - w / 2 + 1, lot.y + 6, fz + 5, cfg.accent);
  } else if (type === 'pawn') {
    // workshop with roller doors
    for (let i = -1; i <= 1; i += 2) b.box(4, 4, 0.2, lot.x + i * (w / 4), lot.y, fz + 0.05, '#5a6066');
    b.box(w * 0.5, 0.2, 3, lot.x, lot.y + 4.2, fz + 1.5, cfg.accent);
    b.cyl(1.2, 1.2, 1.6, lot.x + w / 2 + 1.8, lot.y, fz - 2, '#333', 12);
    b.box(2, 2, 2, lot.x - w / 2 - 2, lot.y, fz - 3, '#8a6a3a');
  } else {
    b.facadeBox('glassDark', w + 0.2, 3, d + 0.2, lot.x, lot.y + 0.1, lot.z, 0);
    b.box(w * 0.8, 0.15, 1.8, lot.x, lot.y + 3.1, fz + 0.9, cfg.accent);
    b.box(1.4, 2.4, 0.15, lot.x, lot.y, fz + 0.1, '#1f2a33');
    if (type === 'jewelry') {
      b.box(w * 0.9, 0.3, 0.3, lot.x, lot.y + 3.3, fz + 0.2, '#c9a24a');
      for (let i = -1; i <= 1; i += 2) b.cyl(0.2, 0.2, 3.2, lot.x + i * (w / 2 - 0.6), lot.y, fz + 0.3, '#d9c27a', 8);
    }
    if (type === 'gunshop') b.box(w + 0.4, 0.5, d + 0.4, lot.x, lot.y + 3.2, lot.z, '#3a3a3a');
  }
  SIGNS.push({ text: cfg.name.toUpperCase(), bg: cfg.sign, fg: cfg.fg, x: lot.x, y: lot.y + h - 0.9, z: fz + 0.25, w: Math.min(w * 0.9, 12), h: 1.3 });
  colliders.push({ minX: lot.x - w / 2, maxX: lot.x + w / 2, minZ: lot.z - d / 2, maxZ: lot.z + d / 2, h });
  POIS.push({
    id: `${type}_${city.id}_${POIS.length}`,
    type,
    name: cfg.name,
    cityId: city.id,
    x: lot.x,
    z: fz + 5.5,
    y: lot.y,
    bx: lot.x,
    bz: lot.z,
    height: h,
    minCash: cfg.cash[0],
    maxCash: cfg.cash[1],
  });
}

// ---------------------------------------------------------------------------
// City layout
// ---------------------------------------------------------------------------

function districtFor(city: City, x: number, z: number, rng: RNG): DistrictKind {
  const dx = x - city.x;
  const dz = z - city.z;
  const dist = Math.hypot(dx, dz);
  if (city.core && city.coreRadius && dist < city.coreRadius) return city.core;
  if (city.id === 'ls') {
    if (dist < city.coreRadius! + 150) return rng.chance(0.85) ? 'midtown' : 'downtown';
    if (dx > city.w / 2 - 140 && dz > -60) return 'industrial';
    if (dz < -city.d / 2 + 70 && rng.chance(0.4)) return 'midtown';
    return rng.chance(0.9) ? 'suburb' : 'midtown';
  }
  if (city.id === 'lc') {
    if (dist < city.coreRadius! + 110) return rng.chance(0.7) ? 'midtown' : 'dense';
    if (dz > city.d / 2 - 90 && rng.chance(0.5)) return 'industrial';
    return rng.chance(0.85) ? 'brownstone' : 'midtown';
  }
  return city.kind;
}

const LOT_GRID: Record<DistrictKind, { n: number; occ: number }> = {
  downtown: { n: 1, occ: 1 },
  dense: { n: 2, occ: 1 },
  midtown: { n: 2, occ: 0.95 },
  suburb: { n: 3, occ: 0.8 },
  industrial: { n: 1, occ: 0.9 },
  brownstone: { n: 3, occ: 0.95 },
  western: { n: 3, occ: 0.7 },
  adobe: { n: 2, occ: 0.7 },
  trailer: { n: 3, occ: 0.55 },
};

export function buildCity(city: City, batch: GeoBatch, colliders: AABB[], lanes: RoadLane[], lamps: THREE.Vector3[], roadGeos: THREE.BufferGeometry[], dirtGeos: THREE.BufferGeometry[], walkGeos: THREE.BufferGeometry[], roadSegments: Segment[]) {
  const rng = new RNG(city.id.charCodeAt(0) * 131 + city.id.charCodeAt(1) * 17);
  const pitch = city.block + city.road;
  const cols = Math.max(2, Math.floor(city.w / pitch));
  const rows = Math.max(2, Math.floor(city.d / pitch));
  const x0 = city.x - (cols * pitch) / 2;
  const z0 = city.z - (rows * pitch) / 2;
  const y = city.height;
  const roadY = y + 0.06;
  const targetRoads = city.dirt ? dirtGeos : roadGeos;

  // Roads: vertical (along z) and horizontal (along x)
  const totalW = cols * pitch + city.road;
  const totalD = rows * pitch + city.road;
  for (let i = 0; i <= cols; i++) {
    const rx = x0 + i * pitch;
    const g = new THREE.PlaneGeometry(city.road, totalD);
    g.rotateX(-Math.PI / 2);
    g.translate(rx, roadY, city.z);
    // uv: repeat along length
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k), uv.getY(k) * (totalD / 24));
    targetRoads.push(g);
    const laneOff = city.road * 0.25;
    lanes.push({ ax: rx + laneOff, az: city.z - totalD / 2, bx: rx + laneOff, bz: city.z + totalD / 2, y: y });
    lanes.push({ ax: rx - laneOff, az: city.z + totalD / 2, bx: rx - laneOff, bz: city.z - totalD / 2, y: y });
    roadSegments.push({ ax: rx, az: city.z - totalD / 2, bx: rx, bz: city.z + totalD / 2 });
  }
  for (let j = 0; j <= rows; j++) {
    const rz = z0 + j * pitch;
    const g = new THREE.PlaneGeometry(city.road, totalW);
    g.rotateX(-Math.PI / 2);
    g.rotateY(Math.PI / 2);
    g.translate(city.x, roadY + 0.04, rz);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k), uv.getY(k) * (totalW / 24));
    targetRoads.push(g);
    const laneOff = city.road * 0.25;
    lanes.push({ ax: city.x - totalW / 2, az: rz - laneOff, bx: city.x + totalW / 2, bz: rz - laneOff, y: y });
    lanes.push({ ax: city.x + totalW / 2, az: rz + laneOff, bx: city.x - totalW / 2, bz: rz + laneOff, y: y });
    roadSegments.push({ ax: city.x - totalW / 2, az: rz, bx: city.x + totalW / 2, bz: rz });
  }

  // Blocks (pass 1: layout & lots)
  const pending: PendingLot[] = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const bx = x0 + i * pitch + city.road / 2 + city.block / 2;
      const bz = z0 + j * pitch + city.road / 2 + city.block / 2;
      const kind = districtFor(city, bx, bz, rng);
      // sidewalk slab
      if (!city.dirt) {
        const sg = new THREE.BoxGeometry(city.block + 2, 0.25, city.block + 2);
        sg.translate(bx, y + 0.125, bz);
        const uv = sg.attributes.uv as THREE.BufferAttribute;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * (city.block / 8), uv.getY(k) * (city.block / 8));
        walkGeos.push(sg);
      }
      // lamps at block corners
      if (!city.dirt && (i + j) % 2 === 0) {
        lamps.push(new THREE.Vector3(bx - city.block / 2 - 0.5, y, bz - city.block / 2 - 0.5));
      }
      // open space: park / plaza occasionally
      if (rng.chance(kind === 'suburb' ? 0.08 : 0.05)) {
        // grass coloured park via solid batch
        batch.box(city.block - 6, 0.3, city.block - 6, bx, y + 0.2, bz, city.dirt ? '#8a7a4a' : '#4f8a3a');
        for (let t = 0; t < 6; t++) {
          const tx = bx + rng.range(-city.block / 3, city.block / 3);
          const tz = bz + rng.range(-city.block / 3, city.block / 3);
          batch.cyl(0.2, 0.3, 3, tx, y + 0.4, tz, '#5a3f2a', 6);
          batch.cyl(0, 2.4, 4.5, tx, y + 3, tz, '#3c7a36', 7);
        }
        continue;
      }
      const lg = LOT_GRID[kind];
      const n = lg.n;
      const lotSize = city.block / n;
      for (let a = 0; a < n; a++) {
        for (let c = 0; c < n; c++) {
          if (!rng.chance(lg.occ)) continue;
          const lx = bx - city.block / 2 + lotSize * (a + 0.5);
          const lz = bz - city.block / 2 + lotSize * (c + 0.5);
          const lot: Lot = { x: lx, z: lz, w: lotSize - 2, d: lotSize - 2, y: y + (city.dirt ? 0 : 0.25), facing: 0 };
          pending.push({ lot, kind, street: c === n - 1, blockIdx: i * rows + j });
        }
      }
    }
  }

  // ---- pass 2: pick banks & shops on street-facing lots, then build everything
  const quota = QUOTAS[city.id] ?? { bank: 1, shop: 2 };
  const bankKinds: DistrictKind[] = ['midtown', 'brownstone', 'western', 'adobe', 'downtown', 'dense', 'trailer'];
  const shopKinds: DistrictKind[] = ['midtown', 'brownstone', 'suburb', 'western', 'adobe', 'trailer'];
  const special = new Map<PendingLot, PoiType>();
  const pick = (type: PoiType, count: number, kinds: DistrictKind[], minW: number, phase: number) => {
    const eligible = pending.filter((p) => p.street && kinds.includes(p.kind) && p.lot.w >= minW && !special.has(p));
    for (let k = 0; k < count && eligible.length; k++) {
      const idx = Math.floor(((k + phase) / count) * eligible.length);
      const p = eligible[Math.min(idx, eligible.length - 1)];
      if (!special.has(p)) special.set(p, type);
    }
  };
  pick('bank', quota.bank ?? 0, bankKinds, 14, 0.5);
  pick('tower', quota.tower ?? 0, ['downtown', 'dense'], 20, 0.5);
  pick('carshop', quota.carshop ?? 0, ['midtown', 'suburb', 'industrial', 'brownstone'], 16, 0.2);
  pick('pawn', quota.pawn ?? 0, ['industrial', 'suburb', 'midtown', 'trailer', 'brownstone', 'western'], 14, 0.7);
  pick('jewelry', quota.jewelry ?? 0, ['midtown', 'brownstone', 'suburb'], 12, 0.45);
  pick('gunshop', quota.gunshop ?? 0, ['midtown', 'suburb', 'brownstone', 'western', 'adobe', 'trailer'], 12, 0.8);
  pick('clothes', quota.clothes ?? 0, ['midtown', 'suburb', 'brownstone'], 12, 0.15);
  pick('shop', quota.shop ?? 0, shopKinds, 12, 0.3);
  let placedShops = 0;
  let gasPlaced = false;
  for (const p of pending) {
    const { lot, kind } = p;
    const sp = special.get(p);
    if (sp === 'bank') {
      bank(batch, lot, rng, colliders, city);
      continue;
    }
    if (sp === 'shop') {
      store(batch, lot, rng, colliders, city, placedShops++);
      continue;
    }
    if (sp === 'tower') {
      skyscraper(batch, lot, rng, colliders, true, city);
      continue;
    }
    if (sp) {
      specialty(batch, lot, rng, colliders, city, sp);
      continue;
    }
    const wy = lot.y;
    switch (kind) {
      case 'downtown':
        skyscraper(batch, lot, rng, colliders, false);
        break;
      case 'dense':
        if (rng.chance(0.75)) skyscraper(batch, lot, rng, colliders, true);
        else midrise(batch, lot, rng, colliders);
        break;
      case 'midtown':
        if (rng.chance(0.75)) midrise(batch, lot, rng, colliders);
        else shop(batch, lot, rng, colliders);
        break;
      case 'brownstone':
        if (rng.chance(0.85)) brownstone(batch, lot, rng, colliders);
        else shop(batch, lot, rng, colliders);
        break;
      case 'suburb':
        if (!gasPlaced && p.street && rng.chance(0.06)) {
          gasStation(batch, lot, rng, colliders);
          gasPlaced = true;
        } else if (rng.chance(0.9)) house(batch, lot, rng, colliders);
        else shop(batch, lot, rng, colliders);
        break;
      case 'industrial':
        warehouse(batch, lot, rng, colliders);
        break;
      case 'western':
        if (rng.chance(0.12)) waterTower(batch, lot.x, wy, lot.z);
        else western(batch, lot, rng, colliders);
        break;
      case 'adobe':
        adobe(batch, lot, rng, colliders);
        break;
      case 'trailer':
        if (!gasPlaced && rng.chance(0.1)) {
          gasStation(batch, lot, rng, colliders);
          gasPlaced = true;
        } else trailer(batch, lot, rng, colliders);
        break;
    }
  }
}

interface PendingLot {
  lot: Lot;
  kind: DistrictKind;
  street: boolean;
  blockIdx: number;
}

const QUOTAS: Record<string, Partial<Record<PoiType, number>>> = {
  ls: { bank: 2, shop: 5, jewelry: 1, carshop: 1, clothes: 1, gunshop: 1, pawn: 1, tower: 1 },
  lc: { bank: 2, shop: 5, jewelry: 1, carshop: 1, clothes: 1, gunshop: 1, pawn: 1, tower: 1 },
  vc: { bank: 1, shop: 4, jewelry: 1, carshop: 1, clothes: 1, gunshop: 1, pawn: 1 },
  np: { bank: 1, shop: 3, gunshop: 1, pawn: 1 },
  ss: { bank: 1, shop: 2, gunshop: 1 },
  sd: { bank: 1, shop: 3, gunshop: 1, pawn: 1 },
  va: { bank: 1, shop: 2 },
  ar: { bank: 1, shop: 2 },
};

/** Scattered rural structures across the countryside */
function ruralStructures(batch: GeoBatch, colliders: AABB[], rng: RNG) {
  const barnColors = ['#8b2e2e', '#7a3a2a', '#a63d3d'];
  for (let i = 0; i < 240; i++) {
    const x = rng.range(-1150, 1150);
    const z = rng.range(-1400, 1400);
    const h = terrainHeight(x, z);
    if (h < 3 || insideCity(x, z) || distToHighway(x, z) < 20 || slopeAt(x, z) > 0.18) continue;
    const region = regionAt(x, z);
    const r = rng.next();
    if (region === 'south') {
      if (r < 0.4) {
        // barn
        const w = 12;
        const d = 18;
        batch.facadeBox('wood', w, 5, d, x, h, z, rng.range(0, 4));
        batch.box(w, 0.2, d, x, h + 4.9, z, rng.pick(barnColors));
        batch.gable(w + 1, 3.5, d + 1, x, h + 5, z, '#4a3a2a');
        colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h: 8 });
      } else if (r < 0.65) {
        // windmill
        batch.cyl(0.4, 1.2, 12, x, h, z, '#7a6a5a', 4);
        batch.box(0.3, 0.3, 2, x, h + 12, z + 0.5, '#555');
        for (let k = 0; k < 6; k++) {
          const g = new THREE.BoxGeometry(0.4, 3.6, 0.05);
          g.translate(0, 1.8, 0);
          g.rotateZ((k / 6) * Math.PI * 2);
          g.translate(x, h + 12.2, z + 1.6);
          const col = new THREE.Color('#d0c8b8');
          const n = g.attributes.position.count;
          const arr = new Float32Array(n * 3);
          for (let q = 0; q < n; q++) {
            arr[q * 3] = col.r;
            arr[q * 3 + 1] = col.g;
            arr[q * 3 + 2] = col.b;
          }
          g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
          batch.solid.push(g);
        }
      } else {
        // homestead
        const lot: Lot = { x, z, w: 14, d: 14, y: h, facing: 0 };
        if (rng.chance(0.5)) western(batch, lot, rng, colliders);
        else adobe(batch, lot, rng, colliders);
      }
    } else if (region === 'north') {
      if (r < 0.5 && h > 20) {
        // cabin
        const lot: Lot = { x, z, w: 10, d: 10, y: h, facing: 0 };
        western(batch, lot, rng, colliders);
      } else if (r < 0.7) {
        // oil derrick (pumpjack)
        batch.box(1, 1, 3, x, h, z, '#444');
        batch.box(0.3, 4, 0.3, x, h, z, '#8a2a2a');
        batch.box(5, 0.4, 0.5, x, h + 4, z, '#8a2a2a');
        batch.box(1.2, 1.4, 0.8, x + 2.6, h + 3.4, z, '#8a2a2a');
      } else if (h < 12) {
        const lot: Lot = { x, z, w: 16, d: 16, y: h, facing: 0 };
        house(batch, lot, rng, colliders);
      } else {
        // radio mast
        batch.cyl(0.2, 0.6, 30, x, h, z, '#c0c0c0', 4);
        batch.box(0.8, 0.8, 0.8, x, h + 30, z, '#ff2020');
      }
    } else {
      // east: warehouses / docks
      const lot: Lot = { x, z, w: 26, d: 26, y: h, facing: 0 };
      if (r < 0.5) warehouse(batch, lot, rng, colliders);
      else midrise(batch, lot, rng, colliders);
    }
  }
}

export function buildAllCities(): CityBuildResult {
  const batch = new GeoBatch();
  const colliders: AABB[] = [];
  const lanes: RoadLane[] = [];
  const lamps: THREE.Vector3[] = [];
  const roadGeos: THREE.BufferGeometry[] = [];
  const dirtGeos: THREE.BufferGeometry[] = [];
  const walkGeos: THREE.BufferGeometry[] = [];
  const roadSegments: Segment[] = [];
  for (const c of CITIES) buildCity(c, batch, colliders, lanes, lamps, roadGeos, dirtGeos, walkGeos, roadSegments);
  ruralStructures(batch, colliders, new RNG(4242));

  const group = new THREE.Group();

  // solid batch
  if (batch.solid.length) {
    const g = mergeGeometries(batch.solid, false)!;
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  // facades
  for (const [key, geos] of batch.facade) {
    const g = mergeGeometries(geos, false)!;
    const tex = facadeTextures(key);
    const style = FACADES[key];
    const m = new THREE.MeshStandardMaterial({
      map: tex.map,
      emissiveMap: tex.emissive,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0,
      roughness: style.roughness,
      metalness: style.metalness,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'facade';
    group.add(mesh);
  }
  // roads
  if (roadGeos.length) {
    const g = mergeGeometries(roadGeos, false)!;
    const m = new THREE.MeshStandardMaterial({ map: roadTexture(false), roughness: 0.95 });
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (dirtGeos.length) {
    const g = mergeGeometries(dirtGeos, false)!;
    const m = new THREE.MeshStandardMaterial({ map: roadTexture(true), roughness: 1 });
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (walkGeos.length) {
    const g = mergeGeometries(walkGeos, false)!;
    const m = new THREE.MeshStandardMaterial({ map: sidewalkTexture(), roughness: 0.95 });
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  // signs (separate meshes so they can carry individual textures)
  for (const s of SIGNS) {
    const tex = signTexture(s.text, s.bg, s.fg);
    const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.35, roughness: 0.6 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.7 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, 0.2), [edge, edge, edge, edge, m, m]);
    mesh.position.set(s.x, s.y, s.z);
    mesh.name = 'sign';
    group.add(mesh);
  }
  return { group, colliders, lanes, lamps, roadSegments };
}

// ---------------------------------------------------------------------------
// Lane graph for AI traffic
// ---------------------------------------------------------------------------
export interface LaneNode extends RoadLane {
  len: number;
  next: LaneNode[];
}

function roundToRoad(v: number, c: City, isX: boolean) {
  const pitch = c.block + c.road;
  const center = isX ? c.x : c.z;
  const extent = isX ? c.w : c.d;
  const n = Math.max(2, Math.floor(extent / pitch));
  const start = center - (n * pitch) / 2;
  return start + Math.round((v - start) / pitch) * pitch;
}

/** Split city lanes into per-block segments with right-hand offsets and connect them at intersections */
export function buildLaneGraph(raw: RoadLane[]): LaneNode[] {
  const nodes: LaneNode[] = [];
  for (const c of CITIES) {
    const pitch = c.block + c.road;
    const off = c.road * 0.25;
    for (const l of raw) {
      const midx = (l.ax + l.bx) / 2;
      const midz = (l.az + l.bz) / 2;
      if (Math.abs(midx - c.x) > c.w / 2 + c.road || Math.abs(midz - c.z) > c.d / 2 + c.road) continue;
      const dx = l.bx - l.ax;
      const dz = l.bz - l.az;
      const vertical = Math.abs(dz) > Math.abs(dx);
      let ox = 0;
      let oz = 0;
      if (vertical) ox = dz > 0 ? -off : off;
      else oz = dx > 0 ? off : -off;
      // snap both ends to grid intersections
      const s = vertical ? roundToRoad(l.az, c, false) : roundToRoad(l.ax, c, true);
      const e = vertical ? roundToRoad(l.bz, c, false) : roundToRoad(l.bx, c, true);
      const fixed = vertical ? roundToRoad(l.ax, c, true) : roundToRoad(l.az, c, false);
      const n = Math.max(1, Math.round(Math.abs(e - s) / pitch));
      const step = (e - s) / n;
      for (let i = 0; i < n; i++) {
        const p0 = s + step * i;
        const p1 = s + step * (i + 1);
        const ax = vertical ? fixed : p0;
        const bx = vertical ? fixed : p1;
        const az = vertical ? p0 : fixed;
        const bz = vertical ? p1 : fixed;
        nodes.push({ ax: ax + ox, az: az + oz, bx: bx + ox, bz: bz + oz, y: l.y, len: Math.abs(step), next: [] });
      }
    }
  }
  for (const a of nodes) {
    const adx = a.bx - a.ax;
    const adz = a.bz - a.az;
    const al = Math.hypot(adx, adz);
    for (const b of nodes) {
      if (a === b) continue;
      const d = Math.hypot(b.ax - a.bx, b.az - a.bz);
      if (d > 12) continue;
      const bdx = b.bx - b.ax;
      const bdz = b.bz - b.az;
      const dot = adx * bdx + adz * bdz;
      if (dot < -0.5 * al * Math.hypot(bdx, bdz)) continue; // no U-turns
      a.next.push(b);
    }
  }
  // prune dead ends iteratively so every remaining lane has valid successors
  let alive = new Set(nodes);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of alive) {
      n.next = n.next.filter((m) => alive.has(m));
      if (n.next.length === 0) {
        alive.delete(n);
        changed = true;
      }
    }
  }
  alive = new Set([...alive]);
  return [...alive];
}
