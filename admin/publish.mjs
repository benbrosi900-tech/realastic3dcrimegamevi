#!/usr/bin/env node
/**
 * VI Launcher – live update publisher (admin CLI)
 *
 *   node admin/publish.mjs fetch            → download the current live patch into admin/live.json
 *   node admin/publish.mjs publish [file]   → sign admin/live.json (or file) with admin/admin.key and push to ALL users
 *   node admin/publish.mjs clear            → remove the live patch (everyone returns to defaults)
 *   node admin/publish.mjs set a.b=value …  → edit fields in admin/live.json and publish, e.g.
 *        node admin/publish.mjs set tuning.payoutMult=2 announcement.text="Double cash weekend!" announcement.kind=event
 *
 * Env: ADMIN_KEY (overrides admin/admin.key), AUTHOR (default "admin")
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mqtt from 'mqtt';

const here = dirname(fileURLToPath(import.meta.url));
const TOPIC = 'viunified/v2/live/patch';
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081'];
const PUB = JSON.parse(readFileSync(join(here, 'public.json'), 'utf8'));
const LIVE_FILE = join(here, 'live.json');

const DEFAULT_PATCH = {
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

function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function signingKey() {
  const raw = (process.env.ADMIN_KEY || readFileSync(join(here, 'admin.key'), 'utf8')).trim().replace(/^VIADM-/, '');
  return webcrypto.subtle.importKey('jwk', { ...PUB, d: raw, key_ops: ['sign'], ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}
async function verify(sp) {
  const key = await webcrypto.subtle.importKey('jwk', PUB, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const data = new TextEncoder().encode(canonical({ seq: sp.seq, ts: sp.ts, author: sp.author, patch: sp.patch }));
  const sig = Buffer.from(sp.sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  return webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, data);
}

/** connect to every broker that answers (the patch is published to all of them for redundancy) */
function connectAll() {
  return Promise.all(
    BROKERS.map(
      (url) =>
        new Promise((resolve) => {
          const c = mqtt.connect(url, { connectTimeout: 8000, reconnectPeriod: 0 });
          const t = setTimeout(() => {
            c.end(true);
            resolve(null);
          }, 9000);
          c.once('connect', () => {
            clearTimeout(t);
            console.log('connected to', url);
            resolve(c);
          });
          c.once('error', () => {
            clearTimeout(t);
            c.end(true);
            resolve(null);
          });
        }),
    ),
  ).then((list) => {
    const ok = list.filter(Boolean);
    if (!ok.length) throw new Error('no broker reachable');
    return ok;
  });
}

/** read the retained patch (resolves null if none within 3 s) */
function fetchCurrent(c) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 3500);
    c.subscribe(TOPIC);
    c.once('message', (_t, payload) => {
      clearTimeout(timer);
      const text = payload.toString();
      resolve(text ? JSON.parse(text) : null);
    });
  });
}

function merge(base, p) {
  return {
    ...base,
    ...p,
    tuning: { ...base.tuning, ...(p.tuning || {}) },
    features: { ...base.features, ...(p.features || {}) },
    world: { ...base.world, ...(p.world || {}) },
    launcher: { ...base.launcher, ...(p.launcher || {}) },
  };
}

function setPath(obj, path, value) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (o[parts[i]] == null || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
    o = o[parts[i]];
  }
  let v = value;
  if (v === 'true') v = true;
  else if (v === 'false') v = false;
  else if (v === 'null') v = null;
  else if (v !== '' && !isNaN(Number(v))) v = Number(v);
  else if (/^[\[{]/.test(v)) v = JSON.parse(v);
  o[parts[parts.length - 1]] = v;
}

async function main() {
  const [cmd = 'publish', ...args] = process.argv.slice(2);
  const conns = await connectAll();
  const c = conns[0];
  const current = await fetchCurrent(c);
  const publishEverywhere = (payload, cb) => {
    let left = conns.length;
    for (const cl of conns) cl.publish(TOPIC, payload, { retain: true, qos: 1 }, () => { if (--left === 0) cb(); });
  };
  const endAll = () => conns.forEach((cl) => cl.end());
  if (current) console.log(`current live patch: seq ${current.seq} by ${current.author} (${new Date(current.ts).toISOString()}) version "${current.patch.version}"`);
  else console.log('no live patch published (defaults active)');

  if (cmd === 'fetch') {
    writeFileSync(LIVE_FILE, JSON.stringify(current ? current.patch : DEFAULT_PATCH, null, 2));
    console.log('written', LIVE_FILE);
    endAll();
    return;
  }
  if (cmd === 'clear') {
    publishEverywhere('', () => {
      console.log('live patch cleared for all users');
      endAll();
    });
    return;
  }
  let patch;
  if (cmd === 'set') {
    patch = merge(DEFAULT_PATCH, existsSync(LIVE_FILE) ? JSON.parse(readFileSync(LIVE_FILE, 'utf8')) : current?.patch || {});
    for (const a of args) {
      const i = a.indexOf('=');
      if (i < 0) continue;
      setPath(patch, a.slice(0, i), a.slice(i + 1));
    }
    if (patch.announcement && !patch.announcement.kind) patch.announcement.kind = 'info';
    writeFileSync(LIVE_FILE, JSON.stringify(patch, null, 2));
  } else {
    const file = args[0] || LIVE_FILE;
    patch = merge(DEFAULT_PATCH, JSON.parse(readFileSync(file, 'utf8')));
  }
  const key = await signingKey();
  const sp = { seq: Math.max((current?.seq ?? 0) + 1, Math.floor(Date.now() / 1000)), ts: Date.now(), author: process.env.AUTHOR || 'admin', patch };
  const data = new TextEncoder().encode(canonical({ seq: sp.seq, ts: sp.ts, author: sp.author, patch: sp.patch }));
  sp.sig = b64url(await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, data));
  if (!(await verify(sp))) throw new Error('signature self-check failed – wrong admin key?');
  publishEverywhere(JSON.stringify(sp), () => {
    console.log(`published seq ${sp.seq} to ${conns.length} broker(s) → all users updated live. version "${patch.version}", notes: ${JSON.stringify(patch.notes)}`);
    endAll();
  });
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
