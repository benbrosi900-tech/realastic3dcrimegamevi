import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD_W, WORLD_H, WATER_LEVEL, terrainHeight, slopeAt, terrainColor, HIGHWAYS, HIGHWAY_WIDTH } from './terrain';
import { roadTexture } from './textures';

export function buildTerrain(): THREE.Mesh {
  const segX = 450;
  const segZ = 475;
  const geo = new THREE.PlaneGeometry(WORLD_W, WORLD_H, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const tmp = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    const s = slopeAt(x, z);
    terrainColor(x, z, h, s, tmp);
    // authored as sRGB -> convert to linear for vertex colours
    colors[i * 3] = Math.pow(tmp[0], 2.2);
    colors[i * 3 + 1] = Math.pow(tmp[1], 2.2);
    colors[i * 3 + 2] = Math.pow(tmp[2], 2.2);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

export function buildWater(): THREE.Mesh {
  const seg = 160;
  const geo = new THREE.PlaneGeometry(WORLD_W * 2.5, WORLD_H * 2.5, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const deep = new THREE.Color(0x0b4f8a);
  const shallow = new THREE.Color(0x4fc3e8);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let depth = 40;
    if (Math.abs(x) < WORLD_W / 2 && Math.abs(z) < WORLD_H / 2) depth = WATER_LEVEL - terrainHeight(x, z);
    const t = THREE.MathUtils.clamp(depth / 22, 0, 1);
    c.copy(shallow).lerp(deep, Math.pow(t, 0.7));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.15,
    metalness: 0.1,
    transparent: true,
    opacity: 0.88,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_LEVEL;
  mesh.name = 'water';
  return mesh;
}

/** Highway ribbons following the terrain with bridges over water */
export function buildHighways(): THREE.Group {
  const group = new THREE.Group();
  const deckGeos: THREE.BufferGeometry[] = [];
  const pierGeos: THREE.BufferGeometry[] = [];
  const railGeos: THREE.BufferGeometry[] = [];
  const hw = HIGHWAY_WIDTH / 2;

  for (const pl of HIGHWAYS) {
    // sample along polyline (smoothed with catmull-rom)
    const pts = pl.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3);
    const len = curve.getLength();
    const n = Math.ceil(len / 6);
    const positions: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    let vAcc = 0;
    let prev: THREE.Vector3 | null = null;
    let railPrev: { l: THREE.Vector3; r: THREE.Vector3 } | null = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const nx = -tan.z;
      const nz = tan.x;
      const th = terrainHeight(p.x, p.z);
      const bridge = th < WATER_LEVEL + 1.5;
      const y = bridge ? WATER_LEVEL + 4 : th + 0.25;
      // slightly smooth deck by averaging edge heights
      const hl = bridge ? y : terrainHeight(p.x + nx * hw, p.z + nz * hw) + 0.25;
      const hr = bridge ? y : terrainHeight(p.x - nx * hw, p.z - nz * hw) + 0.25;
      const yl = Math.max(hl, y - 1.5);
      const yr = Math.max(hr, y - 1.5);
      positions.push(p.x + nx * hw, Math.max(yl, y), p.z + nz * hw, p.x - nx * hw, Math.max(yr, y), p.z - nz * hw);
      if (prev) vAcc += p.distanceTo(prev);
      prev = p;
      uvs.push(0, vAcc / 24, 1, vAcc / 24);
      if (i > 0) {
        const b = (i - 1) * 2;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
      if (bridge) {
        if (i % 4 === 0) {
          const pier = new THREE.CylinderGeometry(1.4, 1.8, y + 30, 8);
          pier.translate(p.x, y - 15 - 0.5, p.z);
          pierGeos.push(pier);
          const cap = new THREE.BoxGeometry(HIGHWAY_WIDTH + 1, 1, 2.5);
          cap.rotateY(Math.atan2(tan.x, tan.z));
          cap.translate(p.x, y - 0.8, p.z);
          pierGeos.push(cap);
        }
        const l = new THREE.Vector3(p.x + nx * (hw - 0.3), y + 0.6, p.z + nz * (hw - 0.3));
        const r = new THREE.Vector3(p.x - nx * (hw - 0.3), y + 0.6, p.z - nz * (hw - 0.3));
        if (railPrev) {
          for (const [a, b] of [
            [railPrev.l, l],
            [railPrev.r, r],
          ]) {
            const d = a.distanceTo(b);
            const rail = new THREE.BoxGeometry(0.3, 1, d + 0.1);
            rail.lookAt(new THREE.Vector3().subVectors(b, a));
            rail.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
            railGeos.push(rail);
          }
        }
        railPrev = { l, r };
      } else railPrev = null;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    deckGeos.push(g);
  }
  const deck = new THREE.Mesh(mergeGeometries(deckGeos, false)!, new THREE.MeshStandardMaterial({ map: roadTexture(false), roughness: 0.95, side: THREE.DoubleSide }));
  deck.receiveShadow = true;
  group.add(deck);
  if (pierGeos.length) {
    const piers = new THREE.Mesh(mergeGeometries(pierGeos, false)!, new THREE.MeshStandardMaterial({ color: 0x8e8e88, roughness: 0.9 }));
    piers.castShadow = true;
    group.add(piers);
  }
  if (railGeos.length) {
    const rails = new THREE.Mesh(mergeGeometries(railGeos, false)!, new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.5, metalness: 0.5 }));
    group.add(rails);
  }
  return group;
}

export function buildSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(4000, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x3d7fc4) },
      horizon: { value: new THREE.Color(0xbfe0f5) },
      bottom: { value: new THREE.Color(0x6a8fb0) },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color(0xfff2d0) },
      night: { value: 0 },
    },
    vertexShader: `varying vec3 vPos; void main(){ vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);}`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor; uniform float night;
      varying vec3 vPos;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      void main(){
        float h = vPos.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, pow(-h, 0.5));
        float s = max(dot(vPos, sunDir), 0.0);
        col += sunColor * (pow(s, 256.0) * 1.5 + pow(s, 8.0) * 0.25);
        // stars at night
        vec3 sp = floor(vPos * 180.0);
        float st = step(0.998, hash(sp)) * night * smoothstep(0.0, 0.2, h);
        col += vec3(st);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'sky';
  return m;
}

export function buildLamps(points: THREE.Vector3[]): { group: THREE.Group; headMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.14, 7, 6);
  poleGeo.translate(0, 3.5, 0);
  const armGeo = new THREE.BoxGeometry(0.1, 0.1, 2.2);
  armGeo.translate(0, 7, 1.1);
  const pole = mergeGeometries([poleGeo, armGeo], false)!;
  const headGeo = new THREE.BoxGeometry(0.3, 0.14, 0.8);
  headGeo.translate(0, 6.95, 2);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a4e52, roughness: 0.6, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1c0, emissiveIntensity: 0 });
  const poles = new THREE.InstancedMesh(pole, poleMat, points.length);
  const heads = new THREE.InstancedMesh(headGeo, headMat, points.length);
  const d = new THREE.Object3D();
  points.forEach((p, i) => {
    d.position.copy(p);
    d.rotation.set(0, Math.PI / 4, 0);
    d.updateMatrix();
    poles.setMatrixAt(i, d.matrix);
    heads.setMatrixAt(i, d.matrix);
  });
  poles.castShadow = true;
  group.add(poles, heads);
  return { group, headMat };
}
