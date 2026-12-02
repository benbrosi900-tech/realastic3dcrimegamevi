import mqtt, { type MqttClient } from 'mqtt';
import type { CarType } from '../game/vehicles';

/**
 * Lightweight multiplayer over public MQTT-over-WebSocket brokers.
 * - Server list: retained heartbeat records under `.../servers/<id>`
 * - Rooms: presence (retained) + 10 Hz state + chat under `.../room/<id>/...`
 */

const PREFIX = 'viunified/v2';
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081'];
const SERVER_STALE_MS = 20000;
const PLAYER_STALE_MS = 10000;
const CAR_TYPES: CarType[] = ['sports', 'sedan', 'suv', 'muscle', 'pickup', 'police', 'taxi'];

export type NetStatus = 'offline' | 'connecting' | 'online' | 'error';

export interface ServerInfo {
  id: string;
  name: string;
  hostName: string;
  hasPassword: boolean;
  passHash?: string;
  players: number;
  max: number;
  time: 'day' | 'sunset' | 'night';
  ts: number;
}

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  steer: number;
  mode: 'car' | 'foot';
  car: CarType;
  color: number;
}

export interface RemotePlayer extends PlayerState {
  id: string;
  name: string;
  lastSeen: number;
  // interpolation targets
  tx: number;
  ty: number;
  tz: number;
  tyaw: number;
}

export interface ChatMsg {
  from: string;
  text: string;
  ts: number;
  system?: boolean;
}

// --------------------------------------------------------------------------- accounts (local)
const ACC_KEY = 'vi_unified_accounts_v1';
const SESSION_KEY = 'vi_unified_session_v1';

export async function hashText(text: string): Promise<string> {
  try {
    const data = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    // insecure-context fallback (http): simple FNV hash
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }
}

export async function login(name: string, password: string): Promise<{ ok: boolean; created?: boolean; error?: string }> {
  name = name.trim();
  if (name.length < 2 || name.length > 16) return { ok: false, error: 'Name must be 2–16 characters' };
  if (!/^[\w\- ]+$/.test(name)) return { ok: false, error: 'Only letters, numbers, - and _' };
  if (password.length < 3) return { ok: false, error: 'Password must be at least 3 characters' };
  let accounts: Record<string, string> = {};
  try {
    accounts = JSON.parse(localStorage.getItem(ACC_KEY) || '{}');
  } catch {
    /* ignore */
  }
  const key = name.toLowerCase();
  const h = await hashText(`${key}:${password}`);
  if (accounts[key]) {
    if (accounts[key] !== h) return { ok: false, error: 'Wrong password for this name' };
    localStorage.setItem(SESSION_KEY, name);
    return { ok: true };
  }
  accounts[key] = h;
  localStorage.setItem(ACC_KEY, JSON.stringify(accounts));
  localStorage.setItem(SESSION_KEY, name);
  return { ok: true, created: true };
}

export function currentSession(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function logout() {
  localStorage.removeItem(SESSION_KEY);
}

// --------------------------------------------------------------------------- client
type Listener = () => void;

export class Multiplayer {
  status: NetStatus = 'offline';
  error = '';
  brokerUrl = '';
  client: MqttClient | null = null;
  readonly id = 'p' + Math.random().toString(36).slice(2, 10);
  name = 'Player';

  servers = new Map<string, ServerInfo>();
  roomId: string | null = null;
  isHost = false;
  hosted: ServerInfo | null = null;
  remote = new Map<string, RemotePlayer>();
  chat: ChatMsg[] = [];

  private listeners = new Set<Listener>();
  private rawHandlers = new Map<string, (payload: string) => void>();

  private hbTimer = 0;
  private lastStateSent = 0;
  private lastPresence = 0;
  private myState: PlayerState | null = null;

  onChange(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const l of this.listeners) l();
  }

  // ---- connection
  async connect(): Promise<boolean> {
    if (this.client && this.status === 'online') return true;
    this.status = 'connecting';
    this.error = '';
    this.emit();
    for (const url of BROKERS) {
      const ok = await this.tryBroker(url);
      if (ok) {
        this.status = 'online';
        this.brokerUrl = url;
        this.emit();
        return true;
      }
    }
    this.status = 'error';
    this.error = 'Could not reach any multiplayer broker. Check your internet connection.';
    this.emit();
    return false;
  }

  private tryBroker(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      let done = false;
      const client = mqtt.connect(url, {
        clientId: `vi6_${this.id}`,
        clean: true,
        keepalive: 20,
        reconnectPeriod: 3000,
        connectTimeout: 8000,
        // if we crash while hosting, clear our server record
        will: { topic: `${PREFIX}/servers/${this.id}`, payload: '' as unknown as Buffer, retain: true, qos: 0 },
      });
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          client.end(true);
          resolve(false);
        }
      }, 9000);
      client.on('connect', () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.client = client;
        client.subscribe(`${PREFIX}/servers/+`);
        for (const t of this.rawHandlers.keys()) client.subscribe(t);
        client.on('message', (topic, payload) => this.onMessage(topic, payload));
        client.on('offline', () => {
          this.status = 'connecting';
          this.emit();
        });
        client.on('reconnect', () => {
          this.status = 'connecting';
          this.emit();
        });
        resolve(true);
      });
      client.on('error', () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          client.end(true);
          resolve(false);
        }
      });
      // after reconnects
      client.on('connect', () => {
        if (this.client === client) {
          this.status = 'online';
          if (this.roomId) client.subscribe(`${PREFIX}/room/${this.roomId}/#`);
          this.emit();
        }
      });
    });
  }

  disconnect() {
    this.leave();
    this.client?.end(true);
    this.client = null;
    this.status = 'offline';
    this.emit();
  }

  private publish(topic: string, data: unknown, retain = false) {
    if (!this.client) return;
    const payload = data === null ? '' : JSON.stringify(data);
    this.client.publish(topic, payload, { retain, qos: 0 });
  }

  // ---- messages
  /** Subscribe to an arbitrary topic (used by the live update system) */
  subscribeRaw(topic: string, handler: (payload: string) => void) {
    this.rawHandlers.set(topic, handler);
    this.client?.subscribe(topic);
  }
  publishRaw(topic: string, payload: string, retain = false) {
    this.client?.publish(topic, payload, { retain, qos: 0 });
  }

  private onMessage(topic: string, payload: Uint8Array) {
    const raw = this.rawHandlers.get(topic);
    if (raw) {
      raw(new TextDecoder().decode(payload));
      return;
    }
    const parts = topic.split('/');
    const text = new TextDecoder().decode(payload);
    if (parts[2] === 'servers') {
      const id = parts[3];
      if (!text) {
        this.servers.delete(id);
      } else {
        try {
          const s = JSON.parse(text) as ServerInfo;
          s.id = id;
          this.servers.set(id, s);
        } catch {
          /* ignore */
        }
      }
      this.emit();
      return;
    }
    if (parts[2] === 'room' && parts[3] === this.roomId) {
      const kind = parts[4];
      const pid = parts[5];
      if (pid === this.id) return;
      if (kind === 'players') {
        if (!text) {
          if (this.remote.has(pid)) {
            this.sysMsg(`${this.remote.get(pid)!.name} left`);
            this.remote.delete(pid);
          }
        } else {
          try {
            const p = JSON.parse(text) as { name: string; car: CarType; color: number };
            const existing = this.remote.get(pid);
            if (!existing) {
              this.remote.set(pid, {
                id: pid,
                name: p.name,
                car: p.car,
                color: p.color,
                x: 0,
                y: -1000,
                z: 0,
                yaw: 0,
                pitch: 0,
                roll: 0,
                speed: 0,
                steer: 0,
                mode: 'car',
                lastSeen: Date.now(),
                tx: 0,
                ty: -1000,
                tz: 0,
                tyaw: 0,
              });
              this.sysMsg(`${p.name} joined`);
            } else {
              existing.name = p.name;
              existing.car = p.car;
              existing.color = p.color;
              existing.lastSeen = Date.now();
            }
          } catch {
            /* ignore */
          }
        }
        this.emit();
      } else if (kind === 'state') {
        const r = this.remote.get(pid);
        if (!r) return;
        try {
          const a = JSON.parse(text) as number[];
          r.tx = a[0];
          r.ty = a[1];
          r.tz = a[2];
          r.tyaw = a[3];
          r.pitch = a[4];
          r.roll = a[5];
          r.speed = a[6];
          r.steer = a[7];
          r.mode = a[8] === 1 ? 'foot' : 'car';
          const car = CAR_TYPES[a[9]] ?? r.car;
          const color = a[10] ?? r.color;
          if (car !== r.car || color !== r.color) {
            r.car = car;
            r.color = color;
            this.emit();
          }
          if (r.y < -500) {
            r.x = r.tx;
            r.y = r.ty;
            r.z = r.tz;
            r.yaw = r.tyaw;
          }
          r.lastSeen = Date.now();
        } catch {
          /* ignore */
        }
      } else if (kind === 'chat') {
        try {
          const m = JSON.parse(text) as ChatMsg;
          this.pushChat(m);
        } catch {
          /* ignore */
        }
      }
    }
  }

  private sysMsg(text: string) {
    this.pushChat({ from: '', text, ts: Date.now(), system: true });
  }
  private pushChat(m: ChatMsg) {
    this.chat.push(m);
    if (this.chat.length > 60) this.chat.shift();
    this.emit();
  }

  // ---- lobby
  listServers(): ServerInfo[] {
    const now = Date.now();
    const out: ServerInfo[] = [];
    for (const [id, s] of this.servers) {
      if (now - s.ts > SERVER_STALE_MS) {
        // cooperative cleanup of dead records
        if (now - s.ts > 90000) this.publish(`${PREFIX}/servers/${id}`, null, true);
        continue;
      }
      out.push(s);
    }
    return out.sort((a, b) => b.ts - a.ts);
  }

  async createServer(name: string, password: string, max: number, time: ServerInfo['time']) {
    if (!this.client) return { ok: false, error: 'Not connected' };
    name = name.trim() || `${this.name}'s world`;
    this.leave();
    const info: ServerInfo = {
      id: this.id,
      name,
      hostName: this.name,
      hasPassword: !!password,
      passHash: password ? await hashText(`srv:${password}`) : undefined,
      players: 1,
      max: Math.max(2, Math.min(16, max || 8)),
      time,
      ts: Date.now(),
    };
    this.hosted = info;
    this.isHost = true;
    this.enterRoom(this.id);
    this.heartbeat();
    this.hbTimer = window.setInterval(() => this.heartbeat(), 5000);
    this.sysMsg(`Server "${name}" created. Share the name so friends can join.`);
    return { ok: true };
  }

  setHostTime(time: ServerInfo['time']) {
    if (this.hosted) {
      this.hosted.time = time;
      this.heartbeat();
    }
  }

  private heartbeat() {
    if (!this.hosted) return;
    this.hosted.players = this.remote.size + 1;
    this.hosted.ts = Date.now();
    this.publish(`${PREFIX}/servers/${this.id}`, this.hosted, true);
  }

  async joinServer(id: string, password: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.client) return { ok: false, error: 'Not connected' };
    const s = this.servers.get(id);
    if (!s) return { ok: false, error: 'Server no longer available' };
    if (s.hasPassword) {
      const h = await hashText(`srv:${password}`);
      if (h !== s.passHash) return { ok: false, error: 'Wrong server password' };
    }
    if (s.players >= s.max) return { ok: false, error: 'Server is full' };
    this.leave();
    this.isHost = false;
    this.enterRoom(id);
    this.sysMsg(`Joined "${s.name}"`);
    return { ok: true };
  }

  private enterRoom(id: string) {
    this.roomId = id;
    this.remote.clear();
    this.chat = [];
    this.client!.subscribe(`${PREFIX}/room/${id}/#`);
    this.sendPresence(true);
    this.emit();
  }

  leave() {
    if (!this.roomId) return;
    const id = this.roomId;
    this.publish(`${PREFIX}/room/${id}/players/${this.id}`, null, true);
    if (this.isHost) {
      this.publish(`${PREFIX}/servers/${this.id}`, null, true);
      window.clearInterval(this.hbTimer);
      this.hosted = null;
      this.isHost = false;
    }
    this.client?.unsubscribe(`${PREFIX}/room/${id}/#`);
    this.roomId = null;
    this.remote.clear();
    this.emit();
  }

  get inRoom() {
    return !!this.roomId;
  }

  currentServer(): ServerInfo | null {
    if (!this.roomId) return null;
    return this.hosted ?? this.servers.get(this.roomId) ?? null;
  }

  private sendPresence(force = false) {
    if (!this.roomId || !this.client) return;
    const now = Date.now();
    if (!force && now - this.lastPresence < 4000) return;
    this.lastPresence = now;
    const st = this.myState;
    this.publish(`${PREFIX}/room/${this.roomId}/players/${this.id}`, { name: this.name, car: st?.car ?? 'sports', color: st?.color ?? 0xc0392b, ts: now }, true);
  }

  /** Called every frame by the game; throttles to ~10 Hz */
  sendState(s: PlayerState) {
    this.myState = s;
    if (!this.roomId || !this.client || this.status !== 'online') return;
    const now = performance.now();
    if (now - this.lastStateSent < 100) return;
    this.lastStateSent = now;
    const arr = [
      +s.x.toFixed(2),
      +s.y.toFixed(2),
      +s.z.toFixed(2),
      +s.yaw.toFixed(3),
      +s.pitch.toFixed(3),
      +s.roll.toFixed(3),
      +s.speed.toFixed(1),
      +s.steer.toFixed(2),
      s.mode === 'foot' ? 1 : 0,
      CAR_TYPES.indexOf(s.car),
      s.color,
    ];
    this.client.publish(`${PREFIX}/room/${this.roomId}/state/${this.id}`, JSON.stringify(arr), { qos: 0 });
    this.sendPresence();
    // prune silent players
    const t = Date.now();
    for (const [id, r] of this.remote) {
      if (t - r.lastSeen > PLAYER_STALE_MS) {
        this.remote.delete(id);
        this.sysMsg(`${r.name} timed out`);
      }
    }
  }

  sendChat(text: string) {
    text = text.trim().slice(0, 140);
    if (!text || !this.roomId) return;
    const m: ChatMsg = { from: this.name, text, ts: Date.now() };
    this.publish(`${PREFIX}/room/${this.roomId}/chat/${this.id}`, m);
    this.pushChat(m);
  }
}

export const net = new Multiplayer();
