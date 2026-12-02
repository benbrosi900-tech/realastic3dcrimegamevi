/**
 * LAUNCHER & GAME MANIFEST
 * ------------------------
 * This is the single source of truth for versions. When a new build is deployed:
 *  - every running launcher detects the new build and offers to restart (self-update)
 *  - on start, a launcher whose stored version is older than LAUNCHER_VERSION runs the launcher update
 *  - a game whose installed version is older than its manifest version shows "Update" and must patch
 *    before it can be played; a game that was never installed needs the full (slower) download.
 */

export const LAUNCHER_VERSION = '1.1.0';
export const LAUNCHER_NAME = 'VI Launcher';

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  notes: string[];
  patchSizeMB: number; // size of the patch to go from the previous version to this one
}

export const LAUNCHER_CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.1.0',
    date: '2026-02-10',
    title: 'Live updates & admin tools',
    notes: [
      'Live update network: admins can change games for everyone instantly without downloads',
      'Admin live editor (Settings → Admin access) and CLI publisher',
      'Maintenance mode, launcher message of the day and live news',
      'Multiplayer accounts shared between launcher and game',
      'One-click “⌂ Launcher” button inside the game',
      'Delivers VI — Unified World 1.6.0 Street Life Update',
    ],
    patchSizeMB: 42,
  },
  {
    version: '1.0.0',
    date: '2026-01-15',
    title: 'Launcher release',
    notes: ['Account login with password', 'Games library with install / update / play', 'Store with wallet', 'Download manager with patching', 'Automatic launcher self-update'],
    patchSizeMB: 85,
  },
];

export interface GameDef {
  id: string;
  title: string;
  tagline: string;
  developer: string;
  genre: string;
  version: string; // latest available version
  sizeGB: number; // full install size
  price: number; // 0 = free
  rating: string;
  playable: boolean; // false = coming soon
  features: string[];
  description: string;
  changelog: ChangelogEntry[]; // newest first
  accent: string; // tailwind-ish accent colour (hex)
}

export const GAMES: GameDef[] = [
  {
    id: 'vi',
    title: 'VI — Unified World',
    tagline: 'Three worlds. One map. Rob, race and rule the streets.',
    developer: 'Unified Studios',
    genre: 'Open world · Action · Driving',
    version: '1.6.0',
    sizeGB: 5.9,
    price: 0,
    rating: 'M 17+',
    playable: true,
    accent: '#ec4899',
    features: ['Bigger world: Vice Shores & North Point islands', 'Walk-in robberies: banks, stores, jewelry stores', 'Helicopter heist from the Maze Bank Tower helipad', 'Weapons 1–6, aiming & shooting', 'Car shop, clothes shop, gun shop, car pawn shop', 'Steal cars and sell them', 'Online multiplayer with servers, passwords and chat'],
    description:
      'Drive a hand-built island that unites a mountainous north with a sprawling metropolis, a dense eastern city of brownstones and glass towers, and a sun-bleached frontier of saloons and desert towns. Rob banks and stores, crack vaults, lose the cops, complete heist missions and jump into online servers with friends.',
    changelog: [
      {
        version: '1.6.0',
        date: '2026-02-10',
        title: 'Street Life Update',
        notes: [
          'Crowds of pedestrians with varied street fashion walk the sidewalks, cross at corners, hang out, and run from guns and gunfire',
          'Traffic concentrates around you: taxis, more cars, working traffic lights that cars obey, queues, yielding to pedestrians and to you',
          'Parked cars along the curbs everywhere — jack any of them',
          'Street furniture: traffic lights, crosswalks, hydrants, trash cans, benches, bus shelters, street signs, road works',
          'Elevated railway with a running train in Liberty City; storefronts with awnings and shutters on brownstones',
          'Hitting or shooting civilians is a witnessed crime; cars bump instead of stopping you dead',
        ],
        patchSizeMB: 380,
      },
      {
        version: '1.5.1',
        date: '2026-02-01',
        title: 'The Heist Update',
        notes: [
          'Bigger map: two new islands — Vice Shores (east) and North Point (north) with new cities and bridges',
          'Robberies now happen inside buildings: walk in, aim at the teller/register, hack the vault, grab the cash',
          'Jewelry stores: smash the display cases, keep the clerk away from the alarm',
          'Helicopter heist: enter the Maze Bank Tower lobby, take the elevator, hack the helicopter and fly it — sell it at a car pawn shop',
          'Weapons: equip with 1–6, aim with Q / right mouse, shoot with click / X. Buy guns at Ammu-Nation',
          'New shops: car shop (buy & switch cars), clothes shop (outfits), car pawn shop (sell stolen cars)',
          'Steal cars from NPCs and sell them',
        ],
        patchSizeMB: 1450,
      },
      { version: '1.4.0', date: '2026-01-15', title: 'Online update', notes: ['Multiplayer servers with password protection', 'Player name tags and chat', 'Host-controlled time of day'], patchSizeMB: 640 },
      { version: '1.3.0', date: '2026-01-10', title: 'On foot & menus', notes: ['Exit / enter vehicles, car-jacking', 'Start screen and pause menu', 'Touch controls', 'Fairer police pursuits', 'Auto low-quality mode'], patchSizeMB: 380 },
      { version: '1.2.0', date: '2026-01-05', title: 'Crime update', notes: ['Robbable banks & stores with cutscenes', 'Wanted system and police AI', '5 story missions'], patchSizeMB: 520 },
      { version: '1.0.0', date: '2025-12-20', title: 'Launch', notes: ['Unified island map', 'Detailed cities and vehicles', 'Day / night cycle, minimap'], patchSizeMB: 0 },
    ],
  },
  {
    id: 'vi-online-heists',
    title: 'VI Online: Heists (DLC)',
    tagline: 'Co-op heists for the Unified World.',
    developer: 'Unified Studios',
    genre: 'DLC · Co-op',
    version: '0.1.0',
    sizeGB: 1.1,
    price: 14.99,
    rating: 'M 17+',
    playable: false,
    accent: '#38bdf8',
    features: ['Four-player heists', 'Crew progression', 'New getaway vehicles'],
    description: 'Upcoming co-operative heist expansion for VI — Unified World. Pre-order to receive it automatically when it releases.',
    changelog: [],
  },
  {
    id: 'frontier-legends',
    title: 'Frontier Legends',
    tagline: 'Ride the open west.',
    developer: 'Unified Studios',
    genre: 'Open world · Western',
    version: '0.0.1',
    sizeGB: 6.8,
    price: 39.99,
    rating: 'M 17+',
    playable: false,
    accent: '#f59e0b',
    features: ['Horseback exploration', 'Bounty hunting', 'Dynamic weather'],
    description: 'A standalone western set in the southern frontier of the Unified World. In development — coming soon to the VI Launcher.',
    changelog: [],
  },
];

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Total patch size needed to go from `from` to the latest version of a game */
export function patchSizeMB(game: GameDef, from: string | null): number {
  if (!from) return game.sizeGB * 1024;
  let total = 0;
  for (const c of game.changelog) {
    if (compareVersions(c.version, from) > 0) total += c.patchSizeMB;
  }
  return Math.max(total, 50);
}
