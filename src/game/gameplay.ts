import * as THREE from 'three';
import { POIS, Poi, PoiType, POI_META } from './pois';
import { Interior, InteriorPoint, InteriorKind, brokenGlass } from './interiors';
import { WEAPONS, WeaponId, weaponById } from './weapons';
import { CAR_SPECS } from './vehicles';
import type { Outfit } from './character';
import { MISSIONS, Mission, Step, Line, missionMarkerPos, cityById } from './missions';
import { groundHeight, terrainHeight, WATER_LEVEL, insideCity } from './terrain';
import { iconTexture } from './textures';
import { CarType } from './vehicles';
import { clamp, lerp } from './noise';
import { LIVE } from '../live/live';

/** What the gameplay layer needs from the engine */
export interface GameHost {
  scene: THREE.Scene;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  carLength: number;
  carMaxSpeed: number;
  setSpeed(v: number): void;
  collide(pos: THREE.Vector3, yaw: number, length: number, width: number): boolean;
  makeTrafficCar(type: CarType, color: number): THREE.Group;
  isNight(): boolean;
  // 1.5.1
  mode: 'car' | 'foot' | 'heli';
  interior: Interior | null;
  aiming: boolean;
  carStolen: boolean;
  carType: CarType;
  heliAvailable: boolean; // helicopter parked on the roof and not yet taken
  enterInterior(kind: InteriorKind): void;
  exitInterior(): void;
  goToRoof(): void;
  openShop(kind: PoiType): void;
  nearHeli(): boolean;
  takeHeli(): void;
  sellVehicle(): { name: string; value: number } | null;
  setOutfit(o: Partial<Outfit>): void;
  setWeapon(id: WeaponId): void;
  facing(): { fx: number; fz: number };
}

export interface CutsceneHud {
  who: string;
  text: string;
  shown: number; // chars visible
}

export interface MinigameHud {
  kind: 'vault' | 'register';
  key: string;
  keyTime: number; // 0..1 remaining fraction
  progress: number; // 0..1
  seq: number;
  seqTotal: number;
  alarm: boolean;
}

export interface GameplayHud {
  cash: number;
  wanted: number;
  evading: boolean;
  missionTitle: string;
  objective: string;
  objectiveDist: number;
  timer: number; // seconds left, -1 if none
  prompt: string;
  notice: string;
  noticeKind: 'info' | 'cash' | 'fail' | 'success';
  cutscene: CutsceneHud | null;
  minigame: MinigameHud | null;
  bustedIn: number; // seconds until busted, -1 if not
  missionsDone: number;
  missionsTotal: number;
  weapon: WeaponId;
  weapons: WeaponId[];
  ownedCars: CarType[];
  outfit: Outfit;
  interior: string; // '' or name of the building you are in
  aimTarget: string; // label of what you are aiming at
}

export const CAR_PRICES: Record<CarType, number> = { sports: 95000, sedan: 18000, suv: 45000, muscle: 60000, pickup: 25000, police: 0, taxi: 0 };
export const OUTFITS: { id: string; name: string; price: number; shirt: number; pants: number }[] = [
  { id: 'street', name: 'Street', price: 0, shirt: 0x2b3a67, pants: 0x1d1d22 },
  { id: 'white', name: 'White tee', price: 150, shirt: 0xf5f5f5, pants: 0x2f3b52 },
  { id: 'red', name: 'Red jacket', price: 400, shirt: 0xb91c1c, pants: 0x111111 },
  { id: 'suit', name: 'Black suit', price: 1200, shirt: 0x111111, pants: 0x111111 },
  { id: 'hawaii', name: 'Vice shirt', price: 600, shirt: 0xf472b6, pants: 0xfef3c7 },
  { id: 'camo', name: 'Camo', price: 800, shirt: 0x4d7c0f, pants: 0x365314 },
  { id: 'gold', name: 'Gold tracksuit', price: 5000, shirt: 0xfacc15, pants: 0xca8a04 },
  { id: 'cowboy', name: 'Frontier', price: 700, shirt: 0x92400e, pants: 0x4a3728 },
];

interface Marker {
  group: THREE.Group;
  ring: THREE.Mesh;
  sprite: THREE.Sprite;
  beam?: THREE.Mesh;
  x: number;
  z: number;
  y: number;
}

interface Cop {
  group: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  stuck: number;
  hp: number;
  wheels: THREE.Object3D[];
  red?: THREE.MeshStandardMaterial;
  blue?: THREE.MeshStandardMaterial;
}

interface Shot {
  focus: () => THREE.Vector3;
  r: number;
  h: number;
  a0: number;
  a1: number;
}

interface Cutscene {
  lines: Line[];
  shots: Shot[];
  lineDur: number[];
  total: number;
  t: number;
  onEnd: () => void;
}

interface Minigame {
  kind: 'vault' | 'register';
  poi: Poi;
  purpose?: 'vault' | 'heli' | 'legacy';
  seq: string[];
  idx: number;
  keyTimer: number;
  keyMax: number;
  progress: number;
  alarm: boolean;
}

const SAVE_KEY = 'vi_unified_save_v1';
const KEY_LABELS: Record<string, string> = { w: 'W', a: 'A', s: 'S', d: 'D', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' };

export class Gameplay {
  host: GameHost;
  cash = 0;
  wanted = 0;
  wantedTimer = 0;
  lastTake = 0;
  cops: Cop[] = [];
  bustTimer = 0;
  evading = false;

  poiMarkers = new Map<string, Marker>();
  robbedAt = new Map<string, number>();
  missionMarker: Marker;
  objectiveMarker: Marker;
  time = 0;

  missionIndex = 0;
  mission: Mission | null = null;
  stepIndex = 0;
  stepTimer = -1;
  targetPoi: Poi | null = null;
  targetPos: { x: number; z: number } | null = null;

  cutscene: Cutscene | null = null;
  minigame: Minigame | null = null;
  notice = '';
  noticeKind: GameplayHud['noticeKind'] = 'info';
  noticeT = 0;
  prompt = '';
  pendingKeys: string[] = [];
  interactLock = 0;
  camPos = new THREE.Vector3();
  camLook = new THREE.Vector3();

  liveGrant = 0;
  // 1.5.1
  weapons: WeaponId[] = ['fists', 'pistol'];
  weapon: WeaponId = 'pistol';
  ownedCars: CarType[] = ['sports'];
  outfit: Outfit = { shirt: 0x2b3a67, pants: 0x1d1d22, skin: 0xd9a981 };
  currentPoi: Poi | null = null; // building we are inside
  heist: { taken: number; alarm: boolean; calm: boolean; tellerDone: boolean; vaultOpen: boolean; smashed: number; alarmTimer: number } | null = null;
  heliHacked = false;
  aimTarget: InteriorPoint | null = null;

  constructor(host: GameHost) {
    this.host = host;
    this.load();
    this.applyLiveGrant();
    setTimeout(() => {
      this.host.setWeapon(this.weapon);
      this.host.setOutfit(this.outfit);
    }, 0);
    for (const p of POIS) {
      const m = this.makeMarker(POI_META[p.type].icon, POI_META[p.type].color, false);
      this.placeMarker(m, p.x, p.z);
      this.poiMarkers.set(p.id, m);
    }
    this.missionMarker = this.makeMarker('!', '#f2c94c', true);
    this.objectiveMarker = this.makeMarker('●', '#f2994a', true);
    this.objectiveMarker.group.visible = false;
    this.refreshMissionMarker();
  }

  // ------------------------------------------------------------------ markers
  private makeMarker(icon: string, color: string, beam: boolean): Marker {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.4, 0.22, 8, 36),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.35;
    group.add(ring);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTexture(icon, color), transparent: true, depthWrite: false }));
    sprite.scale.set(3.2, 3.2, 1);
    sprite.position.y = 5;
    group.add(sprite);
    let beamMesh: THREE.Mesh | undefined;
    if (beam) {
      beamMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 1.8, 60, 12, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
      );
      beamMesh.position.y = 30;
      group.add(beamMesh);
    }
    this.host.scene.add(group);
    return { group, ring, sprite, beam: beamMesh, x: 0, z: 0, y: 0 };
  }

  private placeMarker(m: Marker, x: number, z: number) {
    m.x = x;
    m.z = z;
    m.y = groundHeight(x, z).h;
    m.group.position.set(x, m.y, z);
  }

  private refreshMissionMarker() {
    const m = MISSIONS[this.missionIndex];
    if (!m || this.mission) {
      this.missionMarker.group.visible = false;
      return;
    }
    const p = missionMarkerPos(m);
    this.placeMarker(this.missionMarker, p.x, p.z);
    this.missionMarker.group.visible = true;
  }

  // ------------------------------------------------------------------ persistence
  /** Admin-granted starting cash: granted once per live patch sequence */
  applyLiveGrant() {
    const grant = LIVE.patch.tuning.startingCash;
    if (grant > 0 && this.liveGrant !== LIVE.seq) {
      this.cash += grant;
      this.liveGrant = LIVE.seq;
      this.save();
      this.setNotice(`Admin bonus: +$${grant.toLocaleString()}`, 'cash', 5);
    }
  }

  private load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        this.cash = d.cash ?? 0;
        this.missionIndex = clamp(d.missionIndex ?? 0, 0, MISSIONS.length);
        this.liveGrant = d.liveGrant ?? 0;
        if (Array.isArray(d.weapons)) this.weapons = d.weapons;
        if (d.weapon) this.weapon = d.weapon;
        if (Array.isArray(d.ownedCars)) this.ownedCars = d.ownedCars;
        if (d.outfit) this.outfit = { ...this.outfit, ...d.outfit };
      }
    } catch {
      /* ignore */
    }
  }
  private save() {
    try {
      localStorage.setItem(
        SAVE_KEY,
        JSON.stringify({ cash: this.cash, missionIndex: this.missionIndex, liveGrant: this.liveGrant, weapons: this.weapons, weapon: this.weapon, ownedCars: this.ownedCars, outfit: this.outfit }),
      );
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------ input
  get inputLocked() {
    return !!this.cutscene || !!this.minigame;
  }

  onKeyDown(k: string) {
    if (this.cutscene) {
      if (k === 'enter' || k === 'e' || k === 'escape') this.endCutscene();
      return;
    }
    if (this.minigame) {
      this.pendingKeys.push(k);
      return;
    }
    if (k === 'e' && this.interactLock <= 0) this.interact();
  }

  notify(text: string, kind: GameplayHud['noticeKind'] = 'info', dur = 4) {
    this.setNotice(text, kind, dur);
  }

  private setNotice(text: string, kind: GameplayHud['noticeKind'] = 'info', dur = 4) {
    this.notice = text;
    this.noticeKind = kind;
    this.noticeT = dur;
  }

  // ------------------------------------------------------------------ interaction
  private nearestPoi(maxDist: number): Poi | null {
    let best: Poi | null = null;
    let bd = maxDist * maxDist;
    for (const p of POIS) {
      const dx = p.x - this.host.pos.x;
      const dz = p.z - this.host.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) {
        bd = d2;
        best = p;
      }
    }
    return best;
  }

  private nearMissionMarker() {
    if (!this.missionMarker.group.visible) return false;
    const dx = this.missionMarker.x - this.host.pos.x;
    const dz = this.missionMarker.z - this.host.pos.z;
    return dx * dx + dz * dz < 10 * 10;
  }

  private interact() {
    if (Math.abs(this.host.speed) > 4) return;
    // inside a building: interior points
    if (this.host.interior) {
      this.interiorInteract();
      return;
    }
    // on the tower roof next to the helicopter
    if (this.host.nearHeli()) {
      if (this.heliHacked) {
        this.host.takeHeli();
        return;
      }
      this.playCutscene(
        [
          { who: 'You', text: 'There she is. Corporate helicopter, keys in the ignition... almost.' },
          { who: 'You', text: 'Let me bypass the flight computer.' },
        ],
        this.carShots(),
        () => {
          this.minigame = { kind: 'vault', poi: POIS[0], seq: this.randomSeq(6), idx: 0, keyTimer: 0, keyMax: 1.8, progress: 0, alarm: false, purpose: 'heli' };
          this.pendingKeys = [];
          this.setNotice('Hack the helicopter: press the keys in time!', 'info', 3);
        },
      );
      return;
    }
    if (this.nearMissionMarker()) {
      if (!LIVE.patch.features.missions) {
        this.setNotice('Missions are currently disabled by the administrators.', 'info', 3);
        return;
      }
      this.startMission(MISSIONS[this.missionIndex]);
      return;
    }
    const poi = this.nearestPoi(11);
    if (!poi) return;
    switch (poi.type) {
      case 'carshop':
      case 'clothes':
      case 'gunshop':
        this.host.openShop(poi.type);
        return;
      case 'pawn': {
        if (this.host.mode === 'foot') {
          this.setNotice('Drive a stolen car (or land the helicopter) here to sell it.', 'info', 4);
          return;
        }
        const r = this.host.sellVehicle();
        if (!r) {
          this.setNotice('They only buy stolen vehicles here. Your own car is not for sale.', 'info', 4);
          return;
        }
        this.cash += r.value;
        this.save();
        this.setNotice(`Sold ${r.name} for $${r.value.toLocaleString()}`, 'cash', 5);
        return;
      }
      case 'tower':
        if (this.host.mode !== 'foot') {
          this.setNotice('Get out of the vehicle (F) and walk into the lobby.', 'info', 3);
          return;
        }
        this.currentPoi = poi;
        this.host.enterInterior('lobby');
        return;
      case 'bank':
      case 'shop':
      case 'jewelry': {
        if (!LIVE.patch.features.robberies) {
          this.setNotice('Robberies are currently disabled by the administrators.', 'info', 3);
          return;
        }
        const since = this.time - (this.robbedAt.get(poi.id) ?? -1e9);
        if (since < 150) {
          this.setNotice(`${poi.name} was robbed recently. Come back later.`, 'info', 3);
          return;
        }
        if (this.host.mode !== 'foot') {
          this.setNotice('Get out of the vehicle (F) and walk inside.', 'info', 3);
          return;
        }
        this.currentPoi = poi;
        this.heist = { taken: 0, alarm: false, calm: false, tellerDone: false, vaultOpen: false, smashed: 0, alarmTimer: -1 };
        this.host.enterInterior(poi.type === 'bank' ? 'bank' : poi.type === 'shop' ? 'shop' : 'jewelry');
        return;
      }
    }
  }

  private randomSeq(n: number) {
    const keys = ['w', 'a', 's', 'd'];
    const seq: string[] = [];
    for (let i = 0; i < n; i++) seq.push(keys[Math.floor(Math.random() * 4)]);
    return seq;
  }

  /** nearest interior point in front of the player */
  private nearestPoint(maxDist: number, requireFacing = false): InteriorPoint | null {
    const it = this.host.interior;
    if (!it) return null;
    const { fx, fz } = this.host.facing();
    let best: InteriorPoint | null = null;
    let bd = maxDist * maxDist;
    for (const pt of it.points) {
      const dx = pt.x - this.host.pos.x;
      const dz = pt.z - this.host.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > bd) continue;
      if (requireFacing) {
        const d = Math.sqrt(d2) || 1;
        if ((dx / d) * fx + (dz / d) * fz < 0.6) continue;
      }
      bd = d2;
      best = pt;
    }
    return best;
  }

  private interiorInteract() {
    const it = this.host.interior!;
    const pt = this.nearestPoint(2.6);
    if (!pt) return;
    const poi = this.currentPoi;
    const h = this.heist;
    switch (pt.kind) {
      case 'exit':
        this.leaveBuilding();
        return;
      case 'elevator':
        this.host.goToRoof();
        return;
      case 'teller':
        if (!this.host.aiming) {
          this.setNotice('Hold Q (or right mouse) to aim your weapon at the teller first.', 'info', 3);
          return;
        }
        if (this.weapon === 'fists') {
          this.setNotice('You need a gun to intimidate anyone. Equip one (2–6).', 'info', 3);
          return;
        }
        if (!h || h.tellerDone) return;
        h.tellerDone = true;
        pt.done = true;
        this.setNotice('Teller: "P-please don\'t shoot!" — Now hack the vault.', 'info', 4);
        return;
      case 'vault':
        if (!h || pt.done) return;
        if (!h.tellerDone) {
          this.setNotice('Deal with the teller first (aim at them and press E).', 'info', 3);
          return;
        }
        this.minigame = { kind: 'vault', poi: poi!, seq: this.randomSeq(7), idx: 0, keyTimer: 0, keyMax: 1.7, progress: 0, alarm: false, purpose: 'vault' };
        this.pendingKeys = [];
        this.setNotice('Hack the vault: press the keys in time!', 'info', 3);
        return;
      case 'cash': {
        if (!h || pt.done) return;
        if (!h.vaultOpen) {
          this.setNotice('The vault is still locked.', 'info', 2);
          return;
        }
        pt.done = true;
        if (pt.mesh) pt.mesh.visible = false;
        const part = Math.round(lerp(poi!.minCash, poi!.maxCash, Math.random()) / 3);
        h.taken += part;
        this.setNotice(`+$${part.toLocaleString()} grabbed`, 'cash', 2);
        if (it.points.filter((q) => q.kind === 'cash' && !q.done).length === 0) this.setNotice('That\'s all of it — get out and lose the cops!', 'success', 4);
        return;
      }
      case 'register': {
        if (!h || pt.done) return;
        if (!this.host.aiming) {
          this.setNotice('Hold Q (or right mouse) to aim at the register.', 'info', 3);
          return;
        }
        if (this.weapon === 'fists') {
          this.setNotice('You need a gun for this. Equip one (2–6).', 'info', 3);
          return;
        }
        pt.done = true;
        h.calm = true;
        if (it.kind === 'shop') {
          const take = Math.round(lerp(poi!.minCash, poi!.maxCash, Math.random()));
          h.taken += take;
          this.setNotice(`Clerk empties the register: +$${take.toLocaleString()}. Leave before the cops arrive!`, 'cash', 4);
        } else {
          this.setNotice('Clerk: "Okay! Okay! I won\'t touch the alarm!" — Smash the cases.', 'info', 4);
          h.alarmTimer = -1;
        }
        return;
      }
      case 'case':
        this.smashCase(pt);
        return;
    }
  }

  private smashCase(pt: InteriorPoint) {
    const h = this.heist;
    if (!h || pt.done || !this.currentPoi) return;
    pt.done = true;
    if (pt.mesh) (pt.mesh as THREE.Mesh).material = brokenGlass;
    if (pt.extra) pt.extra.visible = false;
    h.smashed++;
    const part = Math.round(lerp(this.currentPoi.minCash, this.currentPoi.maxCash, Math.random()) / 4);
    h.taken += part;
    this.setNotice(`+$${part.toLocaleString()} in jewelry`, 'cash', 2);
    if (!h.calm && h.alarmTimer < 0) {
      h.alarmTimer = 6;
      this.setNotice('The clerk is reaching for the alarm — aim at the register!', 'fail', 4);
    }
  }

  /** leave the interior and apply consequences */
  private leaveBuilding() {
    const it = this.host.interior!;
    const poi = this.currentPoi;
    const h = this.heist;
    this.host.exitInterior();
    it.reset();
    if (h && poi && h.taken > 0) {
      const take = Math.round(h.taken * LIVE.patch.tuning.payoutMult);
      this.cash += take;
      this.lastTake = take;
      this.robbedAt.set(poi.id, this.time);
      this.save();
      const base = poi.type === 'bank' ? 3 : poi.type === 'jewelry' ? 2 : 1;
      const stars = base + (h.alarm ? 1 : 0);
      this.setNotice(`Robbery complete: +$${take.toLocaleString()} — lose the cops!`, 'cash', 5);
      this.raiseWanted(stars);
      const step = this.currentStep();
      if (step && step.type === 'rob' && poi.type === step.poiType && poi.cityId === step.cityId) this.advanceStep();
    } else if (h && poi) {
      this.setNotice('You left empty-handed.', 'info', 3);
    }
    this.heist = null;
    this.currentPoi = null;
  }

  /** bullets fired by the player (from the game) */
  onShot(origin: THREE.Vector3, dir: THREE.Vector3, damage: number, range: number): number {
    let hitDist = range;
    // glass cases inside the jewelry store
    const it = this.host.interior;
    if (it) {
      for (const pt of it.points) {
        if (pt.kind !== 'case' || pt.done) continue;
        const d = rayPointDist(origin, dir, pt.x, pt.y + 1.2, pt.z - 1.4);
        if (d.perp < 1.2 && d.along > 0 && d.along < range) {
          this.smashCase(pt);
          hitDist = Math.min(hitDist, d.along);
        }
      }
      return hitDist;
    }
    // police
    for (const c of [...this.cops]) {
      const d = rayPointDist(origin, dir, c.pos.x, c.pos.y + 0.8, c.pos.z);
      if (d.perp < 2.2 && d.along > 0 && d.along < range) {
        c.hp -= damage;
        hitDist = Math.min(hitDist, d.along);
        if (this.wanted === 0) this.raiseWanted(1);
        if (c.hp <= 0) {
          this.host.scene.remove(c.group);
          this.cops.splice(this.cops.indexOf(c), 1);
          this.wanted = Math.min(5, this.wanted + 1);
          this.wantedTimer = 0;
          this.setNotice('Police unit down — wanted level increased!', 'fail', 3);
        }
      }
    }
    return hitDist;
  }

  // ------------------------------------------------------------------ shops
  equipWeapon(slot: number) {
    const id = WEAPONS[slot - 1]?.id;
    if (!id) return;
    if (!this.weapons.includes(id)) {
      this.setNotice(`${weaponById(id).name} — buy it at Ammu-Nation (gun shop)`, 'info', 3);
      return;
    }
    this.weapon = id;
    this.host.setWeapon(id);
    this.save();
  }
  buyWeapon(id: WeaponId): string {
    const w = weaponById(id);
    if (this.weapons.includes(id)) {
      this.weapon = id;
      this.host.setWeapon(id);
      this.save();
      return 'Equipped';
    }
    if (this.cash < w.price) return 'Not enough cash';
    this.cash -= w.price;
    this.weapons.push(id);
    this.weapon = id;
    this.host.setWeapon(id);
    this.save();
    this.setNotice(`Bought ${w.name}`, 'success', 3);
    return 'Bought';
  }
  buyCar(type: CarType): string {
    if (this.ownedCars.includes(type)) return 'Owned';
    const price = CAR_PRICES[type];
    if (price <= 0) return 'Not for sale';
    if (this.cash < price) return 'Not enough cash';
    this.cash -= price;
    this.ownedCars.push(type);
    this.save();
    this.setNotice(`Bought ${CAR_SPECS[type].name} for $${price.toLocaleString()}`, 'success', 4);
    return 'Bought';
  }
  buyOutfit(id: string): string {
    const o = OUTFITS.find((x) => x.id === id);
    if (!o) return '';
    if (o.price > 0 && this.cash < o.price) return 'Not enough cash';
    if (o.price > 0) this.cash -= o.price;
    this.outfit = { ...this.outfit, shirt: o.shirt, pants: o.pants };
    this.host.setOutfit(this.outfit);
    this.save();
    this.setNotice(`Wearing: ${o.name}`, 'success', 3);
    return 'Equipped';
  }

  // ------------------------------------------------------------------ cutscenes
  private playCutscene(lines: Line[], shots: Shot[], onEnd: () => void) {
    const lineDur = lines.map((l) => Math.max(2.8, 1.2 + l.text.length * 0.05));
    const total = lineDur.reduce((a, b) => a + b, 0);
    this.cutscene = { lines, shots, lineDur, total, t: 0, onEnd };
    this.host.setSpeed(0);
  }

  private endCutscene() {
    const cs = this.cutscene;
    if (!cs) return;
    this.cutscene = null;
    cs.onEnd();
  }

  /** Current cutscene camera, or null */
  cameraOverride(): { pos: THREE.Vector3; look: THREE.Vector3 } | null {
    const cs = this.cutscene;
    if (!cs) return null;
    const shotLen = cs.total / cs.shots.length;
    const si = Math.min(cs.shots.length - 1, Math.floor(cs.t / shotLen));
    const shot = cs.shots[si];
    const ft = clamp((cs.t - si * shotLen) / shotLen, 0, 1);
    const a = lerp(shot.a0, shot.a1, ft);
    const f = shot.focus();
    const r = shot.r * (1 - ft * 0.12);
    this.camPos.set(f.x + Math.cos(a) * r, f.y + shot.h, f.z + Math.sin(a) * r);
    const gh = groundHeight(this.camPos.x, this.camPos.z).h;
    if (this.camPos.y < gh + 1.5) this.camPos.y = gh + 1.5;
    this.camLook.set(f.x, f.y + 1.6, f.z);
    return { pos: this.camPos, look: this.camLook };
  }

  private cutsceneHud(): CutsceneHud | null {
    const cs = this.cutscene;
    if (!cs) return null;
    let acc = 0;
    for (let i = 0; i < cs.lines.length; i++) {
      if (cs.t < acc + cs.lineDur[i]) {
        const lt = cs.t - acc;
        const shown = Math.floor(clamp(lt / (cs.lineDur[i] * 0.55), 0, 1) * cs.lines[i].text.length);
        return { who: cs.lines[i].who, text: cs.lines[i].text, shown };
      }
      acc += cs.lineDur[i];
    }
    const last = cs.lines[cs.lines.length - 1];
    return { who: last.who, text: last.text, shown: last.text.length };
  }

  private carShots(): Shot[] {
    const focus = () => this.host.pos;
    const base = this.host.yaw;
    return [
      { focus, r: 7, h: 1.4, a0: base + 0.4, a1: base + 1.2 },
      { focus, r: 5.5, h: 1.0, a0: base + 2.6, a1: base + 3.3 },
      { focus, r: 9, h: 3.5, a0: base + 4.2, a1: base + 5.0 },
    ];
  }

  // ------------------------------------------------------------------ robbery minigames
  private updateMinigame(dt: number) {
    const mg = this.minigame!;
    if (mg.kind === 'vault') {
      mg.keyTimer += dt;
      for (const k of this.pendingKeys) {
        if (!KEY_LABELS[k]) continue;
        const norm = k.startsWith('arrow') ? { arrowup: 'w', arrowleft: 'a', arrowdown: 's', arrowright: 'd' }[k]! : k;
        if (norm === mg.seq[mg.idx]) {
          mg.idx++;
          mg.keyTimer = 0;
          mg.keyMax = Math.max(0.9, mg.keyMax - 0.1);
        } else if (!mg.alarm) {
          mg.alarm = true;
          this.setNotice('Wrong key — the silent alarm was triggered!', 'fail', 3);
        }
      }
      this.pendingKeys = [];
      if (mg.keyTimer > mg.keyMax) {
        mg.keyTimer = 0;
        if (!mg.alarm) {
          mg.alarm = true;
          this.setNotice('Too slow — the alarm went off!', 'fail', 3);
        }
      }
      mg.progress = mg.idx / mg.seq.length;
      if (mg.idx >= mg.seq.length) this.finishRobbery();
    } else {
      for (const k of this.pendingKeys) if (k === 'e') mg.progress += 0.11;
      this.pendingKeys = [];
      mg.progress = clamp(mg.progress - dt * 0.12, 0, 1.2);
      if (mg.progress >= 1) this.finishRobbery();
    }
  }

  private finishRobbery() {
    const mg = this.minigame!;
    this.minigame = null;
    this.interactLock = 1.5;
    if (mg.purpose === 'heli') {
      this.heliHacked = true;
      this.setNotice('Flight computer bypassed — press E to take the helicopter!', 'success', 5);
      return;
    }
    if (mg.purpose === 'vault') {
      const h = this.heist;
      const it = this.host.interior;
      if (h) {
        h.vaultOpen = true;
        if (mg.alarm) h.alarm = true;
      }
      if (it) {
        const v = it.points.find((q) => q.kind === 'vault');
        if (v) {
          v.done = true;
          if (v.mesh) v.mesh.visible = false;
          if (v.extra) v.extra.visible = false;
        }
      }
      this.setNotice(mg.alarm ? 'Vault open — but the alarm is ringing. Grab the cash fast!' : 'Vault open! Grab the cash.', mg.alarm ? 'fail' : 'success', 4);
      return;
    }
  }

  // ------------------------------------------------------------------ police
  /** witnessed crime (hitting / shooting pedestrians) */
  crimeWitnessed(stars: number, text: string) {
    if (!LIVE.patch.features.policeChase) return;
    if (Math.random() < 0.35 && stars < 2) return; // sometimes nobody reports it
    if (this.wanted < stars) {
      this.raiseWanted(stars);
      this.setNotice(`${text} — wanted level ${'★'.repeat(this.wanted)}`, 'fail', 3);
    }
  }

  private copsFor(stars: number) {
    if (!LIVE.patch.features.policeChase) return 0;
    return Math.round([0, 2, 3, 5, 6, 8][stars] * LIVE.patch.tuning.policeMult);
  }

  private raiseWanted(stars: number) {
    this.wanted = clamp(Math.max(this.wanted, stars), 0, 5);
    this.wantedTimer = 0;
    const want = this.copsFor(this.wanted);
    while (this.cops.length < want) this.spawnCop();
  }

  private spawnCop(minR = 90, maxR = 150) {
    const group = this.host.makeTrafficCar('police', 0xffffff);
    group.visible = true;
    const wheels: THREE.Object3D[] = [];
    let red: THREE.MeshStandardMaterial | undefined;
    let blue: THREE.MeshStandardMaterial | undefined;
    group.traverse((o) => {
      if (o.name === 'wheel') wheels.push(o);
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && m.emissive) {
        if (m.emissive.getHex() === 0xff0000) red = m;
        if (m.emissive.getHex() === 0x0040ff) blue = m;
      }
    });
    // find a spawn point around the player on land, outside buildings
    const pos = new THREE.Vector3();
    for (let i = 0; i < 25; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = minR + Math.random() * (maxR - minR);
      pos.set(this.host.pos.x + Math.cos(a) * r, 0, this.host.pos.z + Math.sin(a) * r);
      if (terrainHeight(pos.x, pos.z) < WATER_LEVEL + 1 && !groundHeight(pos.x, pos.z).onBridge) continue;
      if (this.host.collide(pos.clone(), 0, 4.8, 1.9)) continue;
      break;
    }
    pos.y = groundHeight(pos.x, pos.z).h;
    const yaw = Math.atan2(-(this.host.pos.x - pos.x), -(this.host.pos.z - pos.z));
    group.position.copy(pos);
    group.rotation.set(0, yaw, 0);
    this.host.scene.add(group);
    this.cops.push({ group, pos, yaw, speed: 10, stuck: 0, hp: 100, wheels, red, blue });
  }

  private removeCops() {
    for (const c of this.cops) this.host.scene.remove(c.group);
    this.cops = [];
  }

  private updatePolice(dt: number) {
    const hp = this.host.pos;
    let seen = false;
    let closest = Infinity;
    const flash = Math.floor(this.time * 7) % 2 === 0;
    for (const c of this.cops) {
      // target: predicted player position
      const fx = -Math.sin(this.host.yaw);
      const fz = -Math.cos(this.host.yaw);
      const tx = hp.x + fx * this.host.speed * 0.6;
      const tz = hp.z + fz * this.host.speed * 0.6;
      const dx = tx - c.pos.x;
      const dz = tz - c.pos.z;
      const dist = Math.hypot(hp.x - c.pos.x, hp.z - c.pos.z);
      closest = Math.min(closest, dist);
      if (dist < 110) seen = true;
      const desired = Math.atan2(-dx, -dz);
      let dy = desired - c.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      const maxTurn = (2.4 / (1 + Math.abs(c.speed) / 14)) * dt;
      c.yaw += clamp(dy, -maxTurn, maxTurn);
      const inCity = !!insideCity(c.pos.x, c.pos.z);
      const onRoadish = inCity || groundHeight(c.pos.x, c.pos.z).onBridge;
      let target = (28 + this.wanted * 4) * LIVE.patch.tuning.policeSpeedMult * (onRoadish ? 1 : 0.6);
      if (Math.abs(dy) > 1.2) target *= 0.45;
      if (dist < 10) target = Math.max(6, Math.abs(this.host.speed) + 2);
      c.speed += (target - c.speed) * Math.min(1, dt * 1.2);
      const cfx = -Math.sin(c.yaw);
      const cfz = -Math.cos(c.yaw);
      c.pos.x += cfx * c.speed * dt;
      c.pos.z += cfz * c.speed * dt;
      if (this.host.collide(c.pos, c.yaw, 4.8, 1.9)) {
        c.speed *= -0.3;
        c.yaw += (Math.random() - 0.5) * 0.6;
      }
      // water -> respawn
      const th = terrainHeight(c.pos.x, c.pos.z);
      if (th < WATER_LEVEL + 0.3 && !groundHeight(c.pos.x, c.pos.z).onBridge) c.stuck += 5;
      // stuck detection
      if (Math.abs(c.speed) < 3 && dist > 25) c.stuck += dt;
      else c.stuck = Math.max(0, c.stuck - dt);
      if (c.stuck > 4 || dist > 320) {
        // lost you (or stuck): this unit drops out of the chase
        this.host.scene.remove(c.group);
        this.cops.splice(this.cops.indexOf(c), 1);
        continue;
      }
      c.pos.y += (groundHeight(c.pos.x, c.pos.z).h - c.pos.y) * Math.min(1, dt * 10);
      c.group.position.copy(c.pos);
      c.group.rotation.set(0, c.yaw, 0);
      const spin = (c.speed / 0.34) * dt;
      for (const w of c.wheels) w.rotation.x += spin;
      if (c.red) c.red.emissiveIntensity = flash ? 5 : 0.2;
      if (c.blue) c.blue.emissiveIntensity = flash ? 0.2 : 5;
      // ram / push the player
      const pdx = hp.x - c.pos.x;
      const pdz = hp.z - c.pos.z;
      const pd = Math.hypot(pdx, pdz);
      if (pd < 3.6 && pd > 0.01) {
        const push = (3.6 - pd) * 0.6;
        hp.x += (pdx / pd) * push;
        hp.z += (pdz / pd) * push;
        this.host.setSpeed(this.host.speed * (1 - 0.9 * dt));
        c.speed *= 1 - 2 * dt;
      }
    }
    // search: while wanted, units occasionally join the hunt from a distance (never right on top of you)
    if (this.wanted > 0) {
      const want = this.copsFor(this.wanted);
      if (this.cops.length < want && Math.random() < dt * (seen ? 0.6 : 0.12 * this.wanted)) this.spawnCop(150, 220);
    }
    // wanted decay
    if (this.wanted > 0) {
      if (seen) this.wantedTimer = 0;
      else this.wantedTimer += dt;
      this.evading = !seen;
      const need = (8 + this.wanted * 3) / Math.max(0.2, LIVE.patch.tuning.wantedDecayMult);
      if (this.wantedTimer > need) {
        this.wanted--;
        this.wantedTimer = 0;
        if (this.wanted === 0) {
          this.removeCops();
          this.setNotice('You lost the cops.', 'success', 3);
          const step = this.currentStep();
          if (step && step.type === 'escape') this.advanceStep();
        } else {
          while (this.cops.length > this.copsFor(this.wanted)) {
            const c = this.cops.pop()!;
            this.host.scene.remove(c.group);
          }
        }
      }
      // busted check
      if (closest < 7 && Math.abs(this.host.speed) < 3) this.bustTimer += dt;
      else this.bustTimer = Math.max(0, this.bustTimer - dt * 2);
      if (this.bustTimer > 4) this.busted();
    } else {
      this.evading = false;
      this.bustTimer = 0;
    }
  }

  private busted() {
    this.bustTimer = 0;
    const lost = Math.min(this.cash, this.lastTake);
    this.cash -= lost;
    this.lastTake = 0;
    this.wanted = 0;
    this.removeCops();
    this.save();
    this.setNotice(`BUSTED — you lost $${lost.toLocaleString()}`, 'fail', 5);
    if (this.mission) this.failMission('Busted');
    this.host.setSpeed(0);
  }

  // ------------------------------------------------------------------ missions
  private currentStep(): Step | null {
    if (!this.mission) return null;
    return this.mission.steps[this.stepIndex] ?? null;
  }

  private startMission(m: Mission) {
    if (!m) return;
    this.mission = m;
    this.stepIndex = -1;
    this.missionMarker.group.visible = false;
    this.playCutscene(m.intro, this.carShots(), () => {
      this.setNotice(`Mission started: ${m.title}`, 'info', 4);
      this.advanceStep();
    });
  }

  private advanceStep() {
    if (!this.mission) return;
    this.stepIndex++;
    this.stepTimer = -1;
    this.targetPoi = null;
    this.targetPos = null;
    this.objectiveMarker.group.visible = false;
    const step = this.currentStep();
    if (!step) {
      this.completeMission();
      return;
    }
    if (step.type === 'goto') {
      const c = cityById(step.cityId);
      const p = missionMarkerPos({ ...MISSIONS[0], startCityId: c.id });
      this.targetPos = p;
      this.placeMarker(this.objectiveMarker, p.x, p.z);
      this.objectiveMarker.group.visible = true;
      if (step.timeLimit) this.stepTimer = step.timeLimit;
    } else if (step.type === 'rob') {
      const candidates = POIS.filter((p) => p.type === step.poiType && p.cityId === step.cityId);
      let best: Poi | null = null;
      let bd = Infinity;
      for (const p of candidates) {
        const d = Math.hypot(p.x - this.host.pos.x, p.z - this.host.pos.z);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      if (best) {
        this.targetPoi = best;
        this.placeMarker(this.objectiveMarker, best.x, best.z);
        this.objectiveMarker.group.visible = true;
      }
    } else if (step.type === 'escape') {
      if (this.wanted === 0) this.advanceStep();
    }
  }

  private failMission(reason: string) {
    if (!this.mission) return;
    this.setNotice(`Mission failed — ${reason}`, 'fail', 5);
    this.mission = null;
    this.stepIndex = 0;
    this.stepTimer = -1;
    this.targetPoi = null;
    this.targetPos = null;
    this.objectiveMarker.group.visible = false;
    this.refreshMissionMarker();
  }

  private completeMission() {
    const m = this.mission!;
    this.playCutscene(m.outro, this.carShots(), () => {
      const reward = Math.round(m.reward * LIVE.patch.tuning.rewardMult);
      this.cash += reward;
      this.missionIndex = Math.min(MISSIONS.length, this.missionIndex + 1);
      this.mission = null;
      this.save();
      this.setNotice(`Mission passed: ${m.title}  +$${reward.toLocaleString()}`, 'success', 6);
      this.refreshMissionMarker();
      if (this.missionIndex >= MISSIONS.length) this.setNotice('All missions complete! Free roam: rob any bank or store.', 'success', 8);
    });
  }

  private updateMission(dt: number) {
    const step = this.currentStep();
    if (!step) return;
    if (step.type === 'goto' && this.targetPos) {
      if (this.stepTimer > 0) {
        this.stepTimer -= dt;
        if (this.stepTimer <= 0) {
          this.failMission('out of time');
          return;
        }
      }
      const d = Math.hypot(this.targetPos.x - this.host.pos.x, this.targetPos.z - this.host.pos.z);
      if (d < (step.radius ?? 20)) this.advanceStep();
    } else if (step.type === 'escape') {
      if (this.wanted === 0) this.advanceStep();
    }
  }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    this.time += dt;
    if (this.noticeT > 0) this.noticeT -= dt;
    if (this.interactLock > 0) this.interactLock -= dt;
    // marker animation
    const bob = Math.sin(this.time * 2.5) * 0.4;
    const animate = (m: Marker, dim: boolean) => {
      if (!m.group.visible) return;
      m.sprite.position.y = 5 + bob;
      m.ring.rotation.z += dt * 0.8;
      (m.ring.material as THREE.MeshBasicMaterial).opacity = dim ? 0.25 : 0.75 + Math.sin(this.time * 4) * 0.2;
      (m.sprite.material as THREE.SpriteMaterial).opacity = dim ? 0.35 : 1;
    };
    for (const p of POIS) {
      const m = this.poiMarkers.get(p.id)!;
      const d2 = (p.x - this.host.pos.x) ** 2 + (p.z - this.host.pos.z) ** 2;
      m.group.visible = d2 < 700 * 700;
      animate(m, this.time - (this.robbedAt.get(p.id) ?? -1e9) < 150);
    }
    animate(this.missionMarker, false);
    animate(this.objectiveMarker, false);

    if (this.cutscene) {
      this.cutscene.t += dt;
      if (this.cutscene.t >= this.cutscene.total + 0.6) this.endCutscene();
      this.prompt = 'Press ENTER to skip';
      return;
    }
    if (this.minigame) {
      this.updateMinigame(dt);
      this.prompt = '';
      return;
    }
    this.pendingKeys = [];
    if (this.host.interior) {
      // inside: police wait outside; handle jewelry alarm countdown and prompts
      const h = this.heist;
      if (h && h.alarmTimer > 0) {
        h.alarmTimer -= dt;
        if (h.alarmTimer <= 0 && !h.calm) {
          h.alarm = true;
          h.alarmTimer = -1;
          this.setNotice('The clerk hit the alarm! Police are on their way.', 'fail', 4);
        }
      }
      const pt = this.nearestPoint(2.6);
      this.aimTarget = this.host.aiming ? this.nearestPoint(6, true) : null;
      this.prompt = '';
      if (pt && !pt.done) {
        if (pt.kind === 'teller' || pt.kind === 'register') this.prompt = this.host.aiming ? `Press E — ${pt.label}` : `${pt.label}: hold Q / right mouse to aim, then press E`;
        else if (pt.kind === 'cash') this.prompt = h?.vaultOpen ? 'Press E to grab the cash' : 'Vault locked — hack it first';
        else if (pt.kind === 'vault') this.prompt = h?.tellerDone ? 'Press E to hack the vault' : 'Deal with the teller first';
        else if (pt.kind === 'case') this.prompt = 'Press E to smash the case (or shoot it)';
        else if (pt.kind === 'exit') this.prompt = h && h.taken > 0 ? 'Press E to leave with the loot' : 'Press E to leave';
        else this.prompt = `Press E — ${pt.label}`;
      }
      this.updateMission(dt);
      return;
    }
    this.aimTarget = null;
    this.updatePolice(dt);
    this.updateMission(dt);

    // prompts
    this.prompt = '';
    if (this.host.nearHeli()) {
      this.prompt = this.heliHacked ? 'Press E to take the helicopter' : 'Press E to hack the helicopter';
    } else if (Math.abs(this.host.speed) < 4) {
      if (this.nearMissionMarker()) {
        const m = MISSIONS[this.missionIndex];
        this.prompt = `Press E to start mission "${m.title}"`;
      } else {
        const poi = this.nearestPoi(11);
        if (poi) {
          const since = this.time - (this.robbedAt.get(poi.id) ?? -1e9);
          if (poi.type === 'bank' || poi.type === 'shop' || poi.type === 'jewelry') this.prompt = since < 150 ? `${poi.name} — recently robbed (${Math.ceil(150 - since)}s)` : this.host.mode === 'foot' ? `Press E to enter ${poi.name}` : `${poi.name}: get out (F) and walk in to rob it`;
          else if (poi.type === 'tower') this.prompt = this.host.mode === 'foot' ? `Press E to enter ${poi.name} lobby` : `${poi.name}: get out (F) to enter`;
          else if (poi.type === 'pawn') this.prompt = this.host.mode === 'foot' ? 'Car pawn shop — bring a stolen vehicle to sell' : 'Press E to sell this vehicle';
          else this.prompt = `Press E to open ${POI_META[poi.type].label}`;
        }
      }
    } else if (this.nearestPoi(14) || this.nearMissionMarker()) {
      this.prompt = 'Stop the car to interact';
    }
  }

  hud(): GameplayHud {
    const step = this.currentStep();
    let dist = -1;
    if (this.objectiveMarker.group.visible) dist = Math.hypot(this.objectiveMarker.x - this.host.pos.x, this.objectiveMarker.z - this.host.pos.z);
    else if (this.missionMarker.group.visible) dist = Math.hypot(this.missionMarker.x - this.host.pos.x, this.missionMarker.z - this.host.pos.z);
    const mg = this.minigame;
    return {
      cash: this.cash,
      wanted: this.wanted,
      evading: this.evading,
      missionTitle: this.mission ? this.mission.title : this.missionIndex < MISSIONS.length ? `Next: ${MISSIONS[this.missionIndex].title}` : 'Free roam',
      objective: step
        ? step.type === 'escape' && this.wanted === 0
          ? 'Escaped'
          : step.label
        : this.missionIndex < MISSIONS.length
          ? `Go to the yellow marker in ${cityById(MISSIONS[this.missionIndex].startCityId).name}`
          : 'Rob banks ($) and stores (cart) anywhere on the map',
      objectiveDist: dist,
      timer: this.stepTimer,
      prompt: this.prompt,
      notice: this.noticeT > 0 ? this.notice : '',
      noticeKind: this.noticeKind,
      cutscene: this.cutsceneHud(),
      minigame: mg
        ? {
            kind: mg.kind,
            key: mg.kind === 'vault' ? KEY_LABELS[mg.seq[mg.idx]] ?? '' : 'E',
            keyTime: mg.kind === 'vault' ? 1 - mg.keyTimer / mg.keyMax : 1,
            progress: clamp(mg.progress, 0, 1),
            seq: mg.idx,
            seqTotal: mg.seq.length,
            alarm: mg.alarm,
          }
        : null,
      bustedIn: this.bustTimer > 0.3 ? Math.max(0, 4 - this.bustTimer) : -1,
      missionsDone: this.missionIndex,
      missionsTotal: MISSIONS.length,
      weapon: this.weapon,
      weapons: this.weapons,
      ownedCars: this.ownedCars,
      outfit: this.outfit,
      interior: this.host.interior ? (this.currentPoi?.name ?? 'Inside') : '',
      aimTarget: this.aimTarget ? this.aimTarget.label : '',
    };
  }

  /** markers for the minimap / full map */
  mapMarkers(): { x: number; z: number; color: string; kind: 'poi' | 'mission' | 'cop' | 'objective'; label?: string }[] {
    const out: ReturnType<Gameplay['mapMarkers']> = [];
    for (const p of POIS) out.push({ x: p.x, z: p.z, color: POI_META[p.type].color, kind: 'poi', label: p.type === 'bank' ? '$' : p.type === 'tower' ? 'H' : '' });
    if (this.missionMarker.group.visible) out.push({ x: this.missionMarker.x, z: this.missionMarker.z, color: '#f2c94c', kind: 'mission' });
    if (this.objectiveMarker.group.visible) out.push({ x: this.objectiveMarker.x, z: this.objectiveMarker.z, color: '#f2994a', kind: 'objective' });
    for (const c of this.cops) out.push({ x: c.pos.x, z: c.pos.z, color: '#ff3b3b', kind: 'cop' });
    return out;
  }
}

function rayPointDist(o: THREE.Vector3, d: THREE.Vector3, x: number, y: number, z: number) {
  const px = x - o.x;
  const py = y - o.y;
  const pz = z - o.z;
  const along = px * d.x + py * d.y + pz * d.z;
  const cx = px - d.x * along;
  const cy = py - d.y * along;
  const cz = pz - d.z * along;
  return { along, perp: Math.sqrt(cx * cx + cy * cy + cz * cz) };
}
