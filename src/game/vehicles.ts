import * as THREE from 'three';

export type CarType = 'sports' | 'sedan' | 'suv' | 'muscle' | 'pickup' | 'police' | 'taxi';

export interface CarSpec {
  type: CarType;
  name: string;
  length: number;
  width: number;
  wheelRadius: number;
  body: [number, number][]; // side profile (x normalized -0.5..0.5, y meters)
  cabin: [number, number][];
  frontAxle: number; // normalized x
  rearAxle: number;
  maxSpeed: number; // m/s
  accel: number;
  grip: number;
  spoiler?: boolean;
  bed?: boolean;
  lightbar?: boolean;
  roofRack?: boolean;
  taxi?: boolean;
}

export const CAR_SPECS: Record<CarType, CarSpec> = {
  sports: {
    type: 'sports',
    name: 'Pegassi Vortex',
    length: 4.5,
    width: 1.98,
    wheelRadius: 0.34,
    body: [
      [-0.5, 0.3], [-0.5, 0.82], [-0.46, 0.9], [-0.25, 0.92], [0.08, 0.9], [0.34, 0.8], [0.47, 0.64], [0.5, 0.5], [0.5, 0.3],
    ],
    cabin: [[-0.31, 0.9], [-0.16, 1.22], [0.07, 1.22], [0.3, 0.9]],
    frontAxle: 0.34,
    rearAxle: -0.33,
    maxSpeed: 68,
    accel: 16,
    grip: 1.25,
    spoiler: true,
  },
  sedan: {
    type: 'sedan',
    name: 'Declasse Sentinel',
    length: 4.7,
    width: 1.86,
    wheelRadius: 0.33,
    body: [
      [-0.5, 0.35], [-0.5, 0.86], [-0.47, 0.94], [-0.3, 0.96], [0.05, 0.97], [0.3, 0.9], [0.48, 0.74], [0.5, 0.6], [0.5, 0.35],
    ],
    cabin: [[-0.34, 0.96], [-0.22, 1.44], [0.1, 1.44], [0.28, 0.96]],
    frontAxle: 0.33,
    rearAxle: -0.33,
    maxSpeed: 52,
    accel: 10,
    grip: 1.0,
  },
  suv: {
    type: 'suv',
    name: 'Gallivanter Baller',
    length: 4.9,
    width: 1.98,
    wheelRadius: 0.38,
    body: [
      [-0.5, 0.45], [-0.5, 1.02], [-0.48, 1.08], [0.24, 1.08], [0.44, 0.98], [0.5, 0.8], [0.5, 0.45],
    ],
    cabin: [[-0.48, 1.08], [-0.44, 1.88], [0.14, 1.88], [0.3, 1.08]],
    frontAxle: 0.33,
    rearAxle: -0.32,
    maxSpeed: 50,
    accel: 9,
    grip: 0.9,
    roofRack: true,
  },
  muscle: {
    type: 'muscle',
    name: 'Vapid Dominator',
    length: 4.95,
    width: 1.92,
    wheelRadius: 0.35,
    body: [
      [-0.5, 0.34], [-0.5, 0.86], [-0.47, 1.0], [-0.26, 1.0], [0.12, 1.0], [0.42, 0.94], [0.5, 0.8], [0.5, 0.34],
    ],
    cabin: [[-0.3, 1.0], [-0.18, 1.38], [0.08, 1.38], [0.2, 1.0]],
    frontAxle: 0.34,
    rearAxle: -0.33,
    maxSpeed: 60,
    accel: 14,
    grip: 0.85,
    spoiler: true,
  },
  pickup: {
    type: 'pickup',
    name: 'Vapid Sadler',
    length: 5.5,
    width: 2.02,
    wheelRadius: 0.4,
    body: [
      [-0.5, 0.48], [-0.5, 1.08], [0.2, 1.08], [0.42, 1.0], [0.5, 0.82], [0.5, 0.48],
    ],
    cabin: [[-0.17, 1.08], [-0.14, 1.9], [0.1, 1.9], [0.24, 1.08]],
    frontAxle: 0.32,
    rearAxle: -0.3,
    maxSpeed: 46,
    accel: 8,
    grip: 0.85,
    bed: true,
  },
  taxi: {
    type: 'taxi',
    name: 'Liberty Cab',
    length: 4.8,
    width: 1.86,
    wheelRadius: 0.33,
    body: [
      [-0.5, 0.35], [-0.5, 0.88], [-0.47, 0.96], [-0.3, 0.98], [0.06, 0.98], [0.3, 0.9], [0.48, 0.74], [0.5, 0.6], [0.5, 0.35],
    ],
    cabin: [[-0.36, 0.98], [-0.24, 1.48], [0.1, 1.48], [0.28, 0.98]],
    frontAxle: 0.33,
    rearAxle: -0.33,
    maxSpeed: 50,
    accel: 10,
    grip: 1.0,
    taxi: true,
  },
  police: {
    type: 'police',
    name: 'Police Cruiser',
    length: 4.9,
    width: 1.9,
    wheelRadius: 0.34,
    body: [
      [-0.5, 0.35], [-0.5, 0.88], [-0.47, 0.96], [-0.3, 0.98], [0.08, 0.98], [0.32, 0.9], [0.48, 0.74], [0.5, 0.6], [0.5, 0.35],
    ],
    cabin: [[-0.34, 0.98], [-0.22, 1.46], [0.1, 1.46], [0.28, 0.98]],
    frontAxle: 0.33,
    rearAxle: -0.33,
    maxSpeed: 60,
    accel: 13,
    grip: 1.1,
    lightbar: true,
  },
};

export const CAR_COLORS = [
  0xc0392b, 0x1f3a93, 0xf1c40f, 0x2c3e50, 0xecf0f1, 0x27ae60, 0xe67e22, 0x8e44ad, 0x16a085, 0x111111, 0x95a5a6, 0x7f1d1d,
];

export interface CarModel {
  group: THREE.Group;
  spec: CarSpec;
  frontPivots: THREE.Group[];
  wheels: THREE.Mesh[];
  brakeMats: THREE.MeshStandardMaterial[];
  headMats: THREE.MeshStandardMaterial[];
  headlights: THREE.SpotLight[];
  lightbar?: { red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial };
}

// shared materials
const tireMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.3, metalness: 0.9 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.7, metalness: 0.2 });
const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.15, metalness: 1 });
const glassMat = new THREE.MeshPhysicalMaterial({
  color: 0x1a2a38,
  roughness: 0.05,
  metalness: 0.6,
  transparent: true,
  opacity: 0.8,
  clearcoat: 1,
});
const plateMat = new THREE.MeshStandardMaterial({ color: 0xf5f1d6, roughness: 0.6 });

function extrudeProfile(points: [number, number][], length: number, width: number, bevel: number) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x * length, y);
    else shape.lineTo(x * length, y);
  });
  shape.closePath();
  const depth = Math.max(0.1, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 4,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2); // length x -> -z (forward), width z -> x
  g.computeVertexNormals();
  return g;
}

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function makeWheel(r: number, w: number, detailed: boolean): THREE.Mesh {
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, detailed ? 20 : 10), tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.02, detailed ? 16 : 8), rimMat);
  tire.add(rim);
  if (detailed) {
    // spokes
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, r * 1.1, 0.07), darkMat);
      s.rotation.x = (i / 5) * Math.PI;
      rim.add(s);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.18, r * 0.18, w + 0.06, 10), chromeMat);
    rim.add(hub);
  }
  return tire;
}

export function buildCar(type: CarType, color: number, detailed = true): CarModel {
  const spec = CAR_SPECS[type];
  const g = new THREE.Group();
  const L = spec.length;
  const W = spec.width;
  const paint = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.3,
    metalness: 0.6,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });

  // body
  const body = new THREE.Mesh(extrudeProfile(spec.body, L, W, 0.07), paint);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // cabin glass
  const cabinW = W * 0.9;
  const cabin = new THREE.Mesh(extrudeProfile(spec.cabin, L, cabinW, 0.03), glassMat);
  cabin.castShadow = true;
  g.add(cabin);

  // roof slab (body coloured) on the flat top of cabin
  const roofTop = spec.cabin[1][1];
  const roofX1 = spec.cabin[1][0] * L;
  const roofX2 = spec.cabin[2][0] * L;
  const roofLen = roofX2 - roofX1;
  const roofCenter = -(roofX1 + roofX2) / 2;
  box(cabinW * 0.98, 0.06, roofLen + 0.1, paint, 0, roofTop + 0.02, roofCenter, g);

  // pillars
  const beltY = spec.cabin[0][1];
  const pillar = (xn: number, xnTop: number, side: number) => {
    const bz = -xn * L;
    const tz = -xnTop * L;
    const len = Math.hypot(tz - bz, roofTop - beltY);
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, len, 0.1), darkMat);
    p.position.set(side * (cabinW / 2 - 0.02), (roofTop + beltY) / 2, (bz + tz) / 2);
    p.rotation.x = Math.atan2(tz - bz, roofTop - beltY);
    g.add(p);
  };
  for (const side of [-1, 1]) {
    pillar(spec.cabin[0][0], spec.cabin[1][0], side);
    pillar(spec.cabin[3][0], spec.cabin[2][0], side);
    // B-pillar
    const bx = (spec.cabin[1][0] + spec.cabin[2][0]) / 2;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, roofTop - beltY, 0.08), darkMat);
    p.position.set(side * (cabinW / 2 - 0.02), (roofTop + beltY) / 2, -bx * L);
    g.add(p);
  }

  // wheels
  const frontPivots: THREE.Group[] = [];
  const wheels: THREE.Mesh[] = [];
  const r = spec.wheelRadius;
  const wheelW = detailed ? 0.26 : 0.24;
  for (const [xn, isFront] of [
    [spec.frontAxle, true],
    [spec.rearAxle, false],
  ] as [number, boolean][]) {
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * (W / 2 - wheelW / 2 + 0.01), r, -xn * L);
      const wheel = makeWheel(r, wheelW, detailed);
      pivot.add(wheel);
      g.add(pivot);
      wheels.push(wheel);
      if (isFront) frontPivots.push(pivot);
    }
  }

  // bumpers, skirts, grille
  const frontZ = -L / 2;
  const rearZ = L / 2;
  const bumperY = spec.body[0][1] + 0.09;
  box(W * 0.98, 0.18, 0.3, darkMat, 0, bumperY, frontZ - 0.04, g);
  box(W * 0.98, 0.18, 0.3, darkMat, 0, bumperY, rearZ + 0.04, g);
  box(W * 0.9, 0.06, L * 0.55, darkMat, 0, spec.body[0][1] + 0.02, 0, g); // under-tray
  for (const side of [-1, 1]) box(0.06, 0.1, L * 0.5, darkMat, side * (W / 2 - 0.02), spec.body[0][1] + 0.1, 0, g);
  // grille
  const frontTopY = spec.body[spec.body.length - 2][1];
  const grilleY = (frontTopY + bumperY + 0.09) / 2;
  box(W * 0.4, (frontTopY - bumperY) * 0.4, 0.06, darkMat, 0, grilleY, frontZ - 0.1, g);
  box(W * 0.42, 0.03, 0.08, chromeMat, 0, grilleY, frontZ - 0.11, g);

  // headlights & taillights
  const headMats: THREE.MeshStandardMaterial[] = [];
  const brakeMats: THREE.MeshStandardMaterial[] = [];
  const headlights: THREE.SpotLight[] = [];
  const headY = frontTopY - 0.04;
  for (const side of [-1, 1]) {
    const hm = new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff2c0, emissiveIntensity: 0.2, roughness: 0.2 });
    headMats.push(hm);
    box(0.4, 0.13, 0.08, hm, side * (W / 2 - 0.3), headY, frontZ - 0.11, g);
    const tm = new THREE.MeshStandardMaterial({ color: 0x8a0a0a, emissive: 0xff1010, emissiveIntensity: 0.3, roughness: 0.3 });
    brakeMats.push(tm);
    const rearTopY = spec.body[2][1];
    box(0.5, 0.15, 0.08, tm, side * (W / 2 - 0.35), rearTopY - 0.12, rearZ + 0.11, g);
    // mirrors
    const mirror = box(0.22, 0.1, 0.14, paint, side * (W / 2 + 0.1), beltY + 0.12, -spec.cabin[3][0] * L + 0.1, g);
    box(0.04, 0.08, 0.08, darkMat, side * -0.11, 0, 0, mirror);
    // door handles
    box(0.02, 0.04, 0.16, chromeMat, side * (W / 2 + 0.01), beltY - 0.1, -spec.cabin[2][0] * L + 0.2, g);
    // exhaust
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.25, 8), chromeMat);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(side * (W / 2 - 0.3), spec.body[0][1] + 0.03, rearZ + 0.15);
    g.add(ex);
    if (detailed) {
      const spot = new THREE.SpotLight(0xfff4d6, 0, 70, 0.55, 0.5, 1.2);
      spot.position.set(side * (W / 2 - 0.3), headY, frontZ - 0.15);
      spot.target.position.set(side * 0.5, -1.5, frontZ - 25);
      g.add(spot);
      g.add(spot.target);
      headlights.push(spot);
    }
  }
  // license plates
  box(0.5, 0.14, 0.02, plateMat, 0, bumperY + 0.2, rearZ + 0.2, g);
  box(0.5, 0.14, 0.02, plateMat, 0, bumperY + 0.2, frontZ - 0.2, g);

  // type-specific extras
  if (spec.spoiler) {
    const sy = spec.body[2][1] + 0.3;
    box(W * 0.8, 0.05, 0.3, paint, 0, sy, rearZ - 0.4, g);
    box(0.06, 0.3, 0.2, darkMat, W * 0.32, sy - 0.15, rearZ - 0.4, g);
    box(0.06, 0.3, 0.2, darkMat, -W * 0.32, sy - 0.15, rearZ - 0.4, g);
  }
  if (spec.bed) {
    const bedZ0 = -spec.cabin[0][0] * L + 0.2;
    const bedLen = rearZ - bedZ0 - 0.25;
    box(W * 0.84, 0.05, bedLen, darkMat, 0, spec.body[1][1] - 0.45, bedZ0 + bedLen / 2, g);
    // bed interior walls (cut look)
    box(W * 0.84, 0.5, 0.05, darkMat, 0, spec.body[1][1] - 0.25, bedZ0, g);
  }
  if (spec.roofRack) {
    for (const side of [-1, 1]) box(0.06, 0.06, roofLen * 0.9, darkMat, side * cabinW * 0.35, roofTop + 0.12, roofCenter, g);
    for (let i = 0; i < 3; i++) box(cabinW * 0.72, 0.04, 0.04, darkMat, 0, roofTop + 0.14, roofCenter - roofLen * 0.35 + i * roofLen * 0.35, g);
  }
  let lightbar: CarModel['lightbar'];
  if (spec.lightbar) {
    const red = new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x2060ff, emissive: 0x0040ff, emissiveIntensity: 1 });
    box(cabinW * 0.9, 0.12, 0.3, darkMat, 0, roofTop + 0.1, roofCenter, g);
    box(cabinW * 0.42, 0.14, 0.26, red, -cabinW * 0.22, roofTop + 0.12, roofCenter, g);
    box(cabinW * 0.42, 0.14, 0.26, blue, cabinW * 0.22, roofTop + 0.12, roofCenter, g);
    // black doors livery
    const doors = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4, metalness: 0.5 });
    for (const side of [-1, 1]) box(0.02, 0.45, L * 0.3, doors, side * (W / 2 + 0.005), beltY - 0.3, 0.1, g);
    lightbar = { red, blue };
  }
  if (spec.taxi) {
    const signMat = new THREE.MeshStandardMaterial({ color: 0xffd23a, emissive: 0xffc81a, emissiveIntensity: 0.6, roughness: 0.4 });
    box(0.9, 0.22, 0.34, signMat, 0, roofTop + 0.16, roofCenter, g);
    box(0.95, 0.03, 0.38, darkMat, 0, roofTop + 0.05, roofCenter, g);
    // checker stripe along the doors
    const stripe = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) box(0.02, 0.12, 0.3, stripe, side * (W / 2 + 0.005), beltY - 0.2 + (i % 2) * 0.12, -1.6 + i * 0.6, g);
  }
  // antenna
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.5, 4), darkMat);
  ant.position.set(-W / 2 + 0.2, roofTop + 0.2, roofCenter + roofLen / 2);
  g.add(ant);

  return { group: g, spec, frontPivots, wheels, brakeMats, headMats, headlights, lightbar };
}


// ---------------------------------------------------------------------------
// Helicopter (1.5.1)
// ---------------------------------------------------------------------------
export interface HeliModel {
  group: THREE.Group;
  rotor: THREE.Object3D;
  tailRotor: THREE.Object3D;
}

export function buildHelicopter(color = 0x1f2937): HeliModel {
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.5, clearcoat: 0.8 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 });
  const m = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  // cabin: rounded box + glass nose
  const cabin = m(new THREE.BoxGeometry(2.2, 1.8, 3.6), paint, 0, 1.6, 0);
  cabin.geometry.translate(0, 0, 0);
  const nose = m(new THREE.SphereGeometry(1.1, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), glassMat, 0, 1.6, -1.8);
  nose.rotation.x = -Math.PI / 2;
  nose.scale.set(1, 1.3, 0.8);
  m(new THREE.BoxGeometry(2.0, 0.9, 1.6), glassMat, 0, 2.05, -1.2); // windshield band
  m(new THREE.BoxGeometry(0.1, 0.9, 1.0), darkMat, 1.11, 1.9, 0.6); // doors
  m(new THREE.BoxGeometry(0.1, 0.9, 1.0), darkMat, -1.11, 1.9, 0.6);
  // tail boom
  const boom = m(new THREE.CylinderGeometry(0.22, 0.42, 5.2, 10), paint, 0, 1.9, 4.2);
  boom.rotation.x = Math.PI / 2;
  m(new THREE.BoxGeometry(0.12, 1.4, 0.8), accent, 0, 2.7, 6.6); // vertical fin
  m(new THREE.BoxGeometry(1.6, 0.08, 0.5), paint, 0, 2.2, 6.2); // horizontal stabiliser
  // skids
  for (const s of [-1, 1]) {
    const skid = m(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 8), chromeMat, s * 0.9, 0.12, 0);
    skid.rotation.x = Math.PI / 2;
    for (const z of [-1, 1]) m(new THREE.BoxGeometry(0.06, 0.7, 0.06), chromeMat, s * 0.9, 0.5, z * 1.0);
  }
  // engine housing + mast
  m(new THREE.BoxGeometry(1.2, 0.5, 1.8), darkMat, 0, 2.75, 0.4);
  m(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 8), chromeMat, 0, 3.2, 0.2);
  // main rotor
  const rotor = new THREE.Group();
  rotor.position.set(0, 3.45, 0.2);
  for (let i = 0; i < 2; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 10), darkMat);
    blade.rotation.y = i * Math.PI;
    blade.position.set(0, 0, 0);
    rotor.add(blade);
  }
  rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.2, 10), chromeMat));
  g.add(rotor);
  // tail rotor
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.2, 2.6, 6.7);
  for (let i = 0; i < 2; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.5, 0.15), darkMat);
    blade.rotation.x = i * Math.PI;
    tailRotor.add(blade);
  }
  g.add(tailRotor);
  // beacon
  m(new THREE.SphereGeometry(0.1, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff2020, emissiveIntensity: 2 }), 0, 2.55, 6.9);
  return { group: g, rotor, tailRotor };
}
