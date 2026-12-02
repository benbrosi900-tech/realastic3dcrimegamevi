import * as THREE from 'three';

export type WeaponId = 'fists' | 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  price: number;
  damage: number;
  fireRate: number; // shots per second
  range: number;
  pellets: number;
  spread: number;
  color: number;
}

export const WEAPONS: WeaponDef[] = [
  { id: 'fists', name: 'Fists', price: 0, damage: 0, fireRate: 2, range: 2, pellets: 0, spread: 0, color: 0 },
  { id: 'pistol', name: 'Pistol', price: 0, damage: 25, fireRate: 4, range: 60, pellets: 1, spread: 0.02, color: 0x2b2b2b },
  { id: 'smg', name: 'Micro SMG', price: 2500, damage: 14, fireRate: 11, range: 55, pellets: 1, spread: 0.05, color: 0x3a3a3a },
  { id: 'shotgun', name: 'Pump Shotgun', price: 4000, damage: 16, fireRate: 1.2, range: 30, pellets: 6, spread: 0.12, color: 0x4a3a2a },
  { id: 'rifle', name: 'Carbine Rifle', price: 9000, damage: 32, fireRate: 7, range: 90, pellets: 1, spread: 0.025, color: 0x2f3b2f },
  { id: 'sniper', name: 'Sniper Rifle', price: 15000, damage: 120, fireRate: 0.7, range: 200, pellets: 1, spread: 0.003, color: 0x1f2937 },
];

export const weaponById = (id: WeaponId) => WEAPONS.find((w) => w.id === id)!;

const dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6, metalness: 0.5 });

/** Small primitive weapon models, oriented along -z (barrel forward), held at the origin (grip) */
export function buildWeaponModel(id: WeaponId): THREE.Group {
  const g = new THREE.Group();
  if (id === 'fists') return g;
  const def = weaponById(id);
  const body = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.5, metalness: 0.6 });
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, m = body) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  switch (id) {
    case 'pistol':
      add(0.05, 0.14, 0.08, 0, 0, 0); // grip
      add(0.05, 0.06, 0.26, 0, 0.1, -0.1); // slide
      add(0.04, 0.04, 0.3, 0, 0.1, -0.12, dark);
      break;
    case 'smg':
      add(0.05, 0.16, 0.08, 0, 0, 0);
      add(0.06, 0.08, 0.4, 0, 0.1, -0.14);
      add(0.04, 0.2, 0.06, 0, -0.06, -0.14, dark); // magazine
      add(0.03, 0.03, 0.14, 0, 0.1, -0.4, dark);
      break;
    case 'shotgun':
      add(0.06, 0.12, 0.1, 0, 0, 0);
      add(0.06, 0.07, 0.75, 0, 0.1, -0.3);
      add(0.05, 0.05, 0.8, 0, 0.16, -0.32, dark);
      add(0.05, 0.1, 0.3, 0, 0.06, 0.2); // stock
      break;
    case 'rifle':
      add(0.05, 0.14, 0.08, 0, 0, 0);
      add(0.06, 0.08, 0.7, 0, 0.1, -0.25);
      add(0.04, 0.22, 0.06, 0, -0.06, -0.1, dark);
      add(0.03, 0.03, 0.4, 0, 0.1, -0.7, dark);
      add(0.05, 0.08, 0.26, 0, 0.08, 0.18);
      add(0.03, 0.06, 0.12, 0, 0.18, -0.2, dark); // sight
      break;
    case 'sniper':
      add(0.05, 0.14, 0.08, 0, 0, 0);
      add(0.06, 0.07, 0.9, 0, 0.1, -0.35);
      add(0.03, 0.03, 0.6, 0, 0.1, -0.95, dark);
      add(0.05, 0.08, 0.3, 0, 0.08, 0.2);
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 10), dark);
      scope.rotation.x = Math.PI / 2;
      scope.position.set(0, 0.19, -0.25);
      g.add(scope);
      break;
  }
  return g;
}
