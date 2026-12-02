import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Game, HudState } from './game/game';
import { CAR_COLORS, CAR_SPECS, CarType } from './game/vehicles';
import { CITIES, WORLD_W, WORLD_H } from './game/terrain';
import { CAR_PRICES, OUTFITS } from './game/gameplay';
import { WEAPONS } from './game/weapons';
import { MultiplayerPanel, NetOverlay } from './components/MultiplayerPanel';
import { net } from './net/multiplayer';
import { LIVE, onLiveChange, onLiveEvent } from './live/live';

const CAR_ORDER: CarType[] = ['sports', 'sedan', 'suv', 'muscle', 'pickup', 'police'];

export default function GameApp({ onExit }: { onExit?: () => void }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const bigRef = useRef<HTMLCanvasElement>(null);
  const [hud, setHud] = useState<HudState>({ speed: 0, carName: '', location: '', timeLabel: 'Midday', camera: 'Chase', onRoad: true, fps: 60, gp: null, mode: 'car', nearVehicle: '', paused: false, quality: 'high', aiming: false, shop: null, stolen: false, altitude: 0 });
  const [started, setStarted] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showMP, setShowMP] = useState(false);
  const showMPRef = useRef(false);
  showMPRef.current = showMP;
  const [touch, setTouch] = useState<boolean>(() => typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0) && !window.matchMedia?.('(pointer: fine)').matches);
  const hasSave = typeof localStorage !== 'undefined' && !!localStorage.getItem('vi_unified_save_v1');
  const [, setLiveTick] = useState(0);
  useEffect(() => {
    const off1 = onLiveChange(() => setLiveTick((t) => t + 1));
    const off2 = onLiveEvent((e) => {
      const g = gameRef.current;
      if (!g) return;
      if (e.type === 'applied') {
        g.gameplay.notify(`Game updated live${e.version ? ` to ${e.version}` : ''}${e.notes[0] ? ` — ${e.notes[0]}` : ''}`, 'success', 7);
        g.gameplay.applyLiveGrant();
      } else g.gameplay.notify('Live changes were reverted by the administrators', 'info', 5);
    });
    return () => {
      off1();
      off2();
    };
  }, []);
  const announcement = LIVE.patch.announcement;
  const [loading, setLoading] = useState(true);
  const [showMap, setShowMap] = useState(false);
  const [showGarage, setShowGarage] = useState(false);
  const [showHelp, setShowHelp] = useState(true);
  const [carType, setCarType] = useState<CarType>('sports');
  const [color, setColor] = useState<number>(CAR_COLORS[0]);
  const showMapRef = useRef(false);
  showMapRef.current = showMap;
  const showGarageRef = useRef(false);
  showGarageRef.current = showGarage;
  const startedRef = useRef(false);
  startedRef.current = started;

  useEffect(() => {
    if (!mountRef.current) return;
    let game: Game | null = null;
    let raf = 0;
    const t = setTimeout(() => {
      game = new Game(mountRef.current!, (h) => setHud(h));
      game.setPaused(true);
      gameRef.current = game;
      setLoading(false);
      const draw = () => {
        raf = requestAnimationFrame(draw);
        if (!game) return;
        if (showMapRef.current && bigRef.current) game.drawMap(bigRef.current, true);
        else if (miniRef.current) game.drawMap(miniRef.current, false);
      };
      draw();
    }, 50);
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'm') setShowMap((v) => !v);
      if (k === 'g') gameRef.current?.gameplay.notify('Visit a car shop (🚗 marker) and press E to change or buy cars.', 'info', 4);
      if (k === 'h') setShowHelp((v) => !v);
      if (k === 'escape') {
        if (showMPRef.current) {
          setShowMP(false);
          return;
        }
        if (gameRef.current?.shop) {
          gameRef.current.closeShop();
          setShowGarage(false);
          return;
        }
        if (!startedRef.current) return;
        if (showMapRef.current || showGarageRef.current) {
          setShowMap(false);
          setShowGarage(false);
        } else setShowMenu((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      game?.dispose();
      gameRef.current = null;
    };
  }, []);

  const pickCar = useCallback(
    (t: CarType, c: number) => {
      setCarType(t);
      setColor(c);
      gameRef.current?.spawnPlayer(t, c);
    },
    [],
  );

  useEffect(() => {
    gameRef.current?.setPaused(!started || showMenu || (showMP && !net.inRoom));
  }, [started, showMenu, showMP]);
  useEffect(() => {
    if (hud.shop === 'carshop') setShowGarage(true);
  }, [hud.shop]);
  const closeShop = () => {
    setShowGarage(false);
    gameRef.current?.closeShop();
  };

  const speed = Math.round(hud.speed);
  const spec = CAR_SPECS[carType];
  const gp = hud.gp;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black font-sans text-white select-none">
      <div ref={mountRef} className="absolute inset-0" />

      {/* Loading */}
      {loading && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-b from-[#0b1b3a] via-[#13284f] to-[#2a1a3f]">
          <div className="text-7xl font-black italic tracking-tighter bg-gradient-to-br from-pink-400 via-fuchsia-300 to-orange-300 bg-clip-text text-transparent drop-shadow-lg">VI</div>
          <div className="mt-2 text-lg font-semibold tracking-[0.4em] text-white/80">UNIFIED WORLD</div>
          <div className="mt-8 h-1.5 w-64 overflow-hidden rounded-full bg-white/10">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-pink-400 to-orange-300" />
          </div>
          <div className="mt-4 text-sm text-white/60">Generating island, cities, roads &amp; traffic…</div>
        </div>
      )}

      {/* Live announcement (admin) */}
      {announcement?.text && started && !gp?.cutscene && (
        <div
          className={`pointer-events-none absolute left-1/2 top-[72px] z-10 -translate-x-1/2 rounded-lg border px-4 py-1.5 text-xs font-semibold backdrop-blur ${
            announcement.kind === 'warning' ? 'border-red-300/40 bg-red-700/60' : announcement.kind === 'event' ? 'border-amber-300/50 bg-amber-500/60 text-black' : 'border-sky-300/40 bg-sky-700/60'
          }`}
        >
          📣 {announcement.text}
        </div>
      )}

      {/* Top-left: location & time */}
      <div className="pointer-events-none absolute left-4 top-4 z-10">
        <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/60">Location</div>
        <div className="text-2xl font-black italic tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">{hud.location}</div>
        <div className="mt-1 flex items-center gap-2 text-xs text-white/70">
          <span className="rounded bg-white/10 px-1.5 py-0.5">{hud.timeLabel}</span>
          <span className="rounded bg-white/10 px-1.5 py-0.5">Cam: {hud.camera}</span>
          <span className="rounded bg-white/10 px-1.5 py-0.5">{Math.round(hud.fps)} fps</span>
        </div>
      </div>

      {/* Top-right: logo + quick actions */}
      <div className="absolute right-4 top-4 z-10 flex flex-col items-end gap-2">
        <div className="text-4xl font-black italic leading-none tracking-tighter bg-gradient-to-br from-pink-400 via-fuchsia-300 to-orange-300 bg-clip-text text-transparent drop-shadow">VI</div>
        <div className="flex gap-1.5">
          <Btn onClick={() => gameRef.current?.cycleTime()} label="Time (N)" />
          <Btn onClick={() => gameRef.current && gameRef.current.setCamMode(gameRef.current.camMode + 1)} label="Camera (C)" />
          <Btn onClick={() => gameRef.current?.gameplay.notify('Visit a car shop (🚗 marker) and press E to change or buy cars.', 'info', 4)} label="Cars: car shop" />
          <Btn onClick={() => setShowMap((v) => !v)} label="Map (M)" />
          <Btn onClick={() => setShowMP(true)} label={net.inRoom ? '🌐 Online' : '🌐 Multiplayer'} />
          <Btn onClick={() => setShowMenu(true)} label="Menu (Esc)" />
          {onExit && (
            <Btn
              onClick={() => {
                net.leave();
                onExit();
              }}
              label="⌂ Launcher"
            />
          )}
        </div>
      </div>

      {/* Bottom-left: minimap */}
      <div className="absolute bottom-4 left-4 z-10">
        <div className="relative h-[190px] w-[190px] rounded-full border-2 border-white/30 bg-black/50 shadow-[0_0_30px_rgba(0,0,0,0.6)]">
          <canvas ref={miniRef} width={190} height={190} className="h-full w-full rounded-full" />
        </div>
      </div>

      {/* Bottom-right: speedometer & car */}
      <div className="pointer-events-none absolute bottom-4 right-4 z-10 flex items-end gap-4">
        <div className="text-right">
          <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/60">{spec.name}</div>
          <div className={`text-xs ${hud.onRoad ? 'text-emerald-300' : 'text-amber-300'}`}>{hud.onRoad ? 'On road' : 'Off-road'}</div>
        </div>
        <div className="relative flex h-32 w-32 items-center justify-center rounded-full border-4 border-white/20 bg-black/60 backdrop-blur">
          <svg className="absolute inset-0" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="44" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="6" strokeDasharray="207 276" strokeDashoffset="-35" />
            <circle
              cx="50"
              cy="50"
              r="44"
              fill="none"
              stroke="url(#spd)"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={`${Math.min(207, (speed / (spec.maxSpeed * 3.6)) * 207)} 276`}
              strokeDashoffset="-35"
              transform="rotate(90 50 50)"
            />
            <defs>
              <linearGradient id="spd" x1="0" x2="1">
                <stop offset="0" stopColor="#34d399" />
                <stop offset="1" stopColor="#f472b6" />
              </linearGradient>
            </defs>
          </svg>
          <div className="text-center">
            <div className="text-4xl font-black tabular-nums leading-none">{speed}</div>
            <div className="text-[10px] uppercase tracking-widest text-white/60">km/h</div>
          </div>
        </div>
      </div>

      {/* ===== Gameplay HUD ===== */}
      {gp && !gp.cutscene && (
        <>
          {/* Cash + wanted (top centre) */}
          <div className="pointer-events-none absolute left-1/2 top-4 z-10 flex -translate-x-1/2 flex-col items-center gap-1">
            <div className="rounded-lg bg-black/55 px-4 py-1.5 text-2xl font-black tabular-nums tracking-tight text-emerald-300 drop-shadow backdrop-blur">
              ${gp.cash.toLocaleString()}
            </div>
            <div className="flex gap-1 text-xl drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className={`${i < gp.wanted ? (gp.evading ? 'animate-pulse text-white' : 'text-white') : 'text-white/15'}`}>
                  ★
                </span>
              ))}
            </div>
            {gp.wanted > 0 && (
              <div className={`text-[11px] font-bold uppercase tracking-[0.25em] ${gp.evading ? 'text-amber-300' : 'text-red-400'}`}>
                {gp.evading ? 'Evading — stay out of sight' : 'Wanted — police in pursuit'}
              </div>
            )}
            {gp.bustedIn >= 0 && (
              <div className="rounded bg-red-600/80 px-3 py-1 text-sm font-black uppercase tracking-widest text-white animate-pulse">
                Busted in {gp.bustedIn.toFixed(1)}s — drive!
              </div>
            )}
          </div>

          {/* Mission panel */}
          <div className="pointer-events-none absolute left-4 top-24 z-10 w-72 rounded-lg border border-white/10 bg-black/50 p-3 backdrop-blur">
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-semibold uppercase tracking-[0.3em] text-amber-300/80">
                Mission {gp.missionsDone}/{gp.missionsTotal}
              </div>
              {gp.timer >= 0 && (
                <div className={`font-mono text-sm font-bold ${gp.timer < 20 ? 'text-red-400 animate-pulse' : 'text-white'}`}>
                  {Math.floor(gp.timer / 60)}:{String(Math.floor(gp.timer % 60)).padStart(2, '0')}
                </div>
              )}
            </div>
            <div className="text-base font-black italic">{gp.missionTitle}</div>
            <div className="mt-1 flex items-center gap-2 text-xs text-white/80">
              <span className="inline-block h-2 w-2 rounded-full bg-amber-300" />
              <span>{gp.objective}</span>
            </div>
            {gp.objectiveDist >= 0 && <div className="mt-0.5 text-[11px] text-white/50">{gp.objectiveDist > 1000 ? `${(gp.objectiveDist / 1000).toFixed(1)} km` : `${Math.round(gp.objectiveDist)} m`} away</div>}
          </div>

          {/* Prompt */}
          {gp.prompt && (
            <div className="pointer-events-none absolute bottom-44 left-1/2 z-10 -translate-x-1/2 rounded-lg border border-white/15 bg-black/65 px-4 py-2 text-sm font-semibold backdrop-blur">
              {gp.prompt.startsWith('Press E') ? (
                <>
                  Press <kbd className="mx-1 rounded bg-white px-1.5 py-0.5 font-mono text-xs text-black">E</kbd>
                  {gp.prompt.slice(7)}
                </>
              ) : (
                gp.prompt
              )}
            </div>
          )}
        </>
      )}

      {/* Notice toast */}
      {gp?.notice && (
        <div
          className={`pointer-events-none absolute left-1/2 top-28 z-20 -translate-x-1/2 rounded-xl border px-5 py-2.5 text-center text-base font-bold shadow-xl backdrop-blur ${
            gp.noticeKind === 'cash'
              ? 'border-emerald-300/40 bg-emerald-600/70 text-white'
              : gp.noticeKind === 'fail'
                ? 'border-red-300/40 bg-red-700/75 text-white'
                : gp.noticeKind === 'success'
                  ? 'border-amber-300/50 bg-amber-500/80 text-black'
                  : 'border-white/20 bg-black/70 text-white'
          }`}
        >
          {gp.notice}
        </div>
      )}

      {/* Minigame */}
      {gp?.minigame && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="w-[420px] rounded-2xl border border-white/15 bg-black/75 p-5 text-center shadow-2xl backdrop-blur-md">
            <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/60">
              {gp.minigame.kind === 'vault' ? 'Cracking the vault' : 'Emptying the register'}
            </div>
            {gp.minigame.kind === 'vault' ? (
              <>
                <div className="my-4 flex items-center justify-center gap-3">
                  <div className="relative flex h-24 w-24 items-center justify-center rounded-2xl border-4 border-white/30 bg-white/10 text-5xl font-black">
                    {gp.minigame.key}
                    <svg className="absolute -inset-1" viewBox="0 0 100 100">
                      <rect x="3" y="3" width="94" height="94" rx="16" fill="none" stroke="#f2c94c" strokeWidth="4" strokeDasharray={`${gp.minigame.keyTime * 376} 376`} />
                    </svg>
                  </div>
                </div>
                <div className="text-sm text-white/70">
                  Press the key before the ring runs out · {gp.minigame.seq}/{gp.minigame.seqTotal}
                </div>
              </>
            ) : (
              <div className="my-4">
                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl border-4 border-white/30 bg-white/10 text-4xl font-black">E</div>
                <div className="mt-3 text-sm text-white/70">Mash E as fast as you can</div>
              </div>
            )}
            <div className="h-3 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300 transition-[width] duration-75" style={{ width: `${gp.minigame.progress * 100}%` }} />
            </div>
            {gp.minigame.alarm && <div className="mt-2 text-xs font-bold uppercase tracking-widest text-red-400 animate-pulse">⚠ Alarm triggered</div>}
          </div>
        </div>
      )}

      {/* Cutscene letterbox + subtitles */}
      {gp?.cutscene && (
        <div className="pointer-events-none absolute inset-0 z-30">
          <div className="absolute inset-x-0 top-0 h-[12vh] bg-black" />
          <div className="absolute inset-x-0 bottom-0 h-[12vh] bg-black" />
          <div className="absolute inset-x-0 bottom-[14vh] flex flex-col items-center px-8 text-center">
            <div className="mb-1 text-sm font-bold uppercase tracking-[0.3em] text-amber-300">{gp.cutscene.who}</div>
            <div className="max-w-3xl text-2xl font-semibold leading-snug drop-shadow-[0_2px_6px_rgba(0,0,0,1)]">
              {gp.cutscene.text.slice(0, gp.cutscene.shown)}
              <span className="opacity-0">{gp.cutscene.text.slice(gp.cutscene.shown)}</span>
            </div>
          </div>
          <div className="absolute bottom-3 right-4 text-[11px] uppercase tracking-widest text-white/50">Enter · skip</div>
        </div>
      )}

      {/* Controls help */}
      {showHelp && !loading && !gp?.cutscene && (
        <div className="absolute bottom-52 left-4 z-10 w-56 rounded-lg border border-white/10 bg-black/55 p-3 text-xs text-white/80 backdrop-blur">
          <div className="mb-1.5 flex items-center justify-between font-bold text-white">
            <span>Controls</span>
            <button className="pointer-events-auto text-white/50 hover:text-white" onClick={() => setShowHelp(false)}>
              ✕ (H)
            </button>
          </div>
          <Row k="W / ↑" v="Accelerate" />
          <Row k="S / ↓" v="Brake / Reverse" />
          <Row k="A D / ← →" v="Steer" />
          <Row k="Space" v="Handbrake" />
          <Row k="Shift" v="Boost" />
          <Row k="E" v="Rob store / bank · Start mission" />
          <Row k="F" v="Exit / enter vehicle" />
          <Row k="Esc" v="Menu" />
          <Row k="1 – 6" v="Weapons (buy at Ammu-Nation)" />
          <Row k="Q / RMB" v="Aim · LMB / X shoot" />
          <Row k="C / N / M" v="Camera / Time / Map" />
          <Row k="R" v="Recover vehicle" />
        </div>
      )}

      {/* ===== Start screen ===== */}
      {!loading && !started && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-gradient-to-b from-[#0b1b3a]/90 via-[#13284f]/85 to-[#2a1a3f]/90 backdrop-blur-sm">
          <div className="flex w-[520px] max-w-[92vw] flex-col items-center rounded-3xl border border-white/10 bg-black/40 p-8 text-center shadow-2xl">
            <div className="text-8xl font-black italic leading-none tracking-tighter bg-gradient-to-br from-pink-400 via-fuchsia-300 to-orange-300 bg-clip-text text-transparent drop-shadow-lg">VI</div>
            <div className="mt-1 text-sm font-semibold tracking-[0.5em] text-white/70">UNIFIED WORLD</div>
            <div className="mt-6 flex w-full flex-col gap-2">
              <button onClick={() => setStarted(true)} className="w-full rounded-xl bg-gradient-to-r from-pink-500 to-orange-400 py-3 text-lg font-black uppercase tracking-widest text-white shadow-lg hover:brightness-110">
                {hasSave ? 'Continue' : 'Play'}
              </button>
              <button onClick={() => setShowMP(true)} className="w-full rounded-xl border border-sky-400/40 bg-sky-500/20 py-3 text-base font-black uppercase tracking-widest text-sky-100 hover:bg-sky-500/30">
                🌐 Multiplayer
              </button>
              {hasSave && (
                <button
                  onClick={() => {
                    localStorage.removeItem('vi_unified_save_v1');
                    location.reload();
                  }}
                  className="w-full rounded-xl border border-white/15 bg-white/5 py-2 text-sm font-semibold text-white/80 hover:bg-white/10"
                >
                  New game (reset progress)
                </button>
              )}
              <label className="mt-1 flex items-center justify-center gap-2 text-xs text-white/60">
                <input type="checkbox" checked={touch} onChange={(e) => setTouch(e.target.checked)} /> On-screen touch controls
              </label>
            </div>
            <div className="mt-5 grid w-full grid-cols-2 gap-x-6 gap-y-1 text-left text-xs text-white/75">
              <Row k="W A S D" v="Drive / walk" />
              <Row k="F" v="Exit / enter vehicle" />
              <Row k="E" v="Rob · start mission" />
              <Row k="Space" v="Handbrake" />
              <Row k="Shift" v="Boost / sprint" />
              <Row k="Esc" v="Menu" />
              <Row k="M / G / C / N" v="Map / Garage / Camera / Time" />
              <Row k="1 – 6" v="Weapons · Q aim · click shoot" />
            </div>
            <div className="mt-4 text-[11px] text-white/45">Rob stores and banks, lose the cops, complete 5 missions across three worlds.</div>
          </div>
        </div>
      )}

      {/* ===== Pause menu ===== */}
      {started && showMenu && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setShowMenu(false)}>
          <div className="w-[440px] max-w-[92vw] rounded-2xl border border-white/10 bg-black/75 p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/50">Paused</div>
                <div className="text-2xl font-black italic">Menu</div>
              </div>
              <div className="text-3xl font-black italic bg-gradient-to-br from-pink-400 to-orange-300 bg-clip-text text-transparent">VI</div>
            </div>
            <div className="flex flex-col gap-2">
              <MenuBtn label="Resume" sub="Esc" primary onClick={() => setShowMenu(false)} />
              <MenuBtn
                label={net.inRoom ? `Multiplayer · ${net.currentServer()?.name ?? 'connected'}` : 'Multiplayer'}
                sub={net.inRoom ? `${net.remote.size + 1} online` : 'login · servers · create'}
                onClick={() => {
                  setShowMenu(false);
                  setShowMP(true);
                }}
              />
              <MenuBtn
                label="Cars"
                sub="buy / change at a car shop (🚗)"
                onClick={() => {
                  setShowMenu(false);
                  gameRef.current?.gameplay.notify('Visit a car shop (🚗 marker) and press E to change or buy cars.', 'info', 4);
                }}
              />
              <MenuBtn
                label="Map & fast travel"
                sub="M"
                onClick={() => {
                  setShowMenu(false);
                  setShowMap(true);
                }}
              />
              <div className="grid grid-cols-2 gap-2">
                <MenuBtn label={`Quality: ${hud.quality === 'high' ? 'High' : 'Low'}`} sub="shadows & distance" onClick={() => gameRef.current?.setQuality(hud.quality === 'high' ? 'low' : 'high')} />
                <MenuBtn label={`Time: ${hud.timeLabel}`} sub="N" onClick={() => gameRef.current?.cycleTime()} />
                <MenuBtn label={`Camera: ${hud.camera}`} sub="C" onClick={() => gameRef.current && gameRef.current.setCamMode(gameRef.current.camMode + 1)} />
                <MenuBtn label={`Touch controls: ${touch ? 'On' : 'Off'}`} sub="on-screen buttons" onClick={() => setTouch((v) => !v)} />
              </div>
              <MenuBtn
                label="Recover vehicle"
                sub="R · if you are stuck"
                onClick={() => {
                  gameRef.current?.respawn();
                  setShowMenu(false);
                }}
              />
              {onExit && (
                <MenuBtn
                  label="Exit to launcher"
                  sub="progress is saved"
                  onClick={() => {
                    net.leave();
                    onExit();
                  }}
                />
              )}
              <MenuBtn
                label="Reset progress"
                sub="clears cash & missions"
                danger
                onClick={() => {
                  if (confirm('Reset all progress?')) {
                    localStorage.removeItem('vi_unified_save_v1');
                    location.reload();
                  }
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ===== Touch controls ===== */}
      {started && touch && !showMenu && !showMap && !showGarage && !gp?.cutscene && (
        <TouchControls game={gameRef} mode={hud.mode} minigame={!!gp?.minigame} />
      )}

      {/* Enter / exit prompts */}
      {started && !gp?.cutscene && !gp?.minigame && (
        <>
          {hud.mode === 'foot' && hud.nearVehicle && (
            <div className="pointer-events-none absolute bottom-56 left-1/2 z-10 -translate-x-1/2 rounded-lg border border-white/15 bg-black/65 px-4 py-2 text-sm font-semibold backdrop-blur">
              Press <kbd className="mx-1 rounded bg-white px-1.5 py-0.5 font-mono text-xs text-black">F</kbd> to enter {hud.nearVehicle}
            </div>
          )}
          {hud.mode === 'car' && speed < 25 && (
            <div className="pointer-events-none absolute bottom-40 right-4 z-10 text-[11px] text-white/50">
              <kbd className="rounded bg-white/20 px-1 font-mono">F</kbd> exit vehicle
            </div>
          )}
        </>
      )}

      {/* Multiplayer */}
      {showMP && (
        <MultiplayerPanel
          onClose={() => setShowMP(false)}
          onPlay={() => {
            setShowMP(false);
            setStarted(true);
          }}
        />
      )}
      {started && !loading && <NetOverlay onTyping={(t) => gameRef.current?.setTyping(t)} />}

      {/* Garage */}
      {showGarage && gp && (
        <div className="absolute left-1/2 top-1/2 z-20 w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/10 bg-black/80 p-5 shadow-2xl backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-orange-300/80">Premium Deluxe Motorsport</div>
              <div className="text-xl font-black italic">Buy or switch your car</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-widest text-white/40">Cash</div>
              <div className="font-black text-emerald-300">${gp.cash.toLocaleString()}</div>
            </div>
            <button className="ml-4 text-white/50 hover:text-white" onClick={closeShop}>
              ✕
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {CAR_ORDER.filter((t) => t !== 'police' && t !== 'taxi').map((t) => {
              const s = CAR_SPECS[t];
              const active = t === carType && hud.mode === 'car' && !hud.stolen;
              const owned = gp.ownedCars.includes(t);
              return (
                <button
                  key={t}
                  onClick={() => {
                    if (owned) pickCar(t, color);
                    else gameRef.current?.gameplay.buyCar(t);
                  }}
                  className={`rounded-xl border p-3 text-left transition ${active ? 'border-pink-400 bg-pink-400/15' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
                >
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-white/50">
                    <span>{t}</span>
                    <span className={owned ? 'text-emerald-300' : 'text-amber-300'}>{owned ? (active ? 'Driving' : 'Owned · select') : `$${CAR_PRICES[t].toLocaleString()} · buy`}</span>
                  </div>
                  <div className="font-bold">{s.name}</div>
                  <div className="mt-1 text-[11px] text-white/60">
                    Top {Math.round(s.maxSpeed * 3.6)} km/h · Grip {s.grip.toFixed(2)}
                  </div>
                  <Bar v={s.maxSpeed / 70} />
                  <Bar v={s.accel / 16} />
                </button>
              );
            })}
          </div>
          <div className="mt-4">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.3em] text-white/50">Paint (owned cars)</div>
            <div className="flex flex-wrap gap-2">
              {CAR_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => gp.ownedCars.includes(carType) && pickCar(carType, c)}
                  className={`h-7 w-7 rounded-full border-2 ${c === color ? 'border-white' : 'border-white/20'}`}
                  style={{ background: `#${c.toString(16).padStart(6, '0')}` }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Gun shop */}
      {hud.shop === 'gunshop' && gp && (
        <ShopPanel title="Ammu-Nation" sub="Weapons · equip with keys 1–6" cash={gp.cash} onClose={() => gameRef.current?.closeShop()}>
          {WEAPONS.map((w, i) => {
            const owned = gp.weapons.includes(w.id);
            const active = gp.weapon === w.id;
            return (
              <button key={w.id} onClick={() => gameRef.current?.gameplay.buyWeapon(w.id)} className={`flex items-center justify-between rounded-xl border p-3 text-left ${active ? 'border-red-400 bg-red-400/15' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-white/50">slot {i + 1}</div>
                  <div className="font-bold">{w.name}</div>
                  <div className="text-[11px] text-white/50">dmg {w.damage} · {w.fireRate}/s · range {w.range} m</div>
                </div>
                <div className={`text-sm font-bold ${owned ? 'text-emerald-300' : 'text-amber-300'}`}>{owned ? (active ? 'Equipped' : 'Equip') : w.price === 0 ? 'Free' : `$${w.price.toLocaleString()}`}</div>
              </button>
            );
          })}
        </ShopPanel>
      )}
      {/* Clothes shop */}
      {hud.shop === 'clothes' && gp && (
        <ShopPanel title="Ponsonbys" sub="Outfits" cash={gp.cash} onClose={() => gameRef.current?.closeShop()}>
          {OUTFITS.map((o) => {
            const active = gp.outfit.shirt === o.shirt && gp.outfit.pants === o.pants;
            return (
              <button key={o.id} onClick={() => gameRef.current?.gameplay.buyOutfit(o.id)} className={`flex items-center gap-3 rounded-xl border p-3 text-left ${active ? 'border-pink-400 bg-pink-400/15' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
                <div className="flex flex-col gap-0.5">
                  <span className="h-5 w-8 rounded" style={{ background: `#${o.shirt.toString(16).padStart(6, '0')}` }} />
                  <span className="h-4 w-8 rounded" style={{ background: `#${o.pants.toString(16).padStart(6, '0')}` }} />
                </div>
                <div className="flex-1">
                  <div className="font-bold">{o.name}</div>
                  <div className="text-[11px] text-white/50">{o.price ? `$${o.price.toLocaleString()}` : 'Free'}</div>
                </div>
                {active && <span className="text-xs text-emerald-300">Wearing</span>}
              </button>
            );
          })}
        </ShopPanel>
      )}

      {/* Crosshair & aim target */}
      {hud.aiming && started && !gp?.cutscene && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="relative h-8 w-8">
            <span className="absolute left-1/2 top-0 h-2.5 w-0.5 -translate-x-1/2 bg-white shadow" />
            <span className="absolute bottom-0 left-1/2 h-2.5 w-0.5 -translate-x-1/2 bg-white shadow" />
            <span className="absolute left-0 top-1/2 h-0.5 w-2.5 -translate-y-1/2 bg-white shadow" />
            <span className="absolute right-0 top-1/2 h-0.5 w-2.5 -translate-y-1/2 bg-white shadow" />
          </div>
          {gp?.aimTarget && <div className="absolute top-[56%] rounded bg-black/60 px-2 py-0.5 text-xs font-semibold text-amber-200">{gp.aimTarget} — press E</div>}
        </div>
      )}

      {/* Weapon / vehicle status */}
      {started && gp && !gp.cutscene && (
        <div className="pointer-events-none absolute bottom-40 right-4 z-10 flex flex-col items-end gap-1 text-right">
          {hud.mode === 'foot' && (
            <div className="rounded-lg border border-white/10 bg-black/55 px-3 py-1.5 backdrop-blur">
              <div className="text-[10px] uppercase tracking-widest text-white/50">Weapon · Q aim · click/X fire</div>
              <div className="flex items-center gap-1.5">
                {WEAPONS.map((w, i) => (
                  <span key={w.id} className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${gp.weapon === w.id ? 'bg-red-500 text-white' : gp.weapons.includes(w.id) ? 'bg-white/15 text-white' : 'bg-white/5 text-white/30'}`}>
                    {i + 1}
                  </span>
                ))}
                <span className="ml-1 text-sm font-bold">{WEAPONS.find((w) => w.id === gp.weapon)?.name}</span>
              </div>
            </div>
          )}
          {gp.interior && <div className="rounded bg-purple-600/70 px-2 py-0.5 text-[11px] font-bold">Inside: {gp.interior}</div>}
          {hud.mode === 'heli' && <div className="rounded bg-cyan-600/70 px-2 py-0.5 text-[11px] font-bold">Altitude {Math.round(hud.altitude)} m · SPACE up · SHIFT down · F land/exit</div>}
          {hud.mode === 'car' && hud.stolen && <div className="rounded bg-yellow-600/70 px-2 py-0.5 text-[11px] font-bold">Stolen vehicle — sell at a car pawn shop 💰</div>}
        </div>
      )}

      {/* Full map */}
      {showMap && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#07213f]/90 backdrop-blur-sm" onClick={() => setShowMap(false)}>
          <div className="relative flex h-[92vh] max-w-[95vw] gap-4" onClick={(e) => e.stopPropagation()}>
            <div className="relative h-full overflow-hidden rounded-xl border border-white/20 bg-[#0b4f8a] shadow-2xl" style={{ aspectRatio: `${WORLD_W} / ${WORLD_H}` }}>
              <canvas ref={bigRef} width={1000} height={Math.round((1000 * WORLD_H) / WORLD_W)} className="h-full w-full" />
              <div className="absolute left-3 top-3 text-5xl font-black italic tracking-tighter bg-gradient-to-br from-pink-400 via-fuchsia-300 to-orange-300 bg-clip-text text-transparent drop-shadow">VI</div>
              <div className="absolute bottom-3 left-3 rounded bg-black/50 px-2 py-1 text-[10px] uppercase tracking-widest text-white/70">Unified World Map</div>
            </div>
            <div className="flex w-56 flex-col gap-2 rounded-xl border border-white/10 bg-black/50 p-3 backdrop-blur">
              <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/50">Fast travel</div>
              {CITIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    gameRef.current?.teleportTo(c.x, c.z + c.d / 2 + 30);
                    setShowMap(false);
                  }}
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-left text-sm font-semibold hover:bg-pink-400/20"
                >
                  {c.name}
                  <div className="text-[10px] font-normal text-white/50">
                    {c.id === 'ls' || c.id === 'ss' ? 'North · San Andreas' : c.id === 'lc' ? 'East · Liberty' : 'South · Frontier'}
                  </div>
                </button>
              ))}
              <div className="mt-auto text-[11px] text-white/50">
                <div className="mb-1 font-semibold text-white/70">Legend</div>
                <Legend c="#2d5a2f" t="Highlands & forest" />
                <Legend c="#56695a" t="Urban east" />
                <Legend c="#c2a86a" t="Desert & plains" />
                <Legend c="#4fc3e8" t="Shallows" />
                <Legend c="#f5ebc8" t="Highways" />
                <Legend c="#1f9d55" t="Bank ($) — robbable" />
                <Legend c="#2f80ed" t="Store — robbable" />
                <Legend c="#a855f7" t="Jewelry store" />
                <Legend c="#f97316" t="Car shop" />
                <Legend c="#eab308" t="Car pawn shop" />
                <Legend c="#ef4444" t="Gun shop" />
                <Legend c="#ec4899" t="Clothes shop" />
                <Legend c="#06b6d4" t="Tower (helipad)" />
                <Legend c="#f2c94c" t="Mission start" />
                <Legend c="#ff3b3b" t="Police" />
              </div>
              <div className="text-[10px] text-white/40">Press M or Esc to close</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Btn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} className="rounded-md border border-white/15 bg-black/50 px-2.5 py-1 text-[11px] font-semibold text-white/85 backdrop-blur hover:bg-white/15">
      {label}
    </button>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between py-0.5">
      <span className="font-mono text-white/90">{k}</span>
      <span className="text-white/60">{v}</span>
    </div>
  );
}

function Bar({ v }: { v: number }) {
  return (
    <div className="mt-1 h-1 w-full overflow-hidden rounded bg-white/10">
      <div className="h-full rounded bg-gradient-to-r from-emerald-400 to-pink-400" style={{ width: `${Math.min(100, v * 100)}%` }} />
    </div>
  );
}

function Legend({ c, t }: { c: string; t: string }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} />
      <span>{t}</span>
    </div>
  );
}


function MenuBtn({ label, sub, onClick, primary, danger }: { label: string; sub?: string; onClick: () => void; primary?: boolean; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center justify-between rounded-xl border px-4 py-2.5 text-left transition ${
        primary ? 'border-pink-400/60 bg-pink-500/25 hover:bg-pink-500/40' : danger ? 'border-red-400/30 bg-red-900/30 hover:bg-red-900/50' : 'border-white/10 bg-white/5 hover:bg-white/10'
      }`}
    >
      <span className="font-bold">{label}</span>
      {sub && <span className="text-[11px] text-white/50">{sub}</span>}
    </button>
  );
}

function TouchControls({ game, mode, minigame }: { game: React.RefObject<Game | null>; mode: 'car' | 'foot' | 'heli'; minigame: boolean }) {
  const hold = (k: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      game.current?.setKey(k, true);
    },
    onPointerUp: () => game.current?.setKey(k, false),
    onPointerCancel: () => game.current?.setKey(k, false),
    onPointerLeave: () => game.current?.setKey(k, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const tap = (k: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      game.current?.pressKey(k);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const big = 'flex h-16 w-16 select-none items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-2xl font-black text-white/90 backdrop-blur active:bg-white/30 touch-none';
  const small = 'flex h-11 min-w-11 select-none items-center justify-center rounded-xl border border-white/20 bg-black/50 px-2 text-xs font-bold text-white/90 backdrop-blur active:bg-white/30 touch-none';
  return (
    <div className="absolute inset-0 z-20 pointer-events-none">
      {/* steering (bottom-left, right of the minimap) */}
      <div className="pointer-events-auto absolute bottom-6 left-[210px] flex gap-3">
        <button className={big} {...hold('a')}>◀</button>
        <button className={big} {...hold('d')}>▶</button>
      </div>
      {/* gas / brake (bottom-right, left of the speedometer) */}
      <div className="pointer-events-auto absolute bottom-6 right-[190px] flex flex-col gap-3">
        <button className={big} {...hold('w')}>▲</button>
        <button className={big} {...hold('s')}>▼</button>
      </div>
      {/* actions */}
      <div className="pointer-events-auto absolute bottom-48 right-4 flex flex-col items-end gap-2">
        <button className={`${small} ${minigame ? 'h-16 w-16 text-xl bg-emerald-600/60' : ''}`} {...tap('e')}>
          E {minigame ? '' : '· rob'}
        </button>
        {minigame && (
          <div className="flex gap-1">
            {['w', 'a', 's', 'd'].map((k) => (
              <button key={k} className={small} {...tap(k)}>
                {k.toUpperCase()}
              </button>
            ))}
          </div>
        )}
        <button className={small} {...tap('f')}>
          F · {mode === 'foot' ? 'enter' : 'exit'}
        </button>
        {mode === 'foot' && (
          <div className="flex gap-1">
            <button className={small} {...hold('q')}>🎯 aim</button>
            <button className={small} {...tap('x')}>🔥 fire</button>
          </div>
        )}
        <button className={small} {...hold(' ')}>
          ⏸ brake
        </button>
        <button className={small} {...hold('shift')}>
          ⚡ boost
        </button>
      </div>
      <div className="pointer-events-auto absolute right-4 top-16 flex gap-1.5">
        <button className={small} {...tap('c')}>Cam</button>
        <button className={small} {...tap('m')}>Map</button>
        <button className={small} {...tap('escape')}>Menu</button>
      </div>
    </div>
  );
}


function ShopPanel({ title, sub, cash, onClose, children }: { title: string; sub: string; cash: number; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute left-1/2 top-1/2 z-20 w-[560px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/10 bg-black/80 p-5 shadow-2xl backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/50">{sub}</div>
          <div className="text-xl font-black italic">{title}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-widest text-white/40">Cash</div>
          <div className="font-black text-emerald-300">${cash.toLocaleString()}</div>
        </div>
        <button className="ml-4 text-white/50 hover:text-white" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto">{children}</div>
      <div className="mt-3 text-[10px] text-white/40">Press Esc to close</div>
    </div>
  );
}
