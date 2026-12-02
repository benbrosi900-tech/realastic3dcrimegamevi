import { useEffect, useState } from 'react';
import { LIVE, LivePatch, DEFAULT_PATCH, importAdminKey, publishLive, clearLivePublished, onLiveChange } from '../live/live';
import { GAMES } from './manifest';
import { useLauncher } from './store';

const ADMIN_KEY_STORE = 'vi_admin_key_v1';

export function useLive() {
  const [, setT] = useState(0);
  useEffect(() => onLiveChange(() => setT((t) => t + 1)), []);
  return LIVE;
}

/** Admin session: a verified signing key kept in memory (optionally remembered on this device) */
export const adminSession: { key: CryptoKey | null; listeners: Set<() => void> } = { key: null, listeners: new Set() };
export function useAdmin() {
  const [, setT] = useState(0);
  useEffect(() => {
    const fn = () => setT((t) => t + 1);
    adminSession.listeners.add(fn);
    return () => {
      adminSession.listeners.delete(fn);
    };
  }, []);
  return adminSession.key;
}
export async function unlockAdmin(keyText: string, remember: boolean): Promise<boolean> {
  const key = await importAdminKey(keyText);
  if (!key) return false;
  adminSession.key = key;
  if (remember) localStorage.setItem(ADMIN_KEY_STORE, keyText.trim());
  else sessionStorage.setItem(ADMIN_KEY_STORE, keyText.trim());
  for (const l of adminSession.listeners) l();
  return true;
}
export function lockAdmin() {
  adminSession.key = null;
  localStorage.removeItem(ADMIN_KEY_STORE);
  sessionStorage.removeItem(ADMIN_KEY_STORE);
  for (const l of adminSession.listeners) l();
}
export async function restoreAdmin() {
  const k = sessionStorage.getItem(ADMIN_KEY_STORE) || localStorage.getItem(ADMIN_KEY_STORE);
  if (k) await unlockAdmin(k, !!localStorage.getItem(ADMIN_KEY_STORE));
}

// ------------------------------------------------------------------------------------
export function AdminPanel() {
  const live = useLive();
  const s = useLauncher();
  const key = useAdmin();
  const [draft, setDraft] = useState<LivePatch>(() => structuredClone(LIVE.patch));
  const [json, setJson] = useState('');
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notesText, setNotesText] = useState(LIVE.patch.notes.join('\n'));

  useEffect(() => setJson(JSON.stringify(draft, null, 2)), [draft]);

  const upd = (fn: (d: LivePatch) => void) =>
    setDraft((d) => {
      const n = structuredClone(d);
      fn(n);
      return n;
    });

  const publish = async () => {
    if (!key) return;
    let patch = draft;
    if (mode === 'json') {
      try {
        patch = JSON.parse(json);
      } catch (e) {
        setMsg({ text: 'Invalid JSON: ' + (e as Error).message, ok: false });
        return;
      }
    }
    patch = { ...patch, notes: notesText.split('\n').map((x) => x.trim()).filter(Boolean) };
    setBusy(true);
    const r = await publishLive(key, patch, s.user ?? 'admin');
    setBusy(false);
    setMsg(r.ok ? { text: `Published! Every online player received the update instantly (seq ${LIVE.seq}).`, ok: true } : { text: r.error || 'Failed', ok: false });
    if (r.ok) setDraft(structuredClone(LIVE.patch));
  };

  const revert = async () => {
    if (!confirm('Remove the live patch for all users? The game returns to its built-in defaults.')) return;
    setBusy(true);
    const r = await clearLivePublished();
    setBusy(false);
    setMsg(r.ok ? { text: 'Live patch cleared for all users.', ok: true } : { text: r.error || 'Failed', ok: false });
    if (r.ok) {
      setDraft(structuredClone(DEFAULT_PATCH));
      setNotesText('');
    }
  };

  if (!key) return <div className="p-6 text-sm text-white/60">Admin access is locked. Unlock it in Settings → Admin access.</div>;

  return (
    <div className="p-6">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-2xl font-black">Admin · Live editor</div>
          <div className="text-sm text-white/50">Edit the game and launcher for <b>all users</b>. Changes apply instantly over the internet — no download needed (like Roblox).</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2 text-xs">
          <div className="text-white/40">Network</div>
          <div className={live.connected ? 'text-emerald-300' : 'text-amber-300'}>{live.connected ? '● Connected' : '● Connecting…'}</div>
          <div className="mt-1 text-white/40">Current live patch</div>
          <div className="text-white/80">{live.seq ? `seq ${live.seq} · by ${live.author} · ${new Date(live.ts).toLocaleString()}` : 'none (built-in defaults)'}</div>
        </div>
      </div>

      {msg && <div className={`mt-4 rounded-lg border px-3 py-2 text-sm ${msg.ok ? 'border-emerald-400/30 bg-emerald-900/30 text-emerald-100' : 'border-red-400/30 bg-red-900/40 text-red-100'}`}>{msg.text}</div>}

      <div className="mt-4 flex items-center gap-2">
        <div className="flex gap-1 rounded-lg bg-white/5 p-1 text-sm font-semibold">
          <button className={`rounded-md px-3 py-1 ${mode === 'form' ? 'bg-white/15' : ''}`} onClick={() => setMode('form')}>
            Visual editor
          </button>
          <button className={`rounded-md px-3 py-1 ${mode === 'json' ? 'bg-white/15' : ''}`} onClick={() => setMode('json')}>
            Raw JSON
          </button>
        </div>
        <div className="ml-auto flex gap-2">
          <button onClick={revert} disabled={busy} className="rounded-lg border border-red-400/30 bg-red-900/30 px-4 py-2 text-sm font-semibold text-red-100 hover:bg-red-900/50 disabled:opacity-50">
            Revert to defaults (all users)
          </button>
          <button onClick={publish} disabled={busy} className="rounded-lg bg-gradient-to-r from-pink-500 to-orange-400 px-5 py-2 text-sm font-black uppercase tracking-wider hover:brightness-110 disabled:opacity-50">
            {busy ? 'Publishing…' : '🚀 Publish to all users'}
          </button>
        </div>
      </div>

      {mode === 'json' ? (
        <textarea className="mt-4 h-[60vh] w-full rounded-xl border border-white/10 bg-black/40 p-3 font-mono text-xs text-white outline-none" value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-4">
          <Box title="Update info">
            <Field label="Live version label (shown to players)">
              <input className={inp} value={draft.version} onChange={(e) => upd((d) => (d.version = e.target.value))} placeholder="e.g. 1.4.1" />
            </Field>
            <Field label="Patch notes (one per line)">
              <textarea className={inp + ' h-24'} value={notesText} onChange={(e) => setNotesText(e.target.value)} placeholder={'Doubled heist payouts\nNew night event'} />
            </Field>
            <Field label="In-game announcement">
              <div className="flex gap-2">
                <input className={inp} value={draft.announcement?.text ?? ''} onChange={(e) => upd((d) => (d.announcement = e.target.value ? { text: e.target.value, kind: d.announcement?.kind ?? 'info' } : null))} placeholder="Shown at the top of the game HUD" />
                <select className={inp + ' w-32'} value={draft.announcement?.kind ?? 'info'} onChange={(e) => upd((d) => (d.announcement = { text: d.announcement?.text ?? '', kind: e.target.value as 'info' | 'warning' | 'event' }))}>
                  <option value="info">Info</option>
                  <option value="event">Event</option>
                  <option value="warning">Warning</option>
                </select>
              </div>
            </Field>
            <Field label="Launcher message of the day">
              <input className={inp} value={draft.launcher.motd} onChange={(e) => upd((d) => (d.launcher.motd = e.target.value))} placeholder="Shown on the launcher home page" />
            </Field>
            <Check label="Maintenance mode (players cannot launch the game)" checked={draft.launcher.maintenance} onChange={(v) => upd((d) => (d.launcher.maintenance = v))} />
            {draft.launcher.maintenance && <input className={inp} value={draft.launcher.maintenanceText} onChange={(e) => upd((d) => (d.launcher.maintenanceText = e.target.value))} placeholder="Maintenance message" />}
          </Box>

          <Box title="Gameplay tuning">
            <Slider label="Vehicle top speed" v={draft.tuning.speedMult} min={0.5} max={2} step={0.05} onChange={(v) => upd((d) => (d.tuning.speedMult = v))} fmt={(v) => `×${v.toFixed(2)}`} />
            <Slider label="Acceleration" v={draft.tuning.accelMult} min={0.5} max={2} step={0.05} onChange={(v) => upd((d) => (d.tuning.accelMult = v))} fmt={(v) => `×${v.toFixed(2)}`} />
            <Slider label="Police units" v={draft.tuning.policeMult} min={0} max={2.5} step={0.1} onChange={(v) => upd((d) => (d.tuning.policeMult = v))} fmt={(v) => `×${v.toFixed(1)}`} />
            <Slider label="Police speed" v={draft.tuning.policeSpeedMult} min={0.5} max={1.6} step={0.05} onChange={(v) => upd((d) => (d.tuning.policeSpeedMult = v))} fmt={(v) => `×${v.toFixed(2)}`} />
            <Slider label="Escape ease (wanted decay)" v={draft.tuning.wantedDecayMult} min={0.3} max={3} step={0.1} onChange={(v) => upd((d) => (d.tuning.wantedDecayMult = v))} fmt={(v) => `×${v.toFixed(1)}`} />
            <Slider label="Robbery payouts" v={draft.tuning.payoutMult} min={0} max={5} step={0.1} onChange={(v) => upd((d) => (d.tuning.payoutMult = v))} fmt={(v) => `×${v.toFixed(1)}`} />
            <Slider label="Mission rewards" v={draft.tuning.rewardMult} min={0} max={5} step={0.1} onChange={(v) => upd((d) => (d.tuning.rewardMult = v))} fmt={(v) => `×${v.toFixed(1)}`} />
            <Slider label="Traffic cars" v={draft.tuning.traffic} min={0} max={80} step={2} onChange={(v) => upd((d) => (d.tuning.traffic = v))} fmt={(v) => `${v}`} />
            <Field label="Bonus cash for every player (granted once per publish)">
              <input className={inp} type="number" value={draft.tuning.startingCash} onChange={(e) => upd((d) => (d.tuning.startingCash = Math.max(0, parseInt(e.target.value) || 0)))} />
            </Field>
          </Box>

          <Box title="Features & world">
            <Check label="Robberies enabled" checked={draft.features.robberies} onChange={(v) => upd((d) => (d.features.robberies = v))} />
            <Check label="Missions enabled" checked={draft.features.missions} onChange={(v) => upd((d) => (d.features.missions = v))} />
            <Check label="Police chases enabled" checked={draft.features.policeChase} onChange={(v) => upd((d) => (d.features.policeChase = v))} />
            <Check label="Multiplayer enabled" checked={draft.features.multiplayer} onChange={(v) => upd((d) => (d.features.multiplayer = v))} />
            <Field label="Default time of day for new sessions">
              <select className={inp} value={draft.world.defaultTime} onChange={(e) => upd((d) => (d.world.defaultTime = e.target.value as LivePatch['world']['defaultTime']))}>
                <option value="day">Day</option>
                <option value="sunset">Sunset</option>
                <option value="night">Night</option>
              </select>
            </Field>
            <Field label="Lock time of day for everyone (event mode)">
              <select className={inp} value={draft.world.timeLock ?? ''} onChange={(e) => upd((d) => (d.world.timeLock = (e.target.value || null) as LivePatch['world']['timeLock']))}>
                <option value="">Not locked</option>
                <option value="day">Always day</option>
                <option value="sunset">Always sunset</option>
                <option value="night">Always night</option>
              </select>
            </Field>
          </Box>

          <Box title="Store & news">
            {GAMES.map((g) => {
              const o = draft.store[g.id] ?? {};
              return (
                <div key={g.id} className="mb-2 rounded-lg border border-white/10 bg-black/20 p-2">
                  <div className="text-xs font-bold">{g.title}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-[11px] text-white/50">Price $</span>
                    <input className={inp + ' w-24'} type="number" step="0.01" value={o.price ?? g.price} onChange={(e) => upd((d) => (d.store[g.id] = { ...(d.store[g.id] ?? {}), price: Math.max(0, parseFloat(e.target.value) || 0) }))} />
                    <label className="ml-2 flex items-center gap-1 text-[11px] text-white/60">
                      <input type="checkbox" checked={o.playable ?? g.playable} onChange={(e) => upd((d) => (d.store[g.id] = { ...(d.store[g.id] ?? {}), playable: e.target.checked }))} /> Released / playable
                    </label>
                  </div>
                </div>
              );
            })}
            <Field label="News post (launcher home)">
              <input className={inp} placeholder="Title" value={draft.news[0]?.title ?? ''} onChange={(e) => upd((d) => (d.news = e.target.value || d.news[0]?.body ? [{ title: e.target.value, body: d.news[0]?.body ?? '', date: new Date().toISOString().slice(0, 10) }] : []))} />
              <textarea className={inp + ' mt-1 h-16'} placeholder="Body" value={draft.news[0]?.body ?? ''} onChange={(e) => upd((d) => (d.news = e.target.value || d.news[0]?.title ? [{ title: d.news[0]?.title ?? '', body: e.target.value, date: new Date().toISOString().slice(0, 10) }] : []))} />
            </Field>
          </Box>
        </div>
      )}

      <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-white/55">
        <b className="text-white/80">How it works:</b> your edits are signed with your admin key and broadcast on the update network. Players who are online get them within a second; players who are offline get them the moment they open the launcher or the game. The AI assistant can publish for you too using the CLI in <code>admin/publish.mjs</code> with the same key.
      </div>
    </div>
  );
}

const inp = 'w-full rounded-lg border border-white/15 bg-black/40 px-3 py-1.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-pink-400/60';

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-white/40">{title}</div>
      {children}
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-3">
      <div className="mb-1 text-[11px] text-white/50">{label}</div>
      {children}
    </div>
  );
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mb-2 flex items-center gap-2 text-sm text-white/80">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}
function Slider({ label, v, min, max, step, onChange, fmt }: { label: string; v: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt: (v: number) => string }) {
  return (
    <div className="mb-2">
      <div className="flex justify-between text-[11px] text-white/60">
        <span>{label}</span>
        <span className="font-mono text-white">{fmt(v)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => onChange(parseFloat(e.target.value))} className="w-full accent-pink-500" />
    </div>
  );
}

/** Settings section to unlock admin mode */
export function AdminUnlock() {
  const key = useAdmin();
  const [text, setText] = useState('');
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (key)
    return (
      <div className="text-sm">
        <div className="text-emerald-300">✓ Admin mode unlocked on this device.</div>
        <button onClick={lockAdmin} className="mt-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold hover:bg-white/10">
          Lock admin mode
        </button>
      </div>
    );
  return (
    <div>
      <div className="text-sm text-white/60">Paste the admin key to unlock the live editor. Only key holders can publish updates to all users.</div>
      {err && <div className="mt-2 text-sm text-red-300">{err}</div>}
      <div className="mt-2 flex gap-2">
        <input className={inp} type="password" placeholder="VIADM-…" value={text} onChange={(e) => setText(e.target.value)} />
        <button
          disabled={busy || !text}
          onClick={async () => {
            setBusy(true);
            setErr('');
            const ok = await unlockAdmin(text, remember);
            setBusy(false);
            if (!ok) setErr('Invalid admin key');
          }}
          className="rounded-lg bg-gradient-to-r from-pink-500 to-orange-400 px-4 py-2 text-sm font-black uppercase tracking-wider disabled:opacity-50"
        >
          Unlock
        </button>
      </div>
      <label className="mt-2 flex items-center gap-2 text-xs text-white/60">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this device
      </label>
    </div>
  );
}
