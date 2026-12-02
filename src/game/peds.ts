import * as THREE from 'three';
import { CITIES, City } from './terrain';
import { RNG } from './noise';

/**
 * Pedestrians (street life). Rendered with instanced body parts (8 draw calls for the whole crowd),
 * animated on the CPU. Peds walk block perimeters on the sidewalk, cross at corners, idle in groups,
 * flee from guns/gunfire and get knocked down by cars.
 */

export interface Block {
  city: City;
  i: number;
  j: number;
  x: number;
  z: number;
  half: number; // sidewalk path half-size
  y: number;
}

export function cityBlocks(): Block[] {
  const out: Block[] = [];
  for (const c of CITIES) {
    const pitch = c.block + c.road;
    const cols = Math.max(2, Math.floor(c.w / pitch));
    const rows = Math.max(2, Math.floor(c.d / pitch));
    const x0 = c.x - (cols * pitch) / 2;
    const z0 = c.z - (rows * pitch) / 2;
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        out.push({ city: c, i, j, x: x0 + i * pitch + c.road / 2 + c.block / 2, z: z0 + j * pitch + c.road / 2 + c.block / 2, half: c.block / 2 + 0.6, y: c.height + (c.dirt ? 0 : 0.25) });
      }
  }
  return out;
}

type PedState = 'walk' | 'cross' | 'idle' | 'flee' | 'down' | 'off';

interface Ped {
  state: PedState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  block: Block | null;
  s: number; // perimeter parameter
  dir: 1 | -1;
  speed: number;
  phase: number;
  timer: number;
  from: { x: number; z: number };
  to: { x: number; z: number; block: Block | null };
  scale: number;
  hat: boolean;
  fleeX: number;
  fleeZ: number;
}

// GTA IV-ish wardrobe
const SHIRTS = [0x8b1a1a, 0x1f2937, 0x111827, 0x374151, 0xf3f4f6, 0x1e3a8a, 0x7c2d12, 0x065f46, 0x9a3412, 0x4b5563, 0xb91c1c, 0x1d4ed8, 0xd1d5db, 0x3f3f46, 0x78350f, 0x0f766e, 0xc2410c, 0xe5e7eb];
const PANTS = [0x1f2937, 0x111827, 0x374151, 0x1e3a8a, 0x4b5563, 0x6b7280, 0xd6d3d1, 0x3f3f46, 0x292524, 0x1e40af, 0x57534e];
const SKINS = [0xf1c9a5, 0xd9a981, 0xc68642, 0x8d5524, 0x5c3a1e, 0xe8beac, 0xa16e4b];
const HAIR = [0x111111, 0x2a1a10, 0x4a2f1a, 0x6b4a2a, 0xc9a24a, 0x333333, 0x7a0000, 0xffffff];

export class Pedestrians {
  group = new THREE.Group();
  peds: Ped[] = [];
  blocks: Block[] = [];
  parts: Record<string, THREE.InstancedMesh> = {};
  count: number;
  rng = new RNG(31337);
  private dummy = new THREE.Object3D();
  private m = new THREE.Matrix4();
  private m2 = new THREE.Matrix4();
  private base = new THREE.Matrix4();
  private colors: { shirt: number; pants: number; skin: number; hair: number }[] = [];
  time = 0;

  constructor(count = 160) {
    this.count = count;
    this.blocks = cityBlocks();
    const mk = (name: string, geo: THREE.BufferGeometry, shadow = true) => {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.castShadow = shadow;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      this.parts[name] = im;
      this.group.add(im);
    };
    mk('torso', new THREE.BoxGeometry(0.42, 0.6, 0.24));
    mk('hips', new THREE.BoxGeometry(0.38, 0.18, 0.22), false);
    mk('head', new THREE.SphereGeometry(0.14, 10, 8), false);
    mk('hair', new THREE.SphereGeometry(0.148, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), false);
    const limb = (len: number, r: number) => {
      const g = new THREE.CylinderGeometry(r, r * 0.85, len, 7);
      g.translate(0, -len / 2, 0);
      return g;
    };
    mk('armL', limb(0.56, 0.06), false);
    mk('armR', limb(0.56, 0.06), false);
    mk('legL', limb(0.76, 0.08));
    mk('legR', limb(0.76, 0.08));
    for (let i = 0; i < count; i++) {
      this.peds.push({ state: 'off', x: 0, y: -1000, z: 0, yaw: 0, block: null, s: 0, dir: 1, speed: 1.3, phase: Math.random() * 6, timer: 0, from: { x: 0, z: 0 }, to: { x: 0, z: 0, block: null }, scale: 0.92 + Math.random() * 0.16, hat: Math.random() < 0.35, fleeX: 0, fleeZ: 0 });
      this.colors.push({ shirt: this.rng.pick(SHIRTS), pants: this.rng.pick(PANTS), skin: this.rng.pick(SKINS), hair: this.rng.pick(HAIR) });
      const c = this.colors[i];
      const col = new THREE.Color();
      this.parts.torso.setColorAt(i, col.setHex(c.shirt));
      this.parts.armL.setColorAt(i, col.setHex(c.shirt));
      this.parts.armR.setColorAt(i, col.setHex(c.shirt));
      this.parts.hips.setColorAt(i, col.setHex(c.pants));
      this.parts.legL.setColorAt(i, col.setHex(c.pants));
      this.parts.legR.setColorAt(i, col.setHex(c.pants));
      this.parts.head.setColorAt(i, col.setHex(c.skin));
      this.parts.hair.setColorAt(i, col.setHex(this.peds[i].hat ? this.rng.pick([0x111111, 0xb91c1c, 0x1e3a8a, 0xf3f4f6]) : c.hair));
    }
    for (const p of Object.values(this.parts)) if (p.instanceColor) p.instanceColor.needsUpdate = true;
  }

  private perimeterPos(b: Block, s: number, out: { x: number; z: number; yaw: number }) {
    const side = b.half * 2;
    const total = side * 4;
    s = ((s % total) + total) % total;
    const k = Math.floor(s / side);
    const t = s - k * side;
    // clockwise starting at the NW corner (-x,-z)
    if (k === 0) {
      out.x = b.x - b.half + t;
      out.z = b.z - b.half;
      out.yaw = -Math.PI / 2;
    } else if (k === 1) {
      out.x = b.x + b.half;
      out.z = b.z - b.half + t;
      out.yaw = Math.PI;
    } else if (k === 2) {
      out.x = b.x + b.half - t;
      out.z = b.z + b.half;
      out.yaw = Math.PI / 2;
    } else {
      out.x = b.x - b.half;
      out.z = b.z + b.half - t;
      out.yaw = 0;
    }
  }

  private spawn(p: Ped, px: number, pz: number) {
    // pick a block 40..260 m from the player
    for (let tries = 0; tries < 12; tries++) {
      const b = this.blocks[Math.floor(Math.random() * this.blocks.length)];
      const d = Math.hypot(b.x - px, b.z - pz);
      if (d < 40 || d > 260) continue;
      p.block = b;
      p.s = Math.random() * b.half * 8;
      p.dir = Math.random() < 0.5 ? 1 : -1;
      p.speed = 1.1 + Math.random() * 0.6;
      p.y = b.y;
      const r = Math.random();
      p.state = r < 0.18 ? 'idle' : 'walk';
      p.timer = p.state === 'idle' ? 4 + Math.random() * 12 : 0;
      const o = { x: 0, z: 0, yaw: 0 };
      this.perimeterPos(b, p.s, o);
      p.x = o.x;
      p.z = o.z;
      p.yaw = o.yaw + (p.state === 'idle' ? Math.random() * Math.PI * 2 : p.dir === 1 ? 0 : Math.PI);
      return;
    }
    p.state = 'off';
    p.y = -1000;
  }

  /** Called by the game each frame */
  update(dt: number, player: THREE.Vector3, playerSpeed: number, threat: boolean, inVehicle: boolean, vehicleLength: number, onHit: (p: Ped, fatal: boolean) => void) {
    this.time += dt;
    const o = { x: 0, z: 0, yaw: 0 };
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      const dx = p.x - player.x;
      const dz = p.z - player.z;
      const d2 = dx * dx + dz * dz;
      if (p.state === 'off' || d2 > 340 * 340) {
        if (Math.random() < dt * 2) this.spawn(p, player.x, player.z);
        this.write(i, p, 0);
        continue;
      }
      const d = Math.sqrt(d2);
      // reactions
      if (threat && d < 14 && p.state !== 'down' && p.state !== 'flee') this.startFlee(p, player);
      // hit by the player's vehicle
      if (inVehicle && Math.abs(playerSpeed) > 3 && d < vehicleLength * 0.5 + 0.6 && p.state !== 'down') {
        p.state = 'down';
        p.timer = 6;
        p.fleeX = dx / (d || 1);
        p.fleeZ = dz / (d || 1);
        onHit(p, Math.abs(playerSpeed) > 12);
      }
      switch (p.state) {
        case 'walk': {
          const b = p.block!;
          p.s += p.dir * p.speed * dt;
          const side = b.half * 2;
          const total = side * 4;
          const sNorm = ((p.s % total) + total) % total;
          const atCorner = sNorm % side < p.speed * dt * 1.01;
          this.perimeterPos(b, p.s, o);
          p.x = o.x;
          p.z = o.z;
          const targetYaw = o.yaw + (p.dir === 1 ? 0 : Math.PI);
          p.yaw = lerpAngle(p.yaw, targetYaw, Math.min(1, dt * 8));
          if (atCorner && Math.random() < 0.3) this.startCross(p);
          else if (Math.random() < dt * 0.02) {
            p.state = 'idle';
            p.timer = 3 + Math.random() * 8;
          }
          break;
        }
        case 'cross': {
          const tx = p.to.x - p.x;
          const tz = p.to.z - p.z;
          const td = Math.hypot(tx, tz);
          if (td < 0.3) {
            p.block = p.to.block;
            p.state = 'walk';
            // find nearest perimeter parameter
            p.s = this.nearestS(p.block!, p.x, p.z);
          } else {
            p.x += (tx / td) * p.speed * dt;
            p.z += (tz / td) * p.speed * dt;
            p.yaw = lerpAngle(p.yaw, Math.atan2(-tx, -tz), Math.min(1, dt * 8));
          }
          break;
        }
        case 'idle':
          p.timer -= dt;
          p.yaw += Math.sin(this.time * 0.7 + p.phase) * dt * 0.3;
          if (p.timer <= 0) {
            p.state = 'walk';
            p.dir = Math.random() < 0.5 ? 1 : -1;
          }
          break;
        case 'flee':
          p.timer -= dt;
          p.x += p.fleeX * 4.6 * dt;
          p.z += p.fleeZ * 4.6 * dt;
          p.yaw = lerpAngle(p.yaw, Math.atan2(-p.fleeX, -p.fleeZ), Math.min(1, dt * 10));
          if (p.timer <= 0) {
            p.state = 'off';
            p.y = -1000;
          }
          break;
        case 'down':
          p.timer -= dt;
          if (p.timer > 5.4) {
            // thrown a little
            p.x += p.fleeX * 6 * dt;
            p.z += p.fleeZ * 6 * dt;
          }
          if (p.timer <= 0) {
            p.state = 'off';
            p.y = -1000;
          }
          break;
      }
      this.write(i, p, dt);
    }
    for (const part of Object.values(this.parts)) part.instanceMatrix.needsUpdate = true;
  }

  private nearestS(b: Block, x: number, z: number) {
    const side = b.half * 2;
    const o = { x: 0, z: 0, yaw: 0 };
    let best = 0;
    let bd = Infinity;
    for (let s = 0; s < side * 4; s += 1) {
      this.perimeterPos(b, s, o);
      const d = (o.x - x) ** 2 + (o.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  private startCross(p: Ped) {
    const b = p.block!;
    // neighbour block across the road at this corner
    const cx = Math.sign(p.x - b.x) || 1;
    const cz = Math.sign(p.z - b.z) || 1;
    const horizontal = Math.random() < 0.5;
    const nb = this.blocks.find((q) => q.city === b.city && q.i === b.i + (horizontal ? cx : 0) && q.j === b.j + (horizontal ? 0 : cz));
    if (!nb) return;
    p.from = { x: p.x, z: p.z };
    p.to = { x: horizontal ? nb.x - cx * nb.half : p.x, z: horizontal ? p.z : nb.z - cz * nb.half, block: nb };
    p.state = 'cross';
  }

  startFlee(p: Ped, from: THREE.Vector3) {
    const dx = p.x - from.x;
    const dz = p.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    p.fleeX = dx / d + (Math.random() - 0.5) * 0.4;
    p.fleeZ = dz / d + (Math.random() - 0.5) * 0.4;
    const n = Math.hypot(p.fleeX, p.fleeZ);
    p.fleeX /= n;
    p.fleeZ /= n;
    p.state = 'flee';
    p.timer = 5 + Math.random() * 4;
  }

  /** panic everyone within radius (gunfire) */
  panic(center: THREE.Vector3, radius: number) {
    for (const p of this.peds) {
      if (p.state === 'off' || p.state === 'down' || p.state === 'flee') continue;
      if ((p.x - center.x) ** 2 + (p.z - center.z) ** 2 < radius * radius) this.startFlee(p, center);
    }
  }

  /** hit test for bullets: returns ped index or -1 */
  shoot(origin: THREE.Vector3, dir: THREE.Vector3, range: number): { index: number; dist: number } | null {
    let best: { index: number; dist: number } | null = null;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (p.state === 'off' || p.state === 'down') continue;
      const px = p.x - origin.x;
      const py = p.y + 1 - origin.y;
      const pz = p.z - origin.z;
      const along = px * dir.x + py * dir.y + pz * dir.z;
      if (along < 0 || along > range) continue;
      const cx = px - dir.x * along;
      const cy = py - dir.y * along;
      const cz = pz - dir.z * along;
      if (cx * cx + cy * cy + cz * cz < 0.6 * 0.6 && (!best || along < best.dist)) best = { index: i, dist: along };
    }
    return best;
  }
  knockDown(index: number, from: THREE.Vector3) {
    const p = this.peds[index];
    const dx = p.x - from.x;
    const dz = p.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    p.fleeX = dx / d;
    p.fleeZ = dz / d;
    p.state = 'down';
    p.timer = 5.3;
  }

  /** positions of peds currently crossing roads (cars yield to them) */
  crossing(): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (const p of this.peds) if (p.state === 'cross' || p.state === 'flee') out.push(p);
    return out;
  }

  private write(i: number, p: Ped, dt: number) {
    const parts = this.parts;
    if (p.state === 'off') {
      this.m.makeScale(0, 0, 0);
      for (const part of Object.values(parts)) part.setMatrixAt(i, this.m);
      return;
    }
    const moving = p.state === 'walk' || p.state === 'cross' || p.state === 'flee';
    const run = p.state === 'flee';
    if (moving) p.phase += dt * (run ? 13 : 7.5);
    const swing = moving ? Math.sin(p.phase) * (run ? 1.0 : 0.65) : 0;
    const bob = moving ? Math.abs(Math.cos(p.phase)) * 0.04 : 0;
    const d = this.dummy;
    d.position.set(p.x, p.y, p.z);
    d.rotation.set(0, p.yaw, 0);
    d.scale.setScalar(p.scale);
    if (p.state === 'down') {
      // lying on the ground
      d.rotation.set(-Math.PI / 2, p.yaw, 0);
      d.position.y = p.y + 0.3;
    }
    d.updateMatrix();
    this.base.copy(d.matrix);
    const place = (part: THREE.InstancedMesh, x: number, y: number, z: number, rx = 0) => {
      this.m2.makeRotationX(rx);
      this.m2.setPosition(x, y, z);
      this.m.multiplyMatrices(this.base, this.m2);
      part.setMatrixAt(i, this.m);
    };
    place(parts.torso, 0, 1.18 + bob, 0, moving ? 0.1 : 0);
    place(parts.hips, 0, 0.82 + bob * 0.5, 0);
    place(parts.head, 0, 1.64 + bob, 0);
    place(parts.hair, 0, 1.66 + bob, 0);
    place(parts.armL, -0.27, 1.44 + bob, 0, -swing * 0.8);
    place(parts.armR, 0.27, 1.44 + bob, 0, swing * 0.8);
    place(parts.legL, -0.11, 0.76, 0, swing);
    place(parts.legR, 0.11, 0.76, 0, -swing);
  }
}

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
