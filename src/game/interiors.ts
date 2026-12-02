import * as THREE from 'three';
import { AABB } from './buildings';
import { buildCharacter, Character } from './character';

/**
 * Interiors (1.5.1). Rooms are built far below the map; the player is teleported inside when entering
 * a building. Each room exposes interaction points used by the robbery flows.
 */
export type InteriorKind = 'bank' | 'shop' | 'jewelry' | 'lobby';
export type PointKind = 'teller' | 'vault' | 'cash' | 'register' | 'case' | 'elevator' | 'exit';

export interface InteriorPoint {
  id: string;
  kind: PointKind;
  x: number;
  y: number;
  z: number;
  label: string;
  done: boolean;
  mesh?: THREE.Object3D; // visual that changes when done (glass case, cash pile)
  extra?: THREE.Object3D;
}

export interface Interior {
  kind: InteriorKind;
  group: THREE.Group;
  center: { x: number; y: number; z: number };
  spawn: { x: number; z: number; yaw: number };
  floorY: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  colliders: AABB[];
  points: InteriorPoint[];
  npcs: Character[];
  reset(): void;
}

export const INTERIOR_Y = -400;

const mat = (color: number | string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.1, clearcoat: 1 });
export const brokenGlass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, roughness: 0.6 });

function box(g: THREE.Group, w: number, h: number, d: number, x: number, yb: number, z: number, m: THREE.Material, colliders?: AABB[]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, yb + h / 2, z);
  mesh.receiveShadow = true;
  g.add(mesh);
  if (colliders) colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h });
  return mesh;
}

function room(g: THREE.Group, cx: number, cz: number, w: number, d: number, h: number, floorC: string, wallC: string, colliders: AABB[]) {
  const y = INTERIOR_Y;
  box(g, w, 0.2, d, cx, y - 0.2, cz, mat(floorC));
  box(g, w, 0.2, d, cx, y + h, cz, mat('#dcdcdc'));
  box(g, w, h, 0.3, cx, y, cz - d / 2, mat(wallC), colliders);
  box(g, w, h, 0.3, cx, y, cz + d / 2, mat(wallC), colliders);
  box(g, 0.3, h, d, cx - w / 2, y, cz, mat(wallC), colliders);
  box(g, 0.3, h, d, cx + w / 2, y, cz, mat(wallC), colliders);
  // ceiling light panels (the game moves a single shared point light into the active room)
  for (let i = -1; i <= 1; i++) {
    box(g, 2.4, 0.08, 1, cx + (i * w) / 3.2, y + h - 0.1, cz, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6dd, emissiveIntensity: 1.2 }));
  }
  // skirting & door frame on the +z wall (exit)
  const door = box(g, 2.2, 3, 0.35, cx, y, cz + d / 2, mat('#3a2a1a'));
  door.position.z = cz + d / 2 - 0.02;
  box(g, 1.1, 0.25, 0.25, cx, y + 2.6, cz + d / 2 - 0.3, new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 1 }));
  return { x: cx, z: cz, y };
}

function npc(g: THREE.Group, x: number, z: number, yaw: number, shirt: number): Character {
  const c = buildCharacter({ shirt, pants: 0x222222 });
  c.group.position.set(x, INTERIOR_Y, z);
  c.group.rotation.y = yaw;
  g.add(c.group);
  return c;
}

export function buildInteriors(): Record<InteriorKind, Interior> {
  const out = {} as Record<InteriorKind, Interior>;
  const make = (kind: InteriorKind, idx: number, builder: (g: THREE.Group, cx: number, cz: number, colliders: AABB[], points: InteriorPoint[], npcs: Character[]) => { w: number; d: number }) => {
    const g = new THREE.Group();
    const cx = -1400 + idx * 160;
    const cz = 0;
    const colliders: AABB[] = [];
    const points: InteriorPoint[] = [];
    const npcs: Character[] = [];
    const { w, d } = builder(g, cx, cz, colliders, points, npcs);
    const exit: InteriorPoint = { id: 'exit', kind: 'exit', x: cx, y: INTERIOR_Y, z: cz + d / 2 - 1.2, label: 'Leave the building', done: false };
    points.push(exit);
    const states = points.map((p) => ({ p, mat: (p.mesh as THREE.Mesh | undefined)?.material }));
    out[kind] = {
      kind,
      group: g,
      center: { x: cx, y: INTERIOR_Y + 3.2, z: cz },
      spawn: { x: cx, z: cz + d / 2 - 2.5, yaw: Math.PI },
      floorY: INTERIOR_Y,
      bounds: { minX: cx - w / 2 + 0.5, maxX: cx + w / 2 - 0.5, minZ: cz - d / 2 + 0.5, maxZ: cz + d / 2 - 0.5 },
      colliders,
      points,
      npcs,
      reset() {
        for (const s of states) {
          s.p.done = false;
          if (s.p.mesh) {
            s.p.mesh.visible = true;
            if (s.mat) (s.p.mesh as THREE.Mesh).material = s.mat as THREE.Material;
          }
          if (s.p.extra) s.p.extra.visible = true;
        }
      },
    };
  };

  // ---------------- BANK
  make('bank', 0, (g, cx, cz, col, pts, npcs) => {
    const w = 26;
    const d = 18;
    room(g, cx, cz, w, d, 5, '#cbbfa6', '#e8e2d2', col);
    // columns
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.8, 5, 0.8, cx + sx * 8, INTERIOR_Y, cz + sz * 4, mat('#d6d0c0'), col);
    // teller counter across the room
    box(g, 16, 1.1, 0.8, cx, INTERIOR_Y, cz - 2, mat('#5a3d2a'), col);
    box(g, 16, 1.6, 0.06, cx, INTERIOR_Y + 1.1, cz - 2.2, glassMat);
    for (let i = -1; i <= 1; i++) {
      box(g, 0.5, 0.3, 0.4, cx + i * 5, INTERIOR_Y + 1.1, cz - 1.9, mat('#222'));
      npcs.push(npc(g, cx + i * 5, cz - 3.2, 0, [0x1e3a8a, 0x7c2d12, 0x14532d][i + 1]));
    }
    pts.push({ id: 'teller', kind: 'teller', x: cx, y: INTERIOR_Y, z: cz - 1.2, label: 'Aim at the teller', done: false });
    // vault door at back wall + vault room
    const vaultDoor = box(g, 3.2, 3.6, 0.5, cx - 8, INTERIOR_Y, cz - d / 2 + 0.4, mat('#9aa3ad', { metalness: 0.8, roughness: 0.3 }));
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.08, 8, 20), mat('#cbd5e1', { metalness: 0.9, roughness: 0.2 }));
    wheel.position.set(cx - 8, INTERIOR_Y + 1.8, cz - d / 2 + 0.75);
    g.add(wheel);
    pts.push({ id: 'vault', kind: 'vault', x: cx - 8, y: INTERIOR_Y, z: cz - d / 2 + 1.8, label: 'Hack the vault', done: false, mesh: vaultDoor, extra: wheel });
    // cash piles (revealed after the vault is open) along the back-left wall
    for (let i = 0; i < 3; i++) {
      const pile = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.26), mat('#15803d'));
        m.position.set((k % 2) * 0.55, Math.floor(k / 2) * 0.13, 0);
        pile.add(m);
      }
      pile.position.set(cx - 11 + i * 2, INTERIOR_Y + 1.0, cz - d / 2 + 1.0);
      g.add(pile);
      box(g, 1.4, 1, 0.8, cx - 10.7 + i * 2, INTERIOR_Y, cz - d / 2 + 1.0, mat('#4b5563'), col);
      pts.push({ id: `cash${i}`, kind: 'cash', x: cx - 10.7 + i * 2, y: INTERIOR_Y, z: cz - d / 2 + 2.2, label: 'Grab the cash', done: false, mesh: pile });
    }
    // waiting area
    box(g, 4, 0.5, 1, cx + 6, INTERIOR_Y, cz + 4, mat('#7c3f2a'), col);
    box(g, 4, 0.5, 1, cx + 6, INTERIOR_Y, cz + 6.5, mat('#7c3f2a'), col);
    return { w, d };
  });

  // ---------------- STORE
  make('shop', 1, (g, cx, cz, col, pts, npcs) => {
    const w = 14;
    const d = 12;
    room(g, cx, cz, w, d, 3.6, '#9ca3af', '#e5e7eb', col);
    // shelves
    for (let i = -1; i <= 1; i++) {
      box(g, 1, 1.8, 6, cx + i * 3, INTERIOR_Y, cz + 1, mat('#6b7280'), col);
      for (let k = 0; k < 6; k++) box(g, 0.9, 0.3, 0.6, cx + i * 3, INTERIOR_Y + 0.5 + (k % 3) * 0.55, cz - 1 + Math.floor(k / 3) * 3, mat(['#ef4444', '#3b82f6', '#f59e0b', '#22c55e', '#a855f7', '#f97316'][k]));
    }
    // counter with register
    box(g, 5, 1.0, 0.8, cx - 3.5, INTERIOR_Y, cz - 4.2, mat('#374151'), col);
    const reg = box(g, 0.6, 0.4, 0.5, cx - 3.5, INTERIOR_Y + 1.0, cz - 4.2, mat('#111827', { metalness: 0.4 }));
    npcs.push(npc(g, cx - 3.5, cz - 5.2, 0, 0xb91c1c));
    pts.push({ id: 'register', kind: 'register', x: cx - 3.5, y: INTERIOR_Y, z: cz - 3.3, label: 'Aim at the register', done: false, mesh: reg });
    // fridge wall
    box(g, 6, 2.2, 0.8, cx + 3, INTERIOR_Y, cz - 5.2, mat('#cbd5e1', { metalness: 0.3 }), col);
    box(g, 5.6, 1.6, 0.05, cx + 3, INTERIOR_Y + 0.4, cz - 4.78, glassMat);
    return { w, d };
  });

  // ---------------- JEWELRY
  make('jewelry', 2, (g, cx, cz, col, pts, npcs) => {
    const w = 18;
    const d = 13;
    room(g, cx, cz, w, d, 4, '#f3e8d2', '#f8f1e4', col);
    // display cases
    const spots = [
      [-5, 1],
      [-1.5, 1],
      [2, 1],
      [5.5, 1],
    ];
    spots.forEach(([ox, oz], i) => {
      box(g, 2.2, 0.9, 1.1, cx + ox, INTERIOR_Y, cz + oz, mat('#3f2d1d'), col);
      const glass = box(g, 2.2, 0.6, 1.1, cx + ox, INTERIOR_Y + 0.9, cz + oz, glassMat);
      const jewels = new THREE.Group();
      for (let k = 0; k < 6; k++) {
        const j = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshStandardMaterial({ color: [0xfacc15, 0x60a5fa, 0xf472b6, 0x34d399, 0xf87171, 0xffffff][k], emissive: 0x333333, metalness: 0.9, roughness: 0.1 }));
        j.position.set(-0.8 + k * 0.32, 0, 0);
        jewels.add(j);
      }
      jewels.position.set(cx + ox, INTERIOR_Y + 1.05, cz + oz);
      g.add(jewels);
      pts.push({ id: `case${i}`, kind: 'case', x: cx + ox, y: INTERIOR_Y, z: cz + oz + 1.4, label: 'Smash the display case', done: false, mesh: glass, extra: jewels });
    });
    // counter + register + clerk
    box(g, 6, 1.0, 0.8, cx + 3, INTERIOR_Y, cz - 4.5, mat('#3f2d1d'), col);
    const reg = box(g, 0.6, 0.4, 0.5, cx + 3, INTERIOR_Y + 1.0, cz - 4.5, mat('#111827', { metalness: 0.4 }));
    npcs.push(npc(g, cx + 3, cz - 5.4, 0, 0x6d28d9));
    pts.push({ id: 'register', kind: 'register', x: cx + 3, y: INTERIOR_Y, z: cz - 3.6, label: 'Aim at the clerk so nobody calls the police', done: false, mesh: reg });
    // wall displays
    for (let i = 0; i < 4; i++) box(g, 1.6, 1.2, 0.2, cx - 6 + i * 2.2, INTERIOR_Y + 1.4, cz - d / 2 + 0.35, mat('#5b21b6'));
    return { w, d };
  });

  // ---------------- TOWER LOBBY
  make('lobby', 3, (g, cx, cz, col, pts, npcs) => {
    const w = 22;
    const d = 16;
    room(g, cx, cz, w, d, 6, '#1f2937', '#374151', col);
    // reception
    box(g, 8, 1.1, 1.2, cx + 4, INTERIOR_Y, cz - 2, mat('#111827', { metalness: 0.3, roughness: 0.4 }), col);
    npcs.push(npc(g, cx + 4, cz - 3.2, 0, 0x0f766e));
    // elevator bank at back wall
    for (let i = -1; i <= 1; i += 2) {
      box(g, 2.4, 3.2, 0.3, cx - 5 + i * 1.8, INTERIOR_Y, cz - d / 2 + 0.4, mat('#9ca3af', { metalness: 0.9, roughness: 0.25 }));
      box(g, 0.06, 3.0, 0.1, cx - 5 + i * 1.8, INTERIOR_Y + 0.1, cz - d / 2 + 0.58, mat('#111'));
    }
    box(g, 0.3, 0.3, 0.1, cx - 5, INTERIOR_Y + 1.3, cz - d / 2 + 0.6, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x38bdf8, emissiveIntensity: 2 }));
    pts.push({ id: 'elevator', kind: 'elevator', x: cx - 5, y: INTERIOR_Y, z: cz - d / 2 + 1.6, label: 'Take the elevator to the roof', done: false });
    // planters & seating
    for (const sx of [-1, 1]) {
      box(g, 1.4, 0.6, 1.4, cx + sx * 8, INTERIOR_Y, cz + 4, mat('#3f3f46'), col);
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), mat('#16a34a'));
      leaf.position.set(cx + sx * 8, INTERIOR_Y + 1.5, cz + 4);
      g.add(leaf);
    }
    box(g, 5, 0.5, 1, cx, INTERIOR_Y, cz + 5, mat('#7f1d1d'), col);
    // big logo wall
    box(g, 6, 2, 0.1, cx + 4, INTERIOR_Y + 3, cz - d / 2 + 0.3, new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0x7f1d1d, emissiveIntensity: 0.4 }));
    return { w, d };
  });

  return out;
}
