import { CITIES, City } from './terrain';

export interface Line {
  who: string;
  text: string;
}

export type Step =
  | { type: 'goto'; cityId: string; label: string; radius?: number; timeLimit?: number; offset?: [number, number] }
  | { type: 'rob'; poiType: 'bank' | 'shop'; cityId: string; label: string }
  | { type: 'escape'; label: string };

export interface Mission {
  id: string;
  title: string;
  giver: string;
  startCityId: string; // mission marker location (edge of the city)
  intro: Line[];
  steps: Step[];
  outro: Line[];
  reward: number;
}

export const MISSIONS: Mission[] = [
  {
    id: 'm1',
    title: 'Fresh Start',
    giver: 'Marcus',
    startCityId: 'ls',
    intro: [
      { who: 'Marcus', text: 'So you are the new driver everybody keeps talking about.' },
      { who: 'You', text: 'Depends who is asking. You got work or not?' },
      { who: 'Marcus', text: 'Small job first. A 24/7 downtown. Walk in, empty the register, walk out.' },
      { who: 'Marcus', text: 'Cops will come. Lose them. Then we talk about the real money.' },
    ],
    steps: [
      { type: 'rob', poiType: 'shop', cityId: 'ls', label: 'Rob a store in Los Santos' },
      { type: 'escape', label: 'Lose the cops' },
    ],
    outro: [
      { who: 'Marcus', text: 'Clean. Fast. Maybe you are not completely useless.' },
      { who: 'You', text: 'Told you. Now, about that real money...' },
    ],
    reward: 750,
  },
  {
    id: 'm2',
    title: 'Hot Delivery',
    giver: 'Marcus',
    startCityId: 'ls',
    intro: [
      { who: 'Marcus', text: 'Trevor needs a package in Sandy Shores. Yesterday.' },
      { who: 'You', text: 'Sandy Shores? That is desert country.' },
      { who: 'Marcus', text: 'Take the highway north over the mountains. You have three minutes. Do not be late.' },
    ],
    steps: [{ type: 'goto', cityId: 'ss', label: 'Deliver the package to Sandy Shores', timeLimit: 180, radius: 40 }],
    outro: [
      { who: 'Trevor', text: 'Well look at you! Driving like a lunatic. I like it.' },
      { who: 'Trevor', text: 'Marcus says you are ready for a bank. Do not screw it up.' },
    ],
    reward: 1500,
  },
  {
    id: 'm3',
    title: 'Pacific Standard',
    giver: 'Marcus',
    startCityId: 'ls',
    intro: [
      { who: 'Marcus', text: 'Fleeca Bank. Downtown. Vault opens at noon and the guard takes lunch.' },
      { who: 'You', text: 'And the alarm?' },
      { who: 'Marcus', text: 'You crack the vault fast, the alarm is not your problem. You crack it slow... it is.' },
      { who: 'Marcus', text: 'Three stars at least. Have a fast car waiting.' },
    ],
    steps: [
      { type: 'rob', poiType: 'bank', cityId: 'ls', label: 'Rob the Fleeca Bank in Los Santos' },
      { type: 'escape', label: 'Escape the police' },
    ],
    outro: [
      { who: 'Marcus', text: 'That was a hell of a getaway. The crew is impressed.' },
      { who: 'Marcus', text: 'Liberty City has a job for us. Big one. East across the water.' },
    ],
    reward: 5000,
  },
  {
    id: 'm4',
    title: 'Liberty Express',
    giver: 'Niko',
    startCityId: 'lc',
    intro: [
      { who: 'Niko', text: 'Welcome to Liberty City, my friend. Marcus speaks highly of you.' },
      { who: 'You', text: 'He talks too much.' },
      { who: 'Niko', text: 'Bank of Liberty. Narrow streets, lots of police. Very different from the west coast.' },
      { who: 'Niko', text: 'Hit the bank, then get out of the city. Meet me in Valentine, down south.' },
    ],
    steps: [
      { type: 'rob', poiType: 'bank', cityId: 'lc', label: 'Rob the Bank of Liberty' },
      { type: 'escape', label: 'Lose the Liberty City police' },
      { type: 'goto', cityId: 'va', label: 'Meet Niko in Valentine', radius: 45 },
    ],
    outro: [
      { who: 'Niko', text: 'Ha! You made it. The frontier is a strange place, no?' },
      { who: 'Niko', text: 'There is one more job. An old bank in Saint Denis. Arthur will explain.' },
    ],
    reward: 9000,
  },
  {
    id: 'm5',
    title: 'The Frontier Job',
    giver: 'Arthur',
    startCityId: 'sd',
    intro: [
      { who: 'Arthur', text: 'Saint Denis. Never liked this city. Too many people, too many lawmen.' },
      { who: 'You', text: 'Lemoyne National. In and out.' },
      { who: 'Arthur', text: 'The vault is old iron. Takes patience. Then ride west, hard, to Armadillo.' },
      { who: 'Arthur', text: 'The desert will swallow anyone who follows you. One last ride, partner.' },
    ],
    steps: [
      { type: 'rob', poiType: 'bank', cityId: 'sd', label: 'Rob the Lemoyne National Bank' },
      { type: 'escape', label: 'Shake off the lawmen' },
      { type: 'goto', cityId: 'ar', label: 'Ride west to Armadillo', radius: 45 },
    ],
    outro: [
      { who: 'Arthur', text: 'Well, I will be damned. You did it.' },
      { who: 'Arthur', text: 'Whole map is yours now. Every bank, every store. Go make a name for yourself.' },
    ],
    reward: 15000,
  },
];

export function cityById(id: string): City {
  return CITIES.find((c) => c.id === id)!;
}

/** Mission marker position: on the road just south of the city centre block */
export function missionMarkerPos(m: Mission): { x: number; z: number } {
  const c = cityById(m.startCityId);
  const pitch = c.block + c.road;
  const rows = Math.max(2, Math.floor(c.d / pitch));
  const cols = Math.max(2, Math.floor(c.w / pitch));
  const z0 = c.z - (rows * pitch) / 2;
  const x0 = c.x - (cols * pitch) / 2;
  // a horizontal road line near the centre, offset east along it
  const zr = z0 + Math.floor(rows / 2) * pitch;
  const xr = x0 + Math.floor(cols / 2) * pitch + c.block * 0.5 + c.road / 2;
  return { x: xr, z: zr + c.road * 0.25 };
}
