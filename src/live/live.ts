/**
 * LIVE UPDATE SYSTEM (Roblox-style)
 * ---------------------------------
 * Admins publish a signed "live patch" to the network. Every launcher/game that is online receives it
 * instantly (and new users receive the retained copy when they start). No download is needed:
 * the running game reads LIVE.* values at runtime, the launcher overrides manifest values.
 *
 * Only the holder of the admin private key can publish; clients verify with the embedded public key.
 */
import mqtt, { type MqttClient } from 'mqtt';

export const LIVE_TOPIC = 'viunified/v2/live/patch';
// Brokers that reliably keep large retained messages. The patch is published to all of them.
export const LIVE_BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081'];
export const LIVE_STORAGE = 'vi_live_patch_v1';

// Embedded admin PUBLIC key (ECDSA P-256). The matching private key is the "admin key".
export const ADMIN_PUBLIC_JWK = {
  kty: 'EC',
  crv: 'P-256',
  x: 'ZX58YFbhHnfWEy90Jjo5lAA7c-x5CNe1rxRJ7wFfx7c',
  y: 'BjiJEJfc-E_6mI20zGtayOeeE8CLOHkZpO-IgbOMz4U',
};

export interface LivePatch {
  /** Version label shown to players (e.g. "1.4.2 live") */
  version: string;
  notes: string[];
  announcement: { text: string; kind: 'info' | 'warning' | 'event' } | null;
  news: { title: string; body: string; date: string }[];
  store: Record<string, { price?: number; playable?: boolean; title?: string; tagline?: string }>;
  tuning: {
    speedMult: number; // vehicle top speed multiplier
    accelMult: number;
    policeMult: number; // number of police units
    policeSpeedMult: number;
    payoutMult: number; // robbery cash
    rewardMult: number; // mission rewards
    traffic: number; // AI traffic cars
    startingCash: number; // granted once to new players
    wantedDecayMult: number; // >1 = easier to escape
  };
  features: { robberies: boolean; missions: boolean; multiplayer: boolean; policeChase: boolean };
  world: { timeLock: 'day' | 'sunset' | 'night' | null; defaultTime: 'day' | 'sunset' | 'night' };
  launcher: { motd: string; maintenance: boolean; maintenanceText: string };
}

export const DEFAULT_PATCH: LivePatch = {
  version: '',
  notes: [],
  announcement: null,
  news: [],
  store: {},
  tuning: { speedMult: 1, accelMult: 1, policeMult: 1, policeSpeedMult: 1, payoutMult: 1, rewardMult: 1, traffic: 36, startingCash: 0, wantedDecayMult: 1 },
  features: { robberies: true, missions: true, multiplayer: true, policeChase: true },
  world: { timeLock: null, defaultTime: 'day' },
  launcher: { motd: '', maintenance: false, maintenanceText: '' },
};

export interface SignedPatch {
  seq: number; // monotonically increasing
  ts: number;
  author: string;
  patch: LivePatch;
  sig: string; // base64url ECDSA signature over canonical({seq, ts, author, patch})
}

/** Mutable singleton read by the game at runtime */
export const LIVE: { patch: LivePatch; seq: number; ts: number; author: string; connected: boolean } = {
  patch: structuredClone(DEFAULT_PATCH),
  seq: 0,
  ts: 0,
  author: '',
  connected: false,
};

const listeners = new Set<() => void>();
export function onLiveChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function emit() {
  for (const l of listeners) l();
}

// ------------------------------------------------------------------ canonical JSON & crypto
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64url(b: ArrayBuffer | Uint8Array): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const subtle = () => (globalThis.crypto as Crypto).subtle;

export async function verifyPatch(sp: SignedPatch): Promise<boolean> {
  try {
    const key = await subtle().importKey('jwk', ADMIN_PUBLIC_JWK, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const data = new TextEncoder().encode(canonical({ seq: sp.seq, ts: sp.ts, author: sp.author, patch: sp.patch }));
    return await subtle().verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64urlToBytes(sp.sig), data);
  } catch {
    return false;
  }
}

/** Import an admin key ("VIADM-…") and return a signing key, or null if it does not match the public key */
export async function importAdminKey(adminKey: string): Promise<CryptoKey | null> {
  try {
    const d = adminKey.trim().replace(/^VIADM-/, '');
    const jwk = { ...ADMIN_PUBLIC_JWK, d, key_ops: ['sign'], ext: true } as JsonWebKey;
    const key = await subtle().importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    // prove it matches the public key
    const test: SignedPatch = { seq: 0, ts: 0, author: 'test', patch: DEFAULT_PATCH, sig: '' };
    test.sig = await signWith(key, test);
    return (await verifyPatch(test)) ? key : null;
  } catch {
    return null;
  }
}

async function signWith(key: CryptoKey, sp: Omit<SignedPatch, 'sig'>): Promise<string> {
  const data = new TextEncoder().encode(canonical({ seq: sp.seq, ts: sp.ts, author: sp.author, patch: sp.patch }));
  const sig = await subtle().sign({ name: 'ECDSA', hash: 'SHA-256' }, key, data);
  return bytesToB64url(sig);
}

export async function signPatch(key: CryptoKey, patch: LivePatch, author: string): Promise<SignedPatch> {
  const base = { seq: Math.max(LIVE.seq + 1, Math.floor(Date.now() / 1000)), ts: Date.now(), author, patch };
  return { ...base, sig: await signWith(key, base) };
}

// ------------------------------------------------------------------ apply / persist
function mergePatch(p: Partial<LivePatch>): LivePatch {
  const d = structuredClone(DEFAULT_PATCH);
  return {
    ...d,
    ...p,
    tuning: { ...d.tuning, ...(p.tuning || {}) },
    features: { ...d.features, ...(p.features || {}) },
    world: { ...d.world, ...(p.world || {}) },
    launcher: { ...d.launcher, ...(p.launcher || {}) },
    store: p.store || {},
    news: p.news || [],
    notes: p.notes || [],
    announcement: p.announcement ?? null,
  };
}

export type LiveEvent = { type: 'applied' | 'cleared'; version: string; notes: string[] };
const eventListeners = new Set<(e: LiveEvent) => void>();
export function onLiveEvent(fn: (e: LiveEvent) => void) {
  eventListeners.add(fn);
  return () => {
    eventListeners.delete(fn);
  };
}

async function applySigned(sp: SignedPatch, fromNetwork: boolean): Promise<boolean> {
  if (!(await verifyPatch(sp))) return false;
  if (sp.seq <= LIVE.seq && fromNetwork) return false;
  LIVE.patch = mergePatch(sp.patch);
  LIVE.seq = sp.seq;
  LIVE.ts = sp.ts;
  LIVE.author = sp.author;
  try {
    localStorage.setItem(LIVE_STORAGE, JSON.stringify(sp));
  } catch {
    /* ignore */
  }
  emit();
  if (fromNetwork) for (const l of eventListeners) l({ type: 'applied', version: LIVE.patch.version, notes: LIVE.patch.notes });
  return true;
}

function clearLive(fromNetwork: boolean) {
  LIVE.patch = structuredClone(DEFAULT_PATCH);
  LIVE.seq = 0;
  LIVE.ts = 0;
  LIVE.author = '';
  localStorage.removeItem(LIVE_STORAGE);
  emit();
  if (fromNetwork) for (const l of eventListeners) l({ type: 'cleared', version: '', notes: [] });
}

// ------------------------------------------------------------------ dedicated live-update connections
const clients: MqttClient[] = [];
let initialised = false;
let connecting: Promise<void> | null = null;

function updateConnected() {
  const c = clients.some((cl) => cl.connected);
  if (c !== LIVE.connected) {
    LIVE.connected = c;
    emit();
  }
}

function connectBrokers(): Promise<void> {
  if (connecting) return connecting;
  connecting = new Promise<void>((resolve) => {
    let pending = LIVE_BROKERS.length;
    let resolved = false;
    const done = () => {
      if (!resolved) {
        resolved = true;
        resolve();
      }
    };
    for (const url of LIVE_BROKERS) {
      const c = mqtt.connect(url, { clientId: `vi6live_${Math.random().toString(36).slice(2, 10)}`, clean: true, keepalive: 30, reconnectPeriod: 5000, connectTimeout: 8000 });
      clients.push(c);
      c.on('connect', () => {
        c.subscribe(LIVE_TOPIC);
        updateConnected();
        done();
      });
      c.on('message', (topic, payload) => {
        if (topic !== LIVE_TOPIC) return;
        const text = new TextDecoder().decode(payload);
        if (!text) {
          if (LIVE.seq > 0) clearLive(true);
          return;
        }
        try {
          applySigned(JSON.parse(text), true);
        } catch {
          /* ignore */
        }
      });
      c.on('close', updateConnected);
      c.on('offline', updateConnected);
      c.on('error', () => {
        if (--pending <= 0) done();
      });
    }
    setTimeout(done, 10000);
  });
  return connecting;
}

/** Load the last known patch from disk, connect and listen for live updates */
export function initLive() {
  if (initialised) return;
  initialised = true;
  try {
    const raw = localStorage.getItem(LIVE_STORAGE);
    if (raw) applySigned(JSON.parse(raw), false);
  } catch {
    /* ignore */
  }
  connectBrokers();
}

function publishAll(payload: string): Promise<boolean> {
  return new Promise((resolve) => {
    const live = clients.filter((c) => c.connected);
    if (!live.length) return resolve(false);
    let okCount = 0;
    let left = live.length;
    for (const c of live) {
      c.publish(LIVE_TOPIC, payload, { retain: true, qos: 1 }, (err) => {
        if (!err) okCount++;
        if (--left === 0) resolve(okCount > 0);
      });
    }
    setTimeout(() => resolve(okCount > 0), 6000);
  });
}

/** Publish a patch to all users (admin only) */
export async function publishLive(key: CryptoKey, patch: LivePatch, author: string): Promise<{ ok: boolean; error?: string }> {
  initLive();
  await connectBrokers();
  if (!LIVE.connected) return { ok: false, error: 'Not connected to the update network. Check your internet connection and try again.' };
  const sp = await signPatch(key, patch, author);
  const ok = await publishAll(JSON.stringify(sp));
  if (!ok) return { ok: false, error: 'The update network rejected the publish. Try again.' };
  await applySigned(sp, false);
  return { ok: true };
}

export async function clearLivePublished(): Promise<{ ok: boolean; error?: string }> {
  initLive();
  await connectBrokers();
  if (!LIVE.connected) return { ok: false, error: 'Not connected to the update network' };
  const ok = await publishAll('');
  if (!ok) return { ok: false, error: 'Could not clear the live patch. Try again.' };
  clearLive(false);
  return { ok: true };
}

/** Apply live store overrides to a game definition */
export function effectiveGame<T extends { id: string; price: number; playable: boolean; title: string; tagline: string }>(g: T): T {
  const o = LIVE.patch.store[g.id];
  if (!o) return g;
  return { ...g, price: o.price ?? g.price, playable: o.playable ?? g.playable, title: o.title ?? g.title, tagline: o.tagline ?? g.tagline };
}
