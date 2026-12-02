import * as THREE from 'three';
import { RNG } from './noise';

export const TILE_W = 12; // meters covered by one facade texture repeat horizontally (4 windows)
export const TILE_H = 14; // meters covered vertically (4 floors)

export interface FacadeStyle {
  wall: string;
  wall2?: string;
  frame: string;
  glass: string;
  glassLit: string;
  cols: number;
  rows: number;
  winW: number; // fraction of cell
  winH: number;
  litChance: number;
  mortar?: boolean; // brick pattern
  planks?: boolean; // wood pattern
  panel?: boolean; // glass curtain wall full panels
  sill?: boolean;
  roughness: number;
  metalness: number;
}

export const FACADES: Record<string, FacadeStyle> = {
  glass: {
    wall: '#2d3a4a',
    frame: '#1b222b',
    glass: '#7fa6c8',
    glassLit: '#ffe6a8',
    cols: 6,
    rows: 4,
    winW: 0.92,
    winH: 0.88,
    litChance: 0.55,
    panel: true,
    roughness: 0.15,
    metalness: 0.7,
  },
  glassDark: {
    wall: '#141a22',
    frame: '#0d1116',
    glass: '#3c5a73',
    glassLit: '#ffd98a',
    cols: 5,
    rows: 4,
    winW: 0.94,
    winH: 0.9,
    litChance: 0.5,
    panel: true,
    roughness: 0.1,
    metalness: 0.8,
  },
  office: {
    wall: '#b9b5ad',
    wall2: '#a8a49c',
    frame: '#4a4a4a',
    glass: '#5b7389',
    glassLit: '#ffe9b0',
    cols: 4,
    rows: 4,
    winW: 0.7,
    winH: 0.6,
    litChance: 0.4,
    sill: true,
    roughness: 0.85,
    metalness: 0.0,
  },
  concrete: {
    wall: '#8f8d88',
    wall2: '#7f7d78',
    frame: '#3a3a3a',
    glass: '#4b5e70',
    glassLit: '#ffe0a0',
    cols: 4,
    rows: 4,
    winW: 0.6,
    winH: 0.55,
    litChance: 0.35,
    roughness: 0.95,
    metalness: 0,
  },
  brick: {
    wall: '#8a4b3a',
    wall2: '#73402f',
    frame: '#2a211c',
    glass: '#6c7f8e',
    glassLit: '#ffdfa0',
    cols: 4,
    rows: 4,
    winW: 0.5,
    winH: 0.62,
    litChance: 0.45,
    mortar: true,
    sill: true,
    roughness: 0.95,
    metalness: 0,
  },
  brownstone: {
    wall: '#6b4a3a',
    wall2: '#5b3d2f',
    frame: '#2b2420',
    glass: '#55697a',
    glassLit: '#ffe3a8',
    cols: 3,
    rows: 4,
    winW: 0.45,
    winH: 0.66,
    litChance: 0.5,
    mortar: true,
    sill: true,
    roughness: 0.95,
    metalness: 0,
  },
  stucco: {
    wall: '#e3d3b4',
    wall2: '#d6c4a3',
    frame: '#5c4a3a',
    glass: '#6b8294',
    glassLit: '#ffe6b0',
    cols: 4,
    rows: 4,
    winW: 0.5,
    winH: 0.6,
    litChance: 0.4,
    sill: true,
    roughness: 0.9,
    metalness: 0,
  },
  wood: {
    wall: '#8c6a46',
    wall2: '#755636',
    frame: '#3d2a1a',
    glass: '#8a8f80',
    glassLit: '#ffcf7a',
    cols: 3,
    rows: 4,
    winW: 0.42,
    winH: 0.6,
    litChance: 0.5,
    planks: true,
    roughness: 1,
    metalness: 0,
  },
  adobe: {
    wall: '#c9a67a',
    wall2: '#b8956a',
    frame: '#5a3e28',
    glass: '#3c3c38',
    glassLit: '#ffc878',
    cols: 3,
    rows: 4,
    winW: 0.34,
    winH: 0.45,
    litChance: 0.45,
    roughness: 1,
    metalness: 0,
  },
  metal: {
    wall: '#8b949a',
    wall2: '#7a838a',
    frame: '#2e3338',
    glass: '#3f4b55',
    glassLit: '#dfe9ff',
    cols: 2,
    rows: 4,
    winW: 0.8,
    winH: 0.3,
    litChance: 0.3,
    planks: true,
    roughness: 0.6,
    metalness: 0.6,
  },
};

const texCache = new Map<string, { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture }>();

export function facadeTextures(key: string) {
  if (texCache.has(key)) return texCache.get(key)!;
  const s = FACADES[key];
  const size = 512;
  const rng = new RNG(key.length * 7919 + key.charCodeAt(0) * 31);

  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  };
  const c = makeCanvas();
  const e = makeCanvas();
  const ctx = c.getContext('2d')!;
  const ectx = e.getContext('2d')!;

  // base wall
  ctx.fillStyle = s.wall;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, size, size);

  if (s.wall2) {
    // subtle noise mottling
    for (let i = 0; i < 2500; i++) {
      ctx.fillStyle = rng.chance(0.5) ? s.wall2 : s.wall;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(2, 8), rng.range(2, 8));
    }
    ctx.globalAlpha = 1;
  }
  if (s.mortar) {
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    const bh = 8;
    const bw = 20;
    for (let y = 0; y < size; y += bh) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      const off = (y / bh) % 2 ? bw / 2 : 0;
      for (let x = off; x < size; x += bw) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + bh);
        ctx.stroke();
      }
    }
  }
  if (s.planks) {
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    for (let y = 0; y < size; y += 14) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  }

  const cw = size / s.cols;
  const ch = size / s.rows;
  for (let r = 0; r < s.rows; r++) {
    for (let col = 0; col < s.cols; col++) {
      const ww = cw * s.winW;
      const wh = ch * s.winH;
      const x = col * cw + (cw - ww) / 2;
      const y = r * ch + (ch - wh) / 2;
      // frame
      ctx.fillStyle = s.frame;
      ctx.fillRect(x - 3, y - 3, ww + 6, wh + 6);
      // glass with gradient
      const g = ctx.createLinearGradient(x, y, x + ww, y + wh);
      g.addColorStop(0, s.glass);
      g.addColorStop(1, shade(s.glass, -0.25));
      ctx.fillStyle = g;
      ctx.fillRect(x, y, ww, wh);
      // reflections
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, y, ww * 0.35, wh);
      // mullions
      ctx.fillStyle = s.frame;
      if (!s.panel || rng.chance(0.5)) {
        ctx.fillRect(x + ww / 2 - 1, y, 2, wh);
        if (wh > 40) ctx.fillRect(x, y + wh / 2 - 1, ww, 2);
      }
      if (s.sill) {
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(x - 5, y + wh + 3, ww + 10, 4);
      }
      // lit windows
      if (rng.chance(s.litChance)) {
        const lit = ectx.createLinearGradient(x, y, x, y + wh);
        lit.addColorStop(0, s.glassLit);
        lit.addColorStop(1, shade(s.glassLit, -0.3));
        ectx.fillStyle = lit;
        const inset = s.panel ? 2 : 1;
        if (s.panel && rng.chance(0.5)) {
          ectx.fillRect(x + inset, y + inset, ww / 2 - inset * 2, wh - inset * 2);
        } else {
          ectx.fillRect(x + inset, y + inset, ww - inset * 2, wh - inset * 2);
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(c);
  const emissive = new THREE.CanvasTexture(e);
  for (const t of [map, emissive]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
  }
  const res = { map, emissive };
  texCache.set(key, res);
  return res;
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  r = Math.round(Math.max(0, Math.min(255, r * (1 + amt))));
  g = Math.round(Math.max(0, Math.min(255, g * (1 + amt))));
  b = Math.round(Math.max(0, Math.min(255, b * (1 + amt))));
  return `rgb(${r},${g},${b})`;
}

export function roadTexture(dirt = false) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rng = new RNG(dirt ? 77 : 99);
  if (dirt) {
    ctx.fillStyle = '#9a7d5a';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1500; i++) {
      ctx.fillStyle = rng.chance(0.5) ? 'rgba(80,60,40,0.3)' : 'rgba(200,180,140,0.25)';
      ctx.fillRect(rng.range(0, 256), rng.range(0, 256), rng.range(2, 10), rng.range(2, 6));
    }
    // wheel ruts
    ctx.fillStyle = 'rgba(70,55,40,0.35)';
    ctx.fillRect(70, 0, 18, 256);
    ctx.fillRect(168, 0, 18, 256);
  } else {
    ctx.fillStyle = '#3b3b3e';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3000; i++) {
      ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.08)';
      ctx.fillRect(rng.range(0, 256), rng.range(0, 256), 2, 2);
    }
    // center dashed yellow line
    ctx.fillStyle = '#d9b43a';
    for (let y = 0; y < 256; y += 64) ctx.fillRect(124, y, 8, 36);
    // edge lines
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(8, 0, 5, 256);
    ctx.fillRect(243, 0, 5, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function roofTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const rng = new RNG(5);
  ctx.fillStyle = '#5a5955';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 800; i++) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(rng.range(0, 128), rng.range(0, 128), 3, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function signTexture(text: string, bg: string, fg: string, w = 512, h = 128) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = fg;
  let size = Math.floor(h * 0.55);
  ctx.font = `bold ${size}px Impact, 'Arial Black', system-ui, sans-serif`;
  while (ctx.measureText(text).width > w - 40 && size > 12) {
    size -= 4;
    ctx.font = `bold ${size}px Impact, 'Arial Black', system-ui, sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function iconTexture(text: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${text.length > 1 ? 44 : 72}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function sidewalkTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9a9892';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
