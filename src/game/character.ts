import * as THREE from 'three';

/** Simple articulated on-foot character */
export interface Outfit {
  shirt: number;
  pants: number;
  skin: number;
}

export interface Character {
  group: THREE.Group;
  animate(t: number, moving: boolean, sprint: boolean): void;
  setOutfit(o: Partial<Outfit>): void;
  setAiming(a: boolean): void;
  hand: THREE.Group; // right hand attachment point (weapons)
}

export function buildCharacter(outfit: Partial<Outfit> = {}): Character {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: outfit.skin ?? 0xd9a981, roughness: 0.8 });
  const shirt = new THREE.MeshStandardMaterial({ color: outfit.shirt ?? 0x2b3a67, roughness: 0.9 });
  const pants = new THREE.MeshStandardMaterial({ color: outfit.pants ?? 0x1d1d22, roughness: 0.9 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.9 });

  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  // torso
  const torso = mk(new THREE.BoxGeometry(0.42, 0.6, 0.24), shirt, g);
  torso.position.y = 1.18;
  // hips
  const hips = mk(new THREE.BoxGeometry(0.38, 0.18, 0.22), pants, g);
  hips.position.y = 0.82;
  // head
  const head = mk(new THREE.SphereGeometry(0.14, 14, 12), skin, g);
  head.position.y = 1.64;
  const cap = mk(new THREE.SphereGeometry(0.145, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hair, g);
  cap.position.y = 1.66;
  // neck
  const neck = mk(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 8), skin, g);
  neck.position.y = 1.5;

  // limbs with pivots at shoulders / hips
  const limb = (len: number, r: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const m = mk(new THREE.CylinderGeometry(r, r * 0.85, len, 8), mat, pivot);
    m.position.y = -len / 2;
    g.add(pivot);
    return pivot;
  };
  const armL = limb(0.56, 0.06, shirt, -0.27, 1.44, 0);
  const armR = limb(0.56, 0.06, shirt, 0.27, 1.44, 0);
  const handL = mk(new THREE.SphereGeometry(0.06, 8, 8), skin, armL);
  handL.position.y = -0.58;
  const handR = mk(new THREE.SphereGeometry(0.06, 8, 8), skin, armR);
  handR.position.y = -0.58;
  const legL = limb(0.76, 0.08, pants, -0.11, 0.76, 0);
  const legR = limb(0.76, 0.08, pants, 0.11, 0.76, 0);
  const footL = mk(new THREE.BoxGeometry(0.12, 0.08, 0.26), shoe, legL);
  footL.position.set(0, -0.78, 0.05);
  const footR = mk(new THREE.BoxGeometry(0.12, 0.08, 0.26), shoe, legR);
  footR.position.set(0, -0.78, 0.05);

  const hand = new THREE.Group();
  hand.position.y = -0.6;
  armR.add(hand);
  let aiming = false;

  let phase = 0;
  const animate = (dt: number, moving: boolean, sprint: boolean) => {
    const target = moving ? (sprint ? 1.1 : 0.75) : 0;
    if (moving) phase += dt * (sprint ? 13 : 8);
    const s = Math.sin(phase) * target;
    // forward is -z: swing about x axis
    legL.rotation.x = s;
    legR.rotation.x = -s;
    armL.rotation.x = -s * 0.8;
    armR.rotation.x = s * 0.8;
    if (!moving) {
      legL.rotation.x *= 0.8;
      legR.rotation.x *= 0.8;
      armL.rotation.x *= 0.8;
      armR.rotation.x *= 0.8;
    }
    if (aiming) {
      // both arms forward holding the weapon
      armR.rotation.x = -Math.PI / 2;
      armL.rotation.x = -Math.PI / 2;
      armL.rotation.z = 0.5;
    } else armL.rotation.z = 0;
    const bob = moving ? Math.abs(Math.cos(phase)) * (sprint ? 0.08 : 0.04) : 0;
    torso.position.y = 1.18 + bob;
    head.position.y = 1.64 + bob;
    cap.position.y = 1.66 + bob;
    neck.position.y = 1.5 + bob;
    hips.position.y = 0.82 + bob * 0.5;
    armL.position.y = armR.position.y = 1.44 + bob;
    torso.rotation.x = moving ? 0.12 : 0;
  };

  const setOutfit = (o: Partial<Outfit>) => {
    if (o.shirt !== undefined) shirt.color.setHex(o.shirt);
    if (o.pants !== undefined) pants.color.setHex(o.pants);
    if (o.skin !== undefined) skin.color.setHex(o.skin);
  };
  const setAiming = (a: boolean) => {
    aiming = a;
  };
  return { group: g, animate, setOutfit, setAiming, hand };
}
