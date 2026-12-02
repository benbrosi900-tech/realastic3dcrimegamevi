import { useSyncExternalStore } from 'react';
import { GAMES, GameDef, LAUNCHER_VERSION, LAUNCHER_CHANGELOG, compareVersions, patchSizeMB } from './manifest';
import { effectiveGame } from '../live/live';

export interface Download {
  gameId: string;
  kind: 'install' | 'update';
  totalMB: number;
  doneMB: number;
  speed: number; // MB/s
  status: 'queued' | 'downloading' | 'paused' | 'installing' | 'done';
  targetVersion: string;
  startedAt: number;
}

export interface Notification {
  id: number;
  text: string;
  ts: number;
  kind: 'info' | 'update' | 'success';
}

export interface LauncherState {
  user: string | null;
  wallet: number;
  owned: string[];
  installs: Record<string, { version: string; installedAt: number; playtime: number }>;
  downloads: Record<string, Download>;
  launcherInstalledVersion: string | null;
  launcherUpdate: { progress: number; totalMB: number; fromVersion: string | null } | null;
  showWhatsNew: boolean;
  remoteUpdateAvailable: boolean;
  settings: { autoUpdate: boolean; speedMBps: number; notifications: boolean };
  notifications: Notification[];
  lastPlayed: Record<string, number>;
}

const KEY = 'vi_launcher_v1';

function load(): LauncherState {
  const base: LauncherState = {
    user: null,
    wallet: 25,
    owned: [],
    installs: {},
    downloads: {},
    launcherInstalledVersion: null,
    launcherUpdate: null,
    showWhatsNew: false,
    remoteUpdateAvailable: false,
    settings: { autoUpdate: true, speedMBps: 180, notifications: true },
    notifications: [],
    lastPlayed: {},
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      Object.assign(base, d, { launcherUpdate: null, remoteUpdateAvailable: false, showWhatsNew: false });
      // resume interrupted downloads as paused
      for (const dl of Object.values(base.downloads)) if (dl.status === 'downloading' || dl.status === 'installing') dl.status = 'paused';
    }
  } catch {
    /* ignore */
  }
  return base;
}

let state: LauncherState = load();
const listeners = new Set<() => void>();
let notifId = Date.now();

function persist() {
  try {
    const { launcherUpdate: _lu, remoteUpdateAvailable: _r, showWhatsNew: _w, ...rest } = state;
    void _lu;
    void _r;
    void _w;
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch {
    /* ignore */
  }
}

function set(patch: Partial<LauncherState> | ((s: LauncherState) => Partial<LauncherState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  persist();
  for (const l of listeners) l();
}

export function useLauncher(): LauncherState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function notify(text: string, kind: Notification['kind'] = 'info') {
  if (!state.settings.notifications && kind === 'info') return;
  set((s) => ({ notifications: [{ id: ++notifId, text, ts: Date.now(), kind }, ...s.notifications].slice(0, 30) }));
}
export function clearNotifications() {
  set({ notifications: [] });
}

// --------------------------------------------------------------------------- account
export function setUser(user: string | null) {
  set({ user });
}

// --------------------------------------------------------------------------- store
export function gameById(id: string): GameDef {
  return effectiveGame(GAMES.find((g) => g.id === id)!);
}
export function owns(id: string) {
  return state.owned.includes(id);
}
export function buy(id: string): { ok: boolean; error?: string } {
  const g = gameById(id);
  if (owns(id)) return { ok: false, error: 'Already in your library' };
  if (g.price > state.wallet) return { ok: false, error: 'Not enough funds in your wallet' };
  set((s) => ({ wallet: +(s.wallet - g.price).toFixed(2), owned: [...s.owned, id] }));
  notify(`${g.title} added to your library`, 'success');
  return { ok: true };
}
export function addFunds(amount: number) {
  set((s) => ({ wallet: +(s.wallet + amount).toFixed(2) }));
  notify(`Added $${amount.toFixed(2)} to your wallet`, 'success');
}

// --------------------------------------------------------------------------- installs / updates
export type GameStatus = 'not-owned' | 'coming-soon' | 'not-installed' | 'downloading' | 'paused' | 'installing' | 'update-available' | 'ready';

export function gameStatus(id: string): GameStatus {
  const g = gameById(id);
  if (!g.playable) return 'coming-soon';
  if (!owns(id)) return 'not-owned';
  const dl = state.downloads[id];
  if (dl) return dl.status === 'paused' ? 'paused' : dl.status === 'installing' ? 'installing' : 'downloading';
  const inst = state.installs[id];
  if (!inst) return 'not-installed';
  if (compareVersions(g.version, inst.version) > 0) return 'update-available';
  return 'ready';
}

export function startDownload(id: string) {
  const g = gameById(id);
  if (!owns(id) || state.downloads[id]) return;
  const inst = state.installs[id];
  const kind: Download['kind'] = inst ? 'update' : 'install';
  const totalMB = Math.round(patchSizeMB(g, inst?.version ?? null));
  set((s) => ({
    downloads: { ...s.downloads, [id]: { gameId: id, kind, totalMB, doneMB: 0, speed: 0, status: 'queued', targetVersion: g.version, startedAt: Date.now() } },
  }));
  notify(`${kind === 'install' ? 'Installing' : 'Updating'} ${g.title} (${fmtSize(totalMB)})`, 'update');
}
export function pauseDownload(id: string) {
  const dl = state.downloads[id];
  if (!dl || dl.status === 'installing') return;
  set((s) => ({ downloads: { ...s.downloads, [id]: { ...dl, status: 'paused', speed: 0 } } }));
}
export function resumeDownload(id: string) {
  const dl = state.downloads[id];
  if (!dl) return;
  set((s) => ({ downloads: { ...s.downloads, [id]: { ...dl, status: 'queued' } } }));
}
export function cancelDownload(id: string) {
  set((s) => {
    const d = { ...s.downloads };
    delete d[id];
    return { downloads: d };
  });
}
export function uninstall(id: string) {
  set((s) => {
    const inst = { ...s.installs };
    delete inst[id];
    return { installs: inst };
  });
  notify(`${gameById(id).title} uninstalled`);
}
export function markPlayed(id: string) {
  set((s) => ({ lastPlayed: { ...s.lastPlayed, [id]: Date.now() } }));
}
export function addPlaytime(id: string, seconds: number) {
  set((s) => {
    const inst = s.installs[id];
    if (!inst) return {};
    return { installs: { ...s.installs, [id]: { ...inst, playtime: (inst.playtime || 0) + seconds } } };
  });
}
export function setSettings(p: Partial<LauncherState['settings']>) {
  set((s) => ({ settings: { ...s.settings, ...p } }));
}

export function fmtSize(mb: number) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`;
}

// download engine (one active download at a time, like a real launcher)
let installingSince = 0;
setInterval(() => {
  const dls = Object.values(state.downloads);
  if (!dls.length) return;
  const active = dls.find((d) => d.status === 'downloading' || d.status === 'installing') ?? dls.find((d) => d.status === 'queued');
  if (!active) return;
  const dt = 0.1;
  if (active.status === 'queued') {
    set((s) => ({ downloads: { ...s.downloads, [active.gameId]: { ...active, status: 'downloading' } } }));
    return;
  }
  if (active.status === 'installing') {
    if (Date.now() - installingSince > 2500 + Math.min(4000, active.totalMB)) {
      const g = gameById(active.gameId);
      set((s) => {
        const d = { ...s.downloads };
        delete d[active.gameId];
        const prev = s.installs[active.gameId];
        return { downloads: d, installs: { ...s.installs, [active.gameId]: { version: active.targetVersion, installedAt: Date.now(), playtime: prev?.playtime ?? 0 } } };
      });
      notify(`${g.title} ${active.kind === 'install' ? 'installed' : 'updated'} — version ${active.targetVersion} is ready to play`, 'success');
    }
    return;
  }
  // downloading
  const target = state.settings.speedMBps;
  const jitter = 0.75 + Math.random() * 0.5;
  const speed = active.speed * 0.8 + target * jitter * 0.2;
  const done = Math.min(active.totalMB, active.doneMB + speed * dt);
  if (done >= active.totalMB) {
    installingSince = Date.now();
    set((s) => ({ downloads: { ...s.downloads, [active.gameId]: { ...active, doneMB: active.totalMB, speed: 0, status: 'installing' } } }));
  } else {
    set((s) => ({ downloads: { ...s.downloads, [active.gameId]: { ...active, doneMB: done, speed } } }));
  }
}, 100);

// --------------------------------------------------------------------------- launcher self-update
export function launcherNeedsUpdate() {
  return state.launcherInstalledVersion !== LAUNCHER_VERSION;
}

export function runLauncherUpdate(onDone: () => void) {
  const from = state.launcherInstalledVersion;
  let totalMB = 0;
  for (const c of LAUNCHER_CHANGELOG) if (!from || compareVersions(c.version, from) > 0) totalMB += c.patchSizeMB;
  totalMB = Math.max(40, totalMB);
  set({ launcherUpdate: { progress: 0, totalMB, fromVersion: from } });
  const start = Date.now();
  const dur = 1800 + totalMB * 12; // ms
  const tick = () => {
    const p = Math.min(1, (Date.now() - start) / dur);
    set((s) => ({ launcherUpdate: s.launcherUpdate ? { ...s.launcherUpdate, progress: p } : null }));
    if (p < 1) requestAnimationFrame(tick);
    else {
      set({ launcherUpdate: null, launcherInstalledVersion: LAUNCHER_VERSION, showWhatsNew: !!from });
      if (from) notify(`Launcher updated to ${LAUNCHER_VERSION}`, 'update');
      onDone();
    }
  };
  requestAnimationFrame(tick);
}
export function dismissWhatsNew() {
  set({ showWhatsNew: false });
}

// --------------------------------------------------------------------------- remote build detection
// Fetches the deployed page and compares it with the build that is currently running.
// When a new build is deployed, every open launcher is told to restart to update.
let baseline: string | null = null;
function fingerprint(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16) + ':' + s.length;
}
async function checkRemote() {
  if (location.protocol === 'file:') return;
  try {
    const res = await fetch(location.href.split('#')[0], { cache: 'no-store' });
    if (!res.ok) return;
    const text = await res.text();
    if (!text.includes('<html')) return;
    const fp = fingerprint(text);
    if (baseline === null) baseline = fp;
    else if (fp !== baseline && !state.remoteUpdateAvailable) {
      set({ remoteUpdateAvailable: true });
      notify('A new launcher/game build is available. Restart the launcher to update.', 'update');
    }
  } catch {
    /* offline */
  }
}
setTimeout(checkRemote, 1500);
setInterval(checkRemote, 45000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkRemote();
});
export function applyRemoteUpdate() {
  location.reload();
}
