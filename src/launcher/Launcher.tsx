import { useEffect, useState } from 'react';
import keyart from '../assets/vi-keyart.jpg';
import { GAMES, GameDef, LAUNCHER_CHANGELOG, LAUNCHER_NAME, LAUNCHER_VERSION } from './manifest';
import {
  useLauncher,
  gameStatus,
  GameStatus,
  startDownload,
  pauseDownload,
  resumeDownload,
  cancelDownload,
  uninstall,
  buy,
  addFunds,
  fmtSize,
  setSettings,
  setUser,
  clearNotifications,
  applyRemoteUpdate,
  dismissWhatsNew,
  gameById,
} from './store';
import { login, currentSession, logout } from '../net/multiplayer';
import { AdminPanel, AdminUnlock, useAdmin, useLive, adminSession } from './AdminPanel';
import { LIVE } from '../live/live';

type Page = 'home' | 'library' | 'store' | 'downloads' | 'settings' | 'admin';

export function Launcher({ onPlay }: { onPlay: (gameId: string) => void }) {
  const s = useLauncher();
  const live = useLive();
  const admin = useAdmin();
  const [page, setPage] = useState<Page>('home');
  const [selected, setSelected] = useState<string>('vi');
  const [showNotif, setShowNotif] = useState(false);

  // auto-update owned & installed games
  useEffect(() => {
    if (!s.settings.autoUpdate) return;
    for (const g of GAMES) if (gameStatus(g.id) === 'update-available') startDownload(g.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.settings.autoUpdate, s.user]);

  if (!s.user) return <LoginScreen />;

  const activeDownloads = Object.values(s.downloads).length;
  const unread = s.notifications.length;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0d0f14] font-sans text-white select-none">
      {/* ---------- Sidebar ---------- */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-white/5 bg-[#0a0b0f]">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="text-3xl font-black italic leading-none tracking-tighter bg-gradient-to-br from-pink-400 via-fuchsia-300 to-orange-300 bg-clip-text text-transparent">VI</div>
          <div>
            <div className="text-sm font-bold leading-none">{LAUNCHER_NAME}</div>
            <div className="text-[10px] text-white/40">v{LAUNCHER_VERSION}</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5 px-3">
          <NavItem icon="⌂" label="Home" active={page === 'home'} onClick={() => setPage('home')} />
          <NavItem icon="▦" label="Library" active={page === 'library'} onClick={() => setPage('library')} />
          <NavItem icon="🛍" label="Store" active={page === 'store'} onClick={() => setPage('store')} />
          <NavItem icon="⤓" label="Downloads" active={page === 'downloads'} onClick={() => setPage('downloads')} badge={activeDownloads || undefined} />
          <NavItem icon="⚙" label="Settings" active={page === 'settings'} onClick={() => setPage('settings')} />
          {admin && <NavItem icon="🛠" label="Admin" active={page === 'admin'} onClick={() => setPage('admin')} />}
        </nav>
        <div className="mt-6 px-5 text-[10px] font-semibold uppercase tracking-[0.25em] text-white/30">Library</div>
        <div className="mt-1 flex flex-col gap-0.5 px-3">
          {GAMES.filter((g) => s.owned.includes(g.id)).map((x) => gameById(x.id)).map((g) => (
            <button
              key={g.id}
              onClick={() => {
                setSelected(g.id);
                setPage('library');
              }}
              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-white/5 ${selected === g.id && page === 'library' ? 'bg-white/10' : ''}`}
            >
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: g.accent }} />
              <span className="truncate text-white/85">{g.title}</span>
              <StatusDot status={gameStatus(g.id)} />
            </button>
          ))}
          {s.owned.length === 0 && <div className="px-2 text-xs text-white/35">No games yet — visit the Store.</div>}
        </div>
        <div className="mt-auto border-t border-white/5 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-pink-500 to-orange-400 text-sm font-black">{s.user[0].toUpperCase()}</div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold">{s.user}</div>
              <div className="text-[11px] text-emerald-300">Wallet ${s.wallet.toFixed(2)}</div>
            </div>
            <button
              title="Log out"
              className="text-white/40 hover:text-white"
              onClick={() => {
                logout();
                setUser(null);
              }}
            >
              ⎋
            </button>
          </div>
        </div>
      </aside>

      {/* ---------- Main ---------- */}
      <main className="relative flex min-w-0 flex-1 flex-col">
        {/* top bar */}
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/5 px-5">
          <div className="text-xs uppercase tracking-[0.3em] text-white/40">{page}</div>
          <div className="flex items-center gap-3">
            {activeDownloads > 0 && <MiniDownload onClick={() => setPage('downloads')} />}
            <div className="relative">
              <button onClick={() => setShowNotif((v) => !v)} className="relative rounded-md px-2 py-1 text-lg hover:bg-white/5">
                🔔
                {unread > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-pink-500 px-1.5 text-[10px] font-bold">{unread}</span>}
              </button>
              {showNotif && (
                <div className="absolute right-0 top-10 z-30 w-80 rounded-xl border border-white/10 bg-[#141720] p-2 shadow-2xl">
                  <div className="flex items-center justify-between px-2 py-1 text-xs text-white/50">
                    <span>Notifications</span>
                    <button className="hover:text-white" onClick={clearNotifications}>
                      Clear
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto">
                    {s.notifications.length === 0 && <div className="px-2 py-4 text-center text-xs text-white/35">Nothing new</div>}
                    {s.notifications.map((n) => (
                      <div key={n.id} className="border-t border-white/5 px-2 py-2 text-sm">
                        <span className={n.kind === 'update' ? 'text-sky-300' : n.kind === 'success' ? 'text-emerald-300' : 'text-white/80'}>{n.text}</span>
                        <div className="text-[10px] text-white/30">{new Date(n.ts).toLocaleTimeString()}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {live.patch.launcher.maintenance && (
          <div className="bg-amber-500 px-5 py-2 text-sm font-semibold text-black">🛠 Maintenance: {live.patch.launcher.maintenanceText || 'The game is temporarily unavailable. Please check back soon.'}</div>
        )}
        {live.patch.launcher.motd && !live.patch.launcher.maintenance && <div className="bg-white/5 px-5 py-1.5 text-xs text-white/80">📣 {live.patch.launcher.motd}</div>}
        {s.remoteUpdateAvailable && (
          <div className="flex items-center justify-between bg-gradient-to-r from-sky-600 to-indigo-600 px-5 py-2 text-sm">
            <span>
              <b>Update available.</b> A new version of the launcher / games has been published. Restart to install it.
            </span>
            <button onClick={applyRemoteUpdate} className="rounded-md bg-white px-3 py-1 text-xs font-bold text-indigo-700 hover:bg-white/90">
              Restart & update
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {page === 'home' && <HomePage onPlay={onPlay} onOpen={(id) => { setSelected(id); setPage('library'); }} onStore={() => setPage('store')} />}
          {page === 'library' && <LibraryPage selected={selected} onSelect={setSelected} onPlay={onPlay} onStore={() => setPage('store')} />}
          {page === 'store' && <StorePage onOpen={(id) => { setSelected(id); setPage('library'); }} />}
          {page === 'downloads' && <DownloadsPage />}
          {page === 'settings' && <SettingsPage />}
          {page === 'admin' && <AdminPanel />}
        </div>
      </main>

      {s.showWhatsNew && <WhatsNew />}
    </div>
  );
}

// =====================================================================================
function NavItem({ icon, label, active, onClick, badge }: { icon: string; label: string; active: boolean; onClick: () => void; badge?: number }) {
  return (
    <button onClick={onClick} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold transition ${active ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/5 hover:text-white'}`}>
      <span className="w-5 text-center">{icon}</span>
      <span className="flex-1">{label}</span>
      {badge ? <span className="rounded-full bg-pink-500 px-1.5 text-[10px] font-bold">{badge}</span> : null}
    </button>
  );
}

function StatusDot({ status }: { status: GameStatus }) {
  const c = status === 'ready' ? 'bg-emerald-400' : status === 'update-available' ? 'bg-sky-400' : status === 'downloading' || status === 'installing' ? 'bg-amber-400 animate-pulse' : 'bg-white/20';
  return <span className={`ml-auto inline-block h-1.5 w-1.5 rounded-full ${c}`} />;
}

function MiniDownload({ onClick }: { onClick: () => void }) {
  const s = useLauncher();
  const dl = Object.values(s.downloads).find((d) => d.status === 'downloading' || d.status === 'installing') ?? Object.values(s.downloads)[0];
  if (!dl) return null;
  const pct = (dl.doneMB / dl.totalMB) * 100;
  return (
    <button onClick={onClick} className="flex items-center gap-2 rounded-md bg-white/5 px-2 py-1 text-xs hover:bg-white/10">
      <span className="text-white/60">{dl.status === 'installing' ? 'Installing' : dl.status === 'paused' ? 'Paused' : 'Downloading'}</span>
      <span className="h-1.5 w-24 overflow-hidden rounded bg-white/10">
        <span className="block h-full bg-gradient-to-r from-pink-500 to-orange-400" style={{ width: `${pct}%` }} />
      </span>
      <span className="font-mono">{pct.toFixed(0)}%</span>
    </button>
  );
}

// =====================================================================================
function ActionButton({ id, onPlay, big }: { id: string; onPlay: (id: string) => void; big?: boolean }) {
  const s = useLauncher();
  const st = gameStatus(id);
  const dl = s.downloads[id];
  const g = gameById(id);
  const base = big ? 'rounded-xl px-8 py-3 text-base' : 'rounded-lg px-4 py-2 text-sm';
  const primary = `${base} font-black uppercase tracking-wider text-white shadow-lg`;
  switch (st) {
    case 'ready':
      if (LIVE.patch.launcher.maintenance && !adminSession.key) return <div className={`${base} bg-amber-500/20 font-semibold text-amber-200`}>🛠 Under maintenance</div>;
      return (
        <button onClick={() => onPlay(id)} className={`${primary} bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-110`}>
          ▶ Play {LIVE.patch.version ? <span className="ml-1 text-[10px] font-semibold opacity-80">live {LIVE.patch.version}</span> : null}
        </button>
      );
    case 'update-available':
      return (
        <button onClick={() => startDownload(id)} className={`${primary} bg-gradient-to-r from-sky-500 to-indigo-500 hover:brightness-110`}>
          ⤓ Update ({fmtSize(patchFor(g, s.installs[id]?.version))})
        </button>
      );
    case 'not-installed':
      return (
        <button onClick={() => startDownload(id)} className={`${primary} bg-gradient-to-r from-pink-500 to-orange-400 hover:brightness-110`}>
          ⤓ Install ({fmtSize(g.sizeGB * 1024)})
        </button>
      );
    case 'downloading':
    case 'installing':
    case 'paused': {
      const pct = dl ? (dl.doneMB / dl.totalMB) * 100 : 0;
      return (
        <div className={`${base} min-w-[220px] bg-white/10 font-semibold`}>
          <div className="flex items-center justify-between text-xs text-white/70">
            <span>{st === 'installing' ? 'Installing…' : st === 'paused' ? 'Paused' : dl?.kind === 'update' ? 'Updating…' : 'Downloading…'}</span>
            <span className="font-mono">{pct.toFixed(0)}%</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-white/10">
            <div className="h-full bg-gradient-to-r from-pink-500 to-orange-400 transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        </div>
      );
    }
    case 'not-owned':
      return (
        <button onClick={() => buy(id)} className={`${primary} bg-gradient-to-r from-pink-500 to-orange-400 hover:brightness-110`}>
          {g.price === 0 ? 'Get — Free' : `Buy $${g.price.toFixed(2)}`}
        </button>
      );
    default:
      return <div className={`${base} bg-white/5 font-semibold text-white/50`}>Coming soon</div>;
  }
}

function patchFor(g: GameDef, from?: string) {
  let t = 0;
  for (const c of g.changelog) if (!from || cmp(c.version, from) > 0) t += c.patchSizeMB;
  return Math.max(t, 50);
}
function cmp(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

// =====================================================================================
function HomePage({ onPlay, onOpen, onStore }: { onPlay: (id: string) => void; onOpen: (id: string) => void; onStore: () => void }) {
  const s = useLauncher();
  const vi = gameById('vi');
  const st = gameStatus('vi');
  const live = useLive();
  const news = [
    ...live.patch.news.map((n) => ({ version: live.patch.version || 'live', date: n.date, title: n.title, notes: [n.body], game: 'Live update', accent: '#34d399' })),
    ...(live.patch.notes.length ? [{ version: live.patch.version || 'live', date: new Date(live.ts).toISOString().slice(0, 10), title: 'Live update', notes: live.patch.notes, game: vi.title, accent: '#34d399' }] : []),
    ...vi.changelog.map((c) => ({ ...c, game: vi.title, accent: vi.accent })),
    ...LAUNCHER_CHANGELOG.map((c) => ({ ...c, game: LAUNCHER_NAME, accent: '#a78bfa' })),
  ];
  return (
    <div className="p-6">
      {/* hero */}
      <div className="relative h-[380px] overflow-hidden rounded-2xl border border-white/10 shadow-2xl">
        <img src={keyart} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/40 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
        <div className="absolute bottom-0 left-0 p-8">
          <div className="text-6xl font-black italic leading-none tracking-tighter bg-gradient-to-br from-pink-400 via-fuchsia-300 to-orange-300 bg-clip-text text-transparent">VI</div>
          <div className="mt-1 text-2xl font-black">{vi.title}</div>
          <div className="mt-1 max-w-xl text-sm text-white/75">{vi.tagline}</div>
          <div className="mt-4 flex items-center gap-3">
            <ActionButton id="vi" onPlay={onPlay} big />
            <button onClick={() => onOpen('vi')} className="rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-semibold hover:bg-white/20">
              Details
            </button>
            <span className="text-xs text-white/50">
              v{vi.version} · {st === 'ready' ? 'Installed' : st === 'update-available' ? `Installed ${s.installs.vi?.version} — update required` : st === 'not-owned' ? 'Not in library' : st}
            </span>
          </div>
        </div>
      </div>

      {/* quick row */}
      <div className="mt-6 grid grid-cols-3 gap-4">
        <Card title="Your library" sub={`${s.owned.length} game${s.owned.length === 1 ? '' : 's'}`} onClick={() => onOpen('vi')} />
        <Card title="Store" sub="New titles & DLC" onClick={onStore} />
        <Card title="Wallet" sub={`$${s.wallet.toFixed(2)} available`} onClick={onStore} />
      </div>

      {/* news */}
      <div className="mt-8 mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-white/40">News & updates</div>
      <div className="grid grid-cols-2 gap-4">
        {news.slice(0, 6).map((n, i) => (
          <div key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-center justify-between text-[11px] text-white/45">
              <span style={{ color: n.accent }} className="font-bold">
                {n.game}
              </span>
              <span>
                v{n.version} · {n.date}
              </span>
            </div>
            <div className="mt-1 font-bold">{n.title}</div>
            <ul className="mt-1 list-disc pl-4 text-sm text-white/70">
              {n.notes.slice(0, 3).map((t, j) => (
                <li key={j}>{t}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function Card({ title, sub, onClick }: { title: string; sub: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-left hover:bg-white/[0.06]">
      <div className="font-bold">{title}</div>
      <div className="text-sm text-white/55">{sub}</div>
    </button>
  );
}

// =====================================================================================
function LibraryPage({ selected, onSelect, onPlay, onStore }: { selected: string; onSelect: (id: string) => void; onPlay: (id: string) => void; onStore: () => void }) {
  const s = useLauncher();
  const owned = GAMES.filter((g) => s.owned.includes(g.id)).map((x) => gameById(x.id));
  if (!owned.length)
    return (
      <div className="flex h-full flex-col items-center justify-center text-center">
        <div className="text-5xl">▦</div>
        <div className="mt-3 text-xl font-bold">Your library is empty</div>
        <div className="text-sm text-white/50">Get VI — Unified World for free in the Store.</div>
        <button onClick={onStore} className="mt-4 rounded-xl bg-gradient-to-r from-pink-500 to-orange-400 px-6 py-2.5 text-sm font-black uppercase tracking-wider">
          Open Store
        </button>
      </div>
    );
  const g = owned.find((x) => x.id === selected) ?? owned[0];
  const st = gameStatus(g.id);
  const inst = s.installs[g.id];
  const dl = s.downloads[g.id];
  return (
    <div className="flex h-full">
      <div className="w-56 shrink-0 border-r border-white/5 p-3">
        {owned.map((x) => (
          <button key={x.id} onClick={() => onSelect(x.id)} className={`mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${g.id === x.id ? 'bg-white/10' : 'hover:bg-white/5'}`}>
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: x.accent }} />
            <span className="truncate">{x.title}</span>
          </button>
        ))}
      </div>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="relative h-56 overflow-hidden">
          {g.id === 'vi' ? <img src={keyart} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <div className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${g.accent}55, #0d0f14)` }} />}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0d0f14] via-[#0d0f14]/40 to-transparent" />
          <div className="absolute bottom-4 left-6">
            <div className="text-3xl font-black">{g.title}</div>
            <div className="text-sm text-white/60">
              {g.developer} · {g.genre}
            </div>
          </div>
        </div>
        <div className="p-6">
          <div className="flex flex-wrap items-center gap-3">
            <ActionButton id={g.id} onPlay={onPlay} big />
            {(st === 'downloading' || st === 'paused') && (
              <>
                {st === 'downloading' ? (
                  <button onClick={() => pauseDownload(g.id)} className={ghostBtn}>
                    Pause
                  </button>
                ) : (
                  <button onClick={() => resumeDownload(g.id)} className={ghostBtn}>
                    Resume
                  </button>
                )}
                <button onClick={() => cancelDownload(g.id)} className={ghostBtn}>
                  Cancel
                </button>
              </>
            )}
            {(st === 'ready' || st === 'update-available') && (
              <button onClick={() => confirm(`Uninstall ${g.title}?`) && uninstall(g.id)} className={ghostBtn}>
                Uninstall
              </button>
            )}
          </div>
          {st === 'update-available' && (
            <div className="mt-3 rounded-lg border border-sky-400/30 bg-sky-900/30 px-3 py-2 text-sm text-sky-100">
              A new version <b>{g.version}</b> is available (installed: {inst?.version}). You must update before you can play. Patch size: {fmtSize(patchFor(g, inst?.version))}.
            </div>
          )}
          {st === 'not-installed' && (
            <div className="mt-3 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/70">
              Not installed. A full download of {fmtSize(g.sizeGB * 1024)} is required (updates later are much smaller patches).
            </div>
          )}
          {dl && (
            <div className="mt-3 text-xs text-white/50">
              {dl.kind === 'install' ? 'Full install' : 'Patch'} · {fmtSize(dl.doneMB)} / {fmtSize(dl.totalMB)} · {dl.speed.toFixed(0)} MB/s · ETA {eta(dl.totalMB - dl.doneMB, dl.speed)}
            </div>
          )}

          <div className="mt-6 grid grid-cols-4 gap-3 text-sm">
            <Stat k="Latest version" v={g.version} />
            <Stat k="Installed" v={inst?.version ?? '—'} />
            <Stat k="Size on disk" v={inst ? fmtSize(g.sizeGB * 1024) : '—'} />
            <Stat k="Playtime" v={inst ? fmtTime(inst.playtime) : '—'} />
          </div>

          <div className="mt-6 text-xs font-semibold uppercase tracking-[0.3em] text-white/40">About</div>
          <p className="mt-2 max-w-3xl text-sm text-white/75">{g.description}</p>
          <ul className="mt-3 grid max-w-3xl grid-cols-2 gap-x-6 gap-y-1 text-sm text-white/70">
            {g.features.map((f, i) => (
              <li key={i}>• {f}</li>
            ))}
          </ul>

          {g.changelog.length > 0 && (
            <>
              <div className="mt-8 text-xs font-semibold uppercase tracking-[0.3em] text-white/40">Patch notes</div>
              <div className="mt-2 max-w-3xl space-y-3">
                {g.changelog.map((c) => (
                  <div key={c.version} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex items-center justify-between">
                      <div className="font-bold">
                        v{c.version} — {c.title}
                      </div>
                      <div className="text-[11px] text-white/40">
                        {c.date} · {c.patchSizeMB ? fmtSize(c.patchSizeMB) : 'base'}
                      </div>
                    </div>
                    <ul className="mt-1 list-disc pl-5 text-sm text-white/70">
                      {c.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const ghostBtn = 'rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold hover:bg-white/10';

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
      <div className="text-[10px] uppercase tracking-widest text-white/40">{k}</div>
      <div className="font-bold">{v}</div>
    </div>
  );
}
function eta(mb: number, speed: number) {
  if (speed < 1) return '—';
  const sec = Math.round(mb / speed);
  return sec > 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec}s`;
}
function fmtTime(sec: number) {
  if (!sec) return '0 min';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m} min`;
}

// =====================================================================================
function StorePage({ onOpen }: { onOpen: (id: string) => void }) {
  const s = useLauncher();
  const [msg, setMsg] = useState('');
  return (
    <div className="p-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-2xl font-black">Store</div>
          <div className="text-sm text-white/50">Games and expansions for the VI Launcher</div>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-white/40">Wallet</div>
            <div className="text-lg font-black text-emerald-300">${s.wallet.toFixed(2)}</div>
          </div>
          {[10, 25, 50].map((a) => (
            <button key={a} onClick={() => addFunds(a)} className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-semibold hover:bg-white/10">
              +${a}
            </button>
          ))}
        </div>
      </div>
      {msg && <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-900/30 px-3 py-2 text-sm text-amber-100">{msg}</div>}
      <div className="mt-6 grid grid-cols-3 gap-4">
        {GAMES.map((x) => gameById(x.id)).map((g) => {
          const owned = s.owned.includes(g.id);
          return (
            <div key={g.id} className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
              <div className="relative h-36">
                {g.id === 'vi' ? <img src={keyart} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <div className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${g.accent}66, #0d0f14)` }} />}
                {!g.playable && <div className="absolute left-3 top-3 rounded bg-black/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white/80">Coming soon</div>}
              </div>
              <div className="p-4">
                <div className="font-bold">{g.title}</div>
                <div className="text-xs text-white/50">{g.genre}</div>
                <div className="mt-2 line-clamp-2 text-sm text-white/65">{g.tagline}</div>
                <div className="mt-3 flex items-center justify-between">
                  <div className="text-lg font-black">{g.price === 0 ? 'Free' : `$${g.price.toFixed(2)}`}</div>
                  {owned ? (
                    <button onClick={() => onOpen(g.id)} className="rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-200">
                      In library
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        const r = buy(g.id);
                        setMsg(r.ok ? '' : r.error || '');
                      }}
                      className="rounded-lg bg-gradient-to-r from-pink-500 to-orange-400 px-3 py-1.5 text-xs font-black uppercase tracking-wider hover:brightness-110"
                    >
                      {g.playable ? (g.price === 0 ? 'Get' : 'Buy') : 'Pre-order'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =====================================================================================
function DownloadsPage() {
  const s = useLauncher();
  const dls = Object.values(s.downloads);
  return (
    <div className="p-6">
      <div className="text-2xl font-black">Downloads</div>
      <div className="text-sm text-white/50">One download runs at a time. Full installs take longer than patches.</div>
      {dls.length === 0 && <div className="mt-10 text-center text-sm text-white/40">No downloads in progress.</div>}
      <div className="mt-6 space-y-3">
        {dls.map((d) => {
          const g = gameById(d.gameId);
          const pct = (d.doneMB / d.totalMB) * 100;
          return (
            <div key={d.gameId} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-bold">{g.title}</div>
                  <div className="text-xs text-white/50">
                    {d.kind === 'install' ? 'Full install' : `Patch to v${d.targetVersion}`} · {fmtSize(d.doneMB)} / {fmtSize(d.totalMB)}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono text-white/70">{d.status === 'installing' ? 'Installing…' : d.status === 'paused' ? 'Paused' : d.status === 'queued' ? 'Queued' : `${d.speed.toFixed(0)} MB/s · ${eta(d.totalMB - d.doneMB, d.speed)}`}</span>
                  {d.status === 'downloading' && (
                    <button onClick={() => pauseDownload(d.gameId)} className={ghostBtn}>
                      Pause
                    </button>
                  )}
                  {d.status === 'paused' && (
                    <button onClick={() => resumeDownload(d.gameId)} className={ghostBtn}>
                      Resume
                    </button>
                  )}
                  {d.status !== 'installing' && (
                    <button onClick={() => cancelDownload(d.gameId)} className={ghostBtn}>
                      Cancel
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded bg-white/10">
                <div className={`h-full ${d.status === 'installing' ? 'animate-pulse bg-emerald-400' : 'bg-gradient-to-r from-pink-500 to-orange-400'} transition-[width]`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =====================================================================================
function SettingsPage() {
  const s = useLauncher();
  const [checking, setChecking] = useState<'idle' | 'checking' | 'done'>('idle');
  return (
    <div className="max-w-2xl p-6">
      <div className="text-2xl font-black">Settings</div>
      <Section title="Launcher">
        <RowKV k="Version" v={`${LAUNCHER_VERSION} (installed ${s.launcherInstalledVersion ?? '—'})`} />
        <div className="mt-2 flex items-center gap-2">
          <button
            onClick={() => {
              setChecking('checking');
              setTimeout(() => setChecking('done'), 1200);
            }}
            className={ghostBtn}
          >
            Check for updates
          </button>
          {checking === 'checking' && <span className="text-xs text-white/50">Checking…</span>}
          {checking === 'done' && <span className="text-xs text-emerald-300">{s.remoteUpdateAvailable ? 'Update available — use the banner to restart.' : 'You are up to date.'}</span>}
        </div>
        <Toggle label="Automatically update games" checked={s.settings.autoUpdate} onChange={(v) => setSettings({ autoUpdate: v })} />
        <Toggle label="Show notifications" checked={s.settings.notifications} onChange={(v) => setSettings({ notifications: v })} />
      </Section>
      <Section title="Downloads">
        <label className="text-sm text-white/70">Bandwidth limit: {s.settings.speedMBps} MB/s</label>
        <input type="range" min={20} max={600} step={10} value={s.settings.speedMBps} onChange={(e) => setSettings({ speedMBps: parseInt(e.target.value) })} className="w-full accent-pink-500" />
      </Section>
      <Section title="Account">
        <RowKV k="Signed in as" v={s.user ?? ''} />
        <RowKV k="Wallet" v={`$${s.wallet.toFixed(2)}`} />
        <button
          onClick={() => {
            logout();
            setUser(null);
          }}
          className={`${ghostBtn} mt-2`}
        >
          Log out
        </button>
      </Section>
      <Section title="Launcher changelog">
        {LAUNCHER_CHANGELOG.map((c) => (
          <div key={c.version} className="mb-2 text-sm">
            <b>v{c.version}</b> <span className="text-white/40">{c.date}</span> — {c.title}
            <ul className="list-disc pl-5 text-white/65">
              {c.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>
        ))}
      </Section>
      <Section title="Admin access">
        <AdminUnlock />
      </Section>
      <Section title="Live updates">
        <LiveStatus />
      </Section>
      <Section title="Danger zone">
        <button
          onClick={() => {
            if (confirm('Reset launcher data (library, installs, wallet)? Game save files are kept.')) {
              localStorage.removeItem('vi_launcher_v1');
              location.reload();
            }
          }}
          className="rounded-lg border border-red-400/30 bg-red-900/30 px-4 py-2 text-sm font-semibold text-red-100 hover:bg-red-900/50"
        >
          Reset launcher data
        </button>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-white/40">{title}</div>
      {children}
    </div>
  );
}
function RowKV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between py-1 text-sm">
      <span className="text-white/60">{k}</span>
      <span className="font-semibold">{v}</span>
    </div>
  );
}
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-2 flex items-center justify-between py-1 text-sm">
      <span className="text-white/70">{label}</span>
      <button onClick={() => onChange(!checked)} className={`relative h-6 w-11 rounded-full transition ${checked ? 'bg-pink-500' : 'bg-white/15'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </label>
  );
}

// =====================================================================================
function WhatsNew() {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-[520px] rounded-2xl border border-white/10 bg-[#141720] p-6 shadow-2xl">
        <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-sky-300">Launcher updated</div>
        <div className="text-2xl font-black">What's new in v{LAUNCHER_VERSION}</div>
        <ul className="mt-3 list-disc pl-5 text-sm text-white/75">
          {LAUNCHER_CHANGELOG[0].notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
        <button onClick={dismissWhatsNew} className="mt-5 w-full rounded-xl bg-gradient-to-r from-pink-500 to-orange-400 py-2.5 text-sm font-black uppercase tracking-wider">
          Continue
        </button>
      </div>
    </div>
  );
}

// =====================================================================================
export function LauncherUpdateSplash() {
  const s = useLauncher();
  const u = s.launcherUpdate;
  const pct = u ? Math.round(u.progress * 100) : 0;
  return (
    <div className="flex h-screen w-screen flex-col items-center justify-center bg-gradient-to-b from-[#0b1b3a] via-[#13284f] to-[#2a1a3f] text-white">
      <div className="text-7xl font-black italic tracking-tighter bg-gradient-to-br from-pink-400 via-fuchsia-300 to-orange-300 bg-clip-text text-transparent">VI</div>
      <div className="mt-1 text-sm font-semibold tracking-[0.5em] text-white/70">LAUNCHER</div>
      <div className="mt-8 w-80">
        <div className="flex justify-between text-xs text-white/60">
          <span>{u?.fromVersion ? `Updating launcher ${u.fromVersion} → ${LAUNCHER_VERSION}` : `Installing launcher ${LAUNCHER_VERSION}`}</span>
          <span>{pct}%</span>
        </div>
        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-gradient-to-r from-pink-400 to-orange-300 transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-2 text-[11px] text-white/40">{u ? `${fmtSize(u.totalMB * u.progress)} / ${fmtSize(u.totalMB)}` : 'Preparing…'}</div>
      </div>
    </div>
  );
}

// =====================================================================================
function LoginScreen() {
  const [name, setName] = useState(currentSession() ?? '');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(true);
  const go = async () => {
    setBusy(true);
    setErr('');
    const r = await login(name, pass);
    setBusy(false);
    if (!r.ok) {
      setErr(r.error || 'Login failed');
      return;
    }
    if (!remember) logout();
    setUser(name.trim());
  };
  return (
    <div className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-[#0d0f14] text-white">
      <img src={keyart} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
      <div className="absolute inset-0 bg-gradient-to-br from-[#0b1b3a]/90 via-[#0d0f14]/80 to-[#2a1a3f]/90" />
      <div className="relative w-[400px] rounded-2xl border border-white/10 bg-black/50 p-7 shadow-2xl backdrop-blur-md">
        <div className="text-center">
          <div className="text-6xl font-black italic leading-none tracking-tighter bg-gradient-to-br from-pink-400 via-fuchsia-300 to-orange-300 bg-clip-text text-transparent">VI</div>
          <div className="mt-1 text-xs font-semibold tracking-[0.5em] text-white/60">LAUNCHER</div>
        </div>
        <div className="mt-6 text-lg font-bold">Sign in</div>
        <div className="text-xs text-white/50">New here? Just pick a name and password — your account is created automatically.</div>
        {err && <div className="mt-3 rounded-lg border border-red-400/30 bg-red-900/40 px-3 py-2 text-sm text-red-200">{err}</div>}
        <label className="mt-4 block text-[11px] uppercase tracking-widest text-white/50">Username</label>
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={16} autoFocus placeholder="Your name" />
        <label className="mt-3 block text-[11px] uppercase tracking-widest text-white/50">Password</label>
        <input className={inputCls} type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="••••••" onKeyDown={(e) => e.key === 'Enter' && go()} />
        <label className="mt-3 flex items-center gap-2 text-xs text-white/60">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Keep me signed in
        </label>
        <button disabled={busy} onClick={go} className="mt-5 w-full rounded-xl bg-gradient-to-r from-pink-500 to-orange-400 py-3 text-sm font-black uppercase tracking-widest disabled:opacity-50 hover:brightness-110">
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <div className="mt-4 text-center text-[10px] text-white/30">
          {LAUNCHER_NAME} v{LAUNCHER_VERSION}
        </div>
      </div>
    </div>
  );
}

const inputCls = 'mt-1 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-pink-400/60';

function LiveStatus() {
  const live = useLive();
  return (
    <div className="text-sm">
      <RowKV k="Update network" v={live.connected ? 'Connected' : 'Connecting…'} />
      <RowKV k="Live patch" v={live.seq ? `seq ${live.seq} by ${live.author}` : 'none'} />
      <RowKV k="Live version" v={live.patch.version || '—'} />
      <div className="mt-1 text-xs text-white/40">Admins can change the game for everyone instantly without a download. Big updates still arrive as downloads.</div>
    </div>
  );
}
