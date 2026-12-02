import { fbm, clamp, lerp, smoothstep } from './noise';

// World extents (meters). x = east, z = south (top of map is -z).
// Original island extents (all original content is defined relative to these, so it never moves)
export const BASE_W = 2400;
export const BASE_H = 2900;
// 1.5.1: the world grew — new islands to the east (Vice Shores) and north (North Point)
export const WORLD_W = 3600;
export const WORLD_H = 3800;
export const WATER_LEVEL = 0;

export type Region = 'north' | 'east' | 'south' | 'vice';

export type DistrictKind =
  | 'downtown'
  | 'midtown'
  | 'suburb'
  | 'industrial'
  | 'dense'
  | 'brownstone'
  | 'western'
  | 'adobe'
  | 'trailer';

export interface City {
  id: string;
  name: string;
  x: number;
  z: number;
  w: number; // extent along x
  d: number; // extent along z
  block: number; // block size
  road: number; // road width
  height: number; // ground height of the flat city plateau
  kind: DistrictKind; // outer district kind
  core?: DistrictKind; // inner district kind
  coreRadius?: number;
  dirt?: boolean;
}

// normalized -> world
export const nx = (u: number) => (u - 0.5) * BASE_W;
export const nz = (v: number) => (v - 0.5) * BASE_H;

export const CITIES: City[] = [
  {
    id: 'ls',
    name: 'Los Santos',
    x: nx(0.34),
    z: nz(0.42),
    w: 780,
    d: 540,
    block: 48,
    road: 14,
    height: 4,
    kind: 'suburb',
    core: 'downtown',
    coreRadius: 190,
  },
  {
    id: 'lc',
    name: 'Liberty City',
    x: nx(0.79),
    z: nz(0.41),
    w: 400,
    d: 660,
    block: 50,
    road: 12,
    height: 3,
    kind: 'brownstone',
    core: 'dense',
    coreRadius: 170,
  },
  {
    id: 'ss',
    name: 'Sandy Shores',
    x: nx(0.56),
    z: nz(0.27),
    w: 200,
    d: 140,
    block: 52,
    road: 12,
    height: 6,
    kind: 'trailer',
    dirt: true,
  },
  {
    id: 'sd',
    name: 'Saint Denis',
    x: nx(0.47),
    z: nz(0.73),
    w: 260,
    d: 200,
    block: 56,
    road: 12,
    height: 3,
    kind: 'western',
    dirt: true,
  },
  {
    id: 'va',
    name: 'Valentine',
    x: nx(0.62),
    z: nz(0.6),
    w: 150,
    d: 110,
    block: 50,
    road: 10,
    height: 5,
    kind: 'western',
    dirt: true,
  },
  {
    id: 'vc',
    name: 'Vice Shores',
    x: nx(1.24),
    z: nz(0.6),
    w: 560,
    d: 460,
    block: 50,
    road: 14,
    height: 3,
    kind: 'suburb',
    core: 'midtown',
    coreRadius: 150,
  },
  {
    id: 'np',
    name: 'North Point',
    x: nx(0.52),
    z: nz(-0.1),
    w: 340,
    d: 260,
    block: 48,
    road: 12,
    height: 5,
    kind: 'brownstone',
    core: 'midtown',
    coreRadius: 90,
  },
  {
    id: 'ar',
    name: 'Armadillo',
    x: nx(0.3),
    z: nz(0.84),
    w: 140,
    d: 110,
    block: 48,
    road: 10,
    height: 5,
    kind: 'adobe',
    dirt: true,
  },
];

// Highway polylines in normalized coordinates
const HWY_N: [number, number][][] = [
  // LS -> Sandy Shores -> LC (northern loop)
  [
    [0.34, 0.42],
    [0.42, 0.36],
    [0.5, 0.3],
    [0.56, 0.27],
    [0.64, 0.3],
    [0.72, 0.36],
    [0.79, 0.41],
  ],
  // LS -> south -> Saint Denis
  [
    [0.34, 0.42],
    [0.36, 0.52],
    [0.4, 0.62],
    [0.47, 0.73],
  ],
  // LC -> Valentine -> Saint Denis
  [
    [0.79, 0.41],
    [0.74, 0.5],
    [0.62, 0.6],
    [0.55, 0.68],
    [0.47, 0.73],
  ],
  // Saint Denis -> Armadillo
  [
    [0.47, 0.73],
    [0.4, 0.79],
    [0.3, 0.84],
  ],
  // LS -> LC direct (central)
  [
    [0.34, 0.42],
    [0.5, 0.45],
    [0.66, 0.44],
    [0.79, 0.41],
  ],
  // LC -> Vice Shores (long bridge east)
  [
    [0.79, 0.41],
    [0.9, 0.48],
    [1.05, 0.56],
    [1.24, 0.6],
  ],
  // Sandy Shores -> North Point (bridge north)
  [
    [0.56, 0.27],
    [0.54, 0.12],
    [0.52, -0.1],
  ],
];

export interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export const HIGHWAYS: [number, number][][] = HWY_N.map((pl) => pl.map(([u, v]) => [nx(u), nz(v)] as [number, number]));

export const HIGHWAY_WIDTH = 18;

export const HIGHWAY_SEGMENTS: Segment[] = [];
for (const pl of HIGHWAYS) {
  for (let i = 0; i < pl.length - 1; i++) {
    HIGHWAY_SEGMENTS.push({ ax: pl[i][0], az: pl[i][1], bx: pl[i + 1][0], bz: pl[i + 1][1] });
  }
}

function distToSegment(px: number, pz: number, s: Segment) {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const l2 = dx * dx + dz * dz;
  let t = ((px - s.ax) * dx + (pz - s.az) * dz) / l2;
  t = clamp(t, 0, 1);
  const cx = s.ax + dx * t;
  const cz = s.az + dz * t;
  return Math.hypot(px - cx, pz - cz);
}

export function distToHighway(x: number, z: number): number {
  let m = Infinity;
  for (const s of HIGHWAY_SEGMENTS) {
    // quick reject
    const minx = Math.min(s.ax, s.bx) - 40;
    const maxx = Math.max(s.ax, s.bx) + 40;
    const minz = Math.min(s.az, s.bz) - 40;
    const maxz = Math.max(s.az, s.bz) + 40;
    if (x < minx || x > maxx || z < minz || z > maxz) continue;
    const d = distToSegment(x, z, s);
    if (d < m) m = d;
  }
  return m;
}

// ---- Island shape ---------------------------------------------------------
interface Blob {
  u: number;
  v: number;
  ru: number;
  rv: number;
  region: Region;
  w?: number;
}

const BLOBS: Blob[] = [
  // North (GTA V) landmass
  { u: 0.45, v: 0.3, ru: 0.33, rv: 0.2, region: 'north' },
  { u: 0.3, v: 0.4, ru: 0.2, rv: 0.16, region: 'north' },
  { u: 0.55, v: 0.18, ru: 0.22, rv: 0.1, region: 'north' },
  // East (GTA IV) landmass
  { u: 0.8, v: 0.42, ru: 0.13, rv: 0.2, region: 'east' },
  { u: 0.76, v: 0.3, ru: 0.1, rv: 0.1, region: 'east' },
  // South (RDR2) landmass
  { u: 0.5, v: 0.63, ru: 0.33, rv: 0.2, region: 'south' },
  { u: 0.48, v: 0.78, ru: 0.26, rv: 0.14, region: 'south' },
  { u: 0.42, v: 0.9, ru: 0.12, rv: 0.07, region: 'south' },
  { u: 0.68, v: 0.56, ru: 0.14, rv: 0.1, region: 'south' },
  // 1.5.1 expansion: Vice Shores (east) and North Point (north)
  { u: 1.24, v: 0.6, ru: 0.2, rv: 0.18, region: 'vice' },
  { u: 1.1, v: 0.68, ru: 0.1, rv: 0.08, region: 'vice' },
  { u: 1.32, v: 0.42, ru: 0.08, rv: 0.08, region: 'vice' },
  { u: 0.52, v: -0.1, ru: 0.2, rv: 0.11, region: 'north' },
  { u: 0.36, v: -0.16, ru: 0.08, rv: 0.06, region: 'north' },
  // Small islands
  { u: 0.12, v: 0.93, ru: 0.07, rv: 0.04, region: 'south' },
  { u: 0.1, v: 0.55, ru: 0.045, rv: 0.05, region: 'north' },
  { u: 0.9, v: 0.12, ru: 0.05, rv: 0.04, region: 'east' },
];

export function islandField(x: number, z: number): { f: number; region: Region } {
  const u = x / BASE_W + 0.5;
  const v = z / BASE_H + 0.5;
  let best = -Infinity;
  let region: Region = 'north';
  let acc = 0;
  for (const b of BLOBS) {
    const du = (u - b.u) / b.ru;
    const dv = (v - b.v) / b.rv;
    const d2 = du * du + dv * dv;
    const val = 1 - d2;
    // soft union
    acc += Math.exp(-d2 * 1.6);
    if (val > best) {
      best = val;
      region = b.region;
    }
  }
  const n = fbm(u * 9 + 3.7, v * 9 + 1.2, 4) - 0.5;
  const f = acc - 0.62 + n * 0.5;
  return { f, region };
}

export function regionAt(x: number, z: number): Region {
  return islandField(x, z).region;
}

// ---- City flattening -----------------------------------------------------
export function cityInfluence(x: number, z: number): { city: City | null; t: number } {
  let bestT = 0;
  let best: City | null = null;
  for (const c of CITIES) {
    const dx = Math.abs(x - c.x) - c.w / 2;
    const dz = Math.abs(z - c.z) - c.d / 2;
    const d = Math.max(dx, dz); // signed box distance
    const t = 1 - smoothstep(-10, 90, d);
    if (t > bestT) {
      bestT = t;
      best = c;
    }
  }
  return { city: best, t: bestT };
}

export function insideCity(x: number, z: number): City | null {
  for (const c of CITIES) {
    if (Math.abs(x - c.x) <= c.w / 2 + 8 && Math.abs(z - c.z) <= c.d / 2 + 8) return c;
  }
  return null;
}

// ---- Height ---------------------------------------------------------------
export function rawTerrainHeight(x: number, z: number): number {
  const { f, region } = islandField(x, z);
  const u = x / BASE_W + 0.5;
  const v = z / BASE_H + 0.5;
  if (f < -0.5) return -40 + f * 10;
  // coast shaping
  const coast = clamp(f, -0.5, 1);
  let h = coast < 0 ? coast * 30 : smoothstep(0, 0.15, coast) * 6 + coast * 10;

  const detail = fbm(u * 24, v * 24, 5);
  const broad = fbm(u * 6 + 11, v * 6 + 5, 3);

  if (region === 'north') {
    // mountains & hills
    const mtn = Math.exp(-(((u - 0.46) / 0.1) ** 2 + ((v - 0.19) / 0.07) ** 2));
    const mtn2 = Math.exp(-(((u - 0.62) / 0.08) ** 2 + ((v - 0.3) / 0.05) ** 2));
    const mtn3 = Math.exp(-(((u - 0.24) / 0.06) ** 2 + ((v - 0.27) / 0.06) ** 2));
    h += mtn * 210 + mtn2 * 90 + mtn3 * 120;
    h += (broad - 0.4) * 60 + (detail - 0.5) * 28;
  } else if (region === 'east') {
    h += (broad - 0.5) * 16 + (detail - 0.5) * 6;
  } else if (region === 'vice') {
    // flat tropical island with a low central ridge
    const ridge = Math.exp(-(((u - 1.24) / 0.1) ** 2 + ((v - 0.52) / 0.05) ** 2)) * 40;
    h += (broad - 0.5) * 12 + (detail - 0.5) * 5 + ridge;
  } else {
    // south: plains, mesas, a plateau
    const mesa = smoothstep(0.55, 0.7, fbm(u * 14 + 40, v * 14 + 2, 3)) * 45;
    const plateau = Math.exp(-(((u - 0.3) / 0.12) ** 2 + ((v - 0.7) / 0.09) ** 2)) * 50;
    h += (broad - 0.5) * 30 + (detail - 0.5) * 12 + mesa + plateau;
    // greener bayou east-south lower
    const bayou = Math.exp(-(((u - 0.6) / 0.14) ** 2 + ((v - 0.72) / 0.1) ** 2));
    h -= bayou * 6;
  }
  // keep land above water inside the island
  if (coast > 0.05) h = Math.max(h, 2 + coast * 4);
  return h;
}

export function terrainHeight(x: number, z: number): number {
  const h = rawTerrainHeight(x, z);
  const { city, t } = cityInfluence(x, z);
  if (city && t > 0) {
    return lerp(h, Math.max(city.height, 1.5), t);
  }
  return h;
}

export function slopeAt(x: number, z: number): number {
  const e = 4;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return Math.hypot(hx, hz) / (2 * e);
}

/** Height the car drives on (handles bridges on highways over water) */
export function groundHeight(x: number, z: number): { h: number; onBridge: boolean } {
  const h = terrainHeight(x, z);
  if (h < WATER_LEVEL + 1.5) {
    const d = distToHighway(x, z);
    if (d < HIGHWAY_WIDTH / 2 + 1) return { h: Math.max(h, WATER_LEVEL + 4), onBridge: true };
  }
  return { h, onBridge: false };
}

// ---- Terrain colouring -----------------------------------------------------
export function terrainColor(x: number, z: number, h: number, slope: number, out: number[]) {
  const { region } = islandField(x, z);
  const u = x / BASE_W + 0.5;
  const v = z / BASE_H + 0.5;
  const n = fbm(u * 40, v * 40, 3);
  let r: number, g: number, b: number;
  if (h < WATER_LEVEL + 1.2) {
    // sand beach
    r = 0.86;
    g = 0.8;
    b = 0.58;
  } else if (region === 'north') {
    // greens
    const dark = smoothstep(10, 120, h);
    r = lerp(0.3, 0.14, dark) + n * 0.06;
    g = lerp(0.5, 0.3, dark) + n * 0.06;
    b = lerp(0.22, 0.12, dark);
    if (h < 5) {
      r = 0.72;
      g = 0.68;
      b = 0.46;
    }
  } else if (region === 'east') {
    r = 0.33 + n * 0.06;
    g = 0.42 + n * 0.06;
    b = 0.3;
  } else if (region === 'vice') {
    // lush tropical green, pale sand near the water
    const beach = smoothstep(6, 2, h);
    r = lerp(0.3, 0.9, beach) + n * 0.05;
    g = lerp(0.62, 0.86, beach) + n * 0.05;
    b = lerp(0.3, 0.66, beach);
  } else {
    // south: tan desert grading to green near north edge/bayou
    const bayou = Math.exp(-(((u - 0.6) / 0.14) ** 2 + ((v - 0.72) / 0.1) ** 2));
    const grass = clamp(smoothstep(0.66, 0.54, v) + bayou, 0, 1);
    r = lerp(0.76, 0.42, grass) + n * 0.06;
    g = lerp(0.66, 0.52, grass) + n * 0.05;
    b = lerp(0.42, 0.28, grass);
  }
  // rock on slopes & altitude
  const rock = smoothstep(0.55, 1.1, slope);
  r = lerp(r, 0.45 + n * 0.08, rock);
  g = lerp(g, 0.42 + n * 0.08, rock);
  b = lerp(b, 0.4 + n * 0.06, rock);
  // snow
  const snow = smoothstep(150, 185, h);
  r = lerp(r, 0.95, snow);
  g = lerp(g, 0.96, snow);
  b = lerp(b, 0.98, snow);
  // city plateau: asphalt-grey concrete tone
  const { city, t } = cityInfluence(x, z);
  if (city && t > 0.5) {
    const k = (t - 0.5) * 2;
    if (city.dirt) {
      r = lerp(r, 0.6, k * 0.8);
      g = lerp(g, 0.5, k * 0.8);
      b = lerp(b, 0.36, k * 0.8);
    } else {
      r = lerp(r, 0.42, k * 0.9);
      g = lerp(g, 0.42, k * 0.9);
      b = lerp(b, 0.4, k * 0.9);
    }
  }
  out[0] = r;
  out[1] = g;
  out[2] = b;
}
