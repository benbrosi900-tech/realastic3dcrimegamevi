import { useEffect, useRef, useState } from 'react';
import { Launcher, LauncherUpdateSplash } from './launcher/Launcher';
import { useLauncher, launcherNeedsUpdate, runLauncherUpdate, markPlayed, addPlaytime, gameStatus, setUser } from './launcher/store';
import { currentSession } from './net/multiplayer';
import { initLive, onLiveEvent } from './live/live';
import { restoreAdmin } from './launcher/AdminPanel';
import { notify } from './launcher/store';
import GameApp from './GameApp';

/**
 * VI Launcher root
 *  - runs the launcher self-update when a newer launcher build is detected
 *  - shows login + launcher (library / store / downloads)
 *  - launches an installed, up-to-date game full screen
 */
export default function App() {
  const s = useLauncher();
  const [phase, setPhase] = useState<'boot' | 'updating' | 'launcher'>('boot');
  const [running, setRunning] = useState<string | null>(null);
  const startedAt = useRef(0);

  useEffect(() => {
    initLive();
    restoreAdmin();
    const off = onLiveEvent((e) => notify(e.type === 'applied' ? `Live update applied${e.version ? ` (${e.version})` : ''}${e.notes[0] ? `: ${e.notes[0]}` : ''}` : 'Live changes reverted by the administrators', 'update'));
    // restore signed-in session
    if (!s.user) {
      const ses = currentSession();
      if (ses) setUser(ses);
    }
    if (launcherNeedsUpdate()) {
      setPhase('updating');
      runLauncherUpdate(() => setPhase('launcher'));
    } else setPhase('launcher');
    return () => {
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const play = (id: string) => {
    if (gameStatus(id) !== 'ready') return;
    markPlayed(id);
    startedAt.current = Date.now();
    setRunning(id);
  };
  const exit = () => {
    if (running) addPlaytime(running, Math.round((Date.now() - startedAt.current) / 1000));
    setRunning(null);
  };

  if (phase !== 'launcher') return <LauncherUpdateSplash />;
  if (running === 'vi') return <GameApp onExit={exit} />;
  return <Launcher onPlay={play} />;
}
