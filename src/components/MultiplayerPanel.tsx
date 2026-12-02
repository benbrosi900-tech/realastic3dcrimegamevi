import { useEffect, useState } from 'react';
import { net, login, currentSession, logout, ServerInfo } from '../net/multiplayer';
import { LIVE } from '../live/live';

export function useNet() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const off = net.onChange(() => setTick((t) => t + 1));
    return () => {
      off();
    };
  }, []);
  return net;
}

export function MultiplayerPanel({ onClose, onPlay }: { onClose: () => void; onPlay: () => void }) {
  const n = useNet();
  const [session, setSession] = useState<string | null>(currentSession());
  const [name, setName] = useState(session ?? '');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'list' | 'create'>('list');
  const [srvName, setSrvName] = useState('');
  const [srvPass, setSrvPass] = useState('');
  const [srvMax, setSrvMax] = useState(8);
  const [srvTime, setSrvTime] = useState<ServerInfo['time']>('day');
  const [joinId, setJoinId] = useState<string | null>(null);
  const [joinPass, setJoinPass] = useState('');
  const [chatText, setChatText] = useState('');
  const [, setRefresh] = useState(0);

  // connect once logged in
  useEffect(() => {
    if (session) {
      net.name = session;
      if (net.status === 'offline') net.connect();
    }
  }, [session]);
  // periodic refresh so stale servers disappear
  useEffect(() => {
    const t = setInterval(() => setRefresh((r) => r + 1), 2000);
    return () => clearInterval(t);
  }, []);

  const doLogin = async () => {
    setBusy(true);
    setErr('');
    const r = await login(name, pass);
    setBusy(false);
    if (!r.ok) {
      setErr(r.error || 'Login failed');
      return;
    }
    setSession(name.trim());
    setPass('');
  };

  const doCreate = async () => {
    setBusy(true);
    setErr('');
    const r = await net.createServer(srvName, srvPass, srvMax, srvTime);
    setBusy(false);
    if (!r.ok) setErr(r.error || 'Could not create server');
  };

  const doJoin = async (id: string) => {
    setBusy(true);
    setErr('');
    const r = await net.joinServer(id, joinPass);
    setBusy(false);
    if (!r.ok) {
      setErr(r.error || 'Could not join');
      return;
    }
    setJoinId(null);
    setJoinPass('');
  };

  const servers = n.listServers();
  const room = n.currentServer();

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div className="flex max-h-[92vh] w-[640px] max-w-[95vw] flex-col rounded-2xl border border-white/10 bg-[#0b1220]/90 p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/50">Multiplayer</div>
            <div className="text-2xl font-black italic">{!session ? 'Login' : room ? room.name : 'Lobby'}</div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className={`flex items-center gap-1.5 ${n.status === 'online' ? 'text-emerald-300' : n.status === 'connecting' ? 'text-amber-300' : 'text-white/50'}`}>
              <span className={`inline-block h-2 w-2 rounded-full ${n.status === 'online' ? 'bg-emerald-400' : n.status === 'connecting' ? 'animate-pulse bg-amber-400' : 'bg-white/30'}`} />
              {n.status === 'online' ? 'Online' : n.status === 'connecting' ? 'Connecting…' : n.status === 'error' ? 'Offline' : 'Not connected'}
            </span>
            {session && (
              <span className="text-white/60">
                {session}{' '}
                <button
                  className="ml-1 text-white/40 underline hover:text-white"
                  onClick={() => {
                    net.disconnect();
                    logout();
                    setSession(null);
                  }}
                >
                  switch
                </button>
              </span>
            )}
            <button className="text-white/50 hover:text-white" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>

        {!LIVE.patch.features.multiplayer && <div className="mb-3 rounded-lg border border-amber-400/30 bg-amber-900/40 px-3 py-2 text-sm text-amber-100">Multiplayer is temporarily disabled by the administrators.</div>}
        {err && <div className="mb-3 rounded-lg border border-red-400/30 bg-red-900/40 px-3 py-2 text-sm text-red-200">{err}</div>}
        {n.status === 'error' && <div className="mb-3 rounded-lg border border-amber-400/30 bg-amber-900/30 px-3 py-2 text-sm text-amber-100">{n.error} <button className="underline" onClick={() => net.connect()}>Retry</button></div>}

        {/* ---------- LOGIN ---------- */}
        {!session && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-white/70">Choose a player name and a password. New names are registered automatically; existing names need their password.</p>
            <label className="text-xs uppercase tracking-widest text-white/50">Player name</label>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Franklin" maxLength={16} autoFocus />
            <label className="text-xs uppercase tracking-widest text-white/50">Password</label>
            <input className={inputCls} type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="••••" onKeyDown={(e) => e.key === 'Enter' && doLogin()} />
            <button disabled={busy} onClick={doLogin} className={primaryBtn}>
              {busy ? 'Please wait…' : 'Login / Register'}
            </button>
          </div>
        )}

        {/* ---------- ROOM ---------- */}
        {session && room && LIVE.patch.features.multiplayer && (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/70">
              <span className="rounded bg-white/10 px-2 py-0.5">Host: {room.hostName}</span>
              <span className="rounded bg-white/10 px-2 py-0.5">
                Players: {n.remote.size + 1}/{room.max}
              </span>
              <span className="rounded bg-white/10 px-2 py-0.5">{room.hasPassword ? '🔒 Password protected' : 'Public'}</span>
              <span className="rounded bg-white/10 px-2 py-0.5">Time: {room.time}</span>
              {n.isHost && <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-200">You are hosting</span>}
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-[180px_1fr] gap-3">
              <div className="rounded-xl border border-white/10 bg-white/5 p-2">
                <div className="mb-1 text-[10px] uppercase tracking-widest text-white/40">Players</div>
                <div className="text-sm font-semibold text-emerald-200">{n.name} (you)</div>
                {[...n.remote.values()].map((r) => (
                  <div key={r.id} className="text-sm text-white/85">
                    {r.name} <span className="text-[10px] text-white/40">{r.mode === 'foot' ? 'on foot' : r.car}</span>
                  </div>
                ))}
              </div>
              <div className="flex min-h-[180px] flex-col rounded-xl border border-white/10 bg-white/5 p-2">
                <div className="mb-1 text-[10px] uppercase tracking-widest text-white/40">Chat</div>
                <div className="flex-1 space-y-0.5 overflow-y-auto text-sm">
                  {n.chat.slice(-30).map((m, i) => (
                    <div key={i} className={m.system ? 'text-amber-200/80 italic' : 'text-white/90'}>
                      {!m.system && <span className="font-bold text-sky-300">{m.from}: </span>}
                      {m.text}
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    className={inputCls}
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Say something…"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        net.sendChat(chatText);
                        setChatText('');
                      }
                      e.stopPropagation();
                    }}
                  />
                  <button
                    className={secondaryBtn}
                    onClick={() => {
                      net.sendChat(chatText);
                      setChatText('');
                    }}
                  >
                    Send
                  </button>
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <button className={primaryBtn + ' flex-1'} onClick={onPlay}>
                ▶ Play
              </button>
              <button className={dangerBtn} onClick={() => net.leave()}>
                Leave server
              </button>
            </div>
            <p className="text-[11px] text-white/40">Tip: in game press T to chat. Other players appear with name tags; the host controls the time of day.</p>
          </div>
        )}

        {/* ---------- LOBBY ---------- */}
        {session && !room && LIVE.patch.features.multiplayer && (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex gap-1 rounded-lg bg-white/5 p-1 text-sm font-semibold">
              <button className={`flex-1 rounded-md py-1.5 ${tab === 'list' ? 'bg-white/15' : 'hover:bg-white/10'}`} onClick={() => setTab('list')}>
                Server list ({servers.length})
              </button>
              <button className={`flex-1 rounded-md py-1.5 ${tab === 'create' ? 'bg-white/15' : 'hover:bg-white/10'}`} onClick={() => setTab('create')}>
                Create server
              </button>
            </div>

            {tab === 'list' && (
              <div className="min-h-[220px] flex-1 overflow-y-auto rounded-xl border border-white/10 bg-white/5">
                {n.status !== 'online' && <div className="p-6 text-center text-sm text-white/50">{n.status === 'connecting' ? 'Connecting to the multiplayer network…' : 'Not connected.'}</div>}
                {n.status === 'online' && servers.length === 0 && (
                  <div className="p-6 text-center text-sm text-white/50">
                    No servers online right now.
                    <br />
                    <button className="mt-2 underline" onClick={() => setTab('create')}>
                      Create the first one
                    </button>
                  </div>
                )}
                {servers.map((s) => (
                  <div key={s.id} className="flex flex-col gap-2 border-b border-white/5 px-3 py-2 last:border-0">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="truncate font-bold">
                          {s.hasPassword && <span className="mr-1">🔒</span>}
                          {s.name}
                        </div>
                        <div className="text-[11px] text-white/50">
                          host {s.hostName} · {s.time} · {Math.round((Date.now() - s.ts) / 1000)}s ago
                        </div>
                      </div>
                      <div className={`text-sm font-mono ${s.players >= s.max ? 'text-red-300' : 'text-emerald-300'}`}>
                        {s.players}/{s.max}
                      </div>
                      <button
                        disabled={busy || s.players >= s.max}
                        className={secondaryBtn}
                        onClick={() => {
                          if (s.hasPassword) {
                            setJoinId(joinId === s.id ? null : s.id);
                            setJoinPass('');
                          } else doJoin(s.id);
                        }}
                      >
                        Join
                      </button>
                    </div>
                    {joinId === s.id && (
                      <div className="flex gap-2">
                        <input className={inputCls} type="password" placeholder="Server password" value={joinPass} onChange={(e) => setJoinPass(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doJoin(s.id)} autoFocus />
                        <button className={primaryBtn} disabled={busy} onClick={() => doJoin(s.id)}>
                          Enter
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {tab === 'create' && (
              <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/5 p-3">
                <label className="text-xs uppercase tracking-widest text-white/50">Server name</label>
                <input className={inputCls} value={srvName} onChange={(e) => setSrvName(e.target.value)} placeholder={`${session}'s world`} maxLength={32} />
                <label className="text-xs uppercase tracking-widest text-white/50">Password (optional — only players who know it can join)</label>
                <input className={inputCls} type="password" value={srvPass} onChange={(e) => setSrvPass(e.target.value)} placeholder="leave empty for a public server" />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs uppercase tracking-widest text-white/50">Max players</label>
                    <input className={inputCls} type="number" min={2} max={16} value={srvMax} onChange={(e) => setSrvMax(parseInt(e.target.value) || 8)} />
                  </div>
                  <div>
                    <label className="text-xs uppercase tracking-widest text-white/50">Time of day</label>
                    <select className={inputCls} value={srvTime} onChange={(e) => setSrvTime(e.target.value as ServerInfo['time'])}>
                      <option value="day">Day</option>
                      <option value="sunset">Sunset</option>
                      <option value="night">Night</option>
                    </select>
                  </div>
                </div>
                <button className={primaryBtn} disabled={busy || n.status !== 'online'} onClick={doCreate}>
                  {n.status === 'online' ? 'Create & host server' : 'Connecting…'}
                </button>
                <p className="text-[11px] text-white/40">Your server appears in everyone's list while this tab stays open. Friends join by name (and password if you set one).</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const inputCls = 'w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-pink-400/60';
const primaryBtn = 'rounded-lg bg-gradient-to-r from-pink-500 to-orange-400 px-4 py-2 text-sm font-black uppercase tracking-wider text-white disabled:opacity-50 hover:brightness-110';
const secondaryBtn = 'rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20 disabled:opacity-40';
const dangerBtn = 'rounded-lg border border-red-400/30 bg-red-900/40 px-3 py-2 text-sm font-semibold text-red-100 hover:bg-red-900/60';

/** In-game overlay: online players + chat */
export function NetOverlay({ onTyping }: { onTyping: (t: boolean) => void }) {
  const n = useNet();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!net.inRoom) return;
      if (!open && e.key.toLowerCase() === 't') {
        e.preventDefault();
        setOpen(true);
        onTyping(true);
      } else if (open && e.key === 'Escape') {
        setOpen(false);
        onTyping(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onTyping]);
  if (!n.inRoom) return null;
  const room = n.currentServer();
  return (
    <>
      <div className="pointer-events-none absolute right-4 top-16 z-10 w-44 rounded-lg border border-white/10 bg-black/50 p-2 text-xs backdrop-blur">
        <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-widest text-white/50">
          <span>{room?.name ?? 'Server'}</span>
          <span className={n.status === 'online' ? 'text-emerald-300' : 'text-amber-300'}>●</span>
        </div>
        <div className="font-semibold text-emerald-200">{n.name}</div>
        {[...n.remote.values()].slice(0, 10).map((r) => (
          <div key={r.id} className="text-white/85">
            {r.name}
          </div>
        ))}
      </div>
      <div className="absolute left-4 top-[250px] z-10 w-80">
        <div className="pointer-events-none space-y-0.5 text-sm drop-shadow-[0_1px_2px_rgba(0,0,0,1)]">
          {n.chat.slice(-6).map((m, i) => (
            <div key={i} className={m.system ? 'italic text-amber-200/80' : 'text-white'}>
              {!m.system && <span className="font-bold text-sky-300">{m.from}: </span>}
              {m.text}
            </div>
          ))}
        </div>
        {open ? (
          <input
            autoFocus
            className="mt-1 w-full rounded-md border border-white/20 bg-black/60 px-2 py-1 text-sm text-white outline-none"
            value={text}
            placeholder="Type a message… (Enter to send, Esc to close)"
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              setOpen(false);
              onTyping(false);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                net.sendChat(text);
                setText('');
                setOpen(false);
                onTyping(false);
              }
            }}
          />
        ) : (
          <div className="mt-1 text-[10px] text-white/40">Press T to chat</div>
        )}
      </div>
    </>
  );
}
