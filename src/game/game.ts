import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildTerrain, buildWater, buildHighways, buildSky, buildLamps } from './world';
import { buildAllCities, AABB, LaneNode, buildLaneGraph } from './buildings';
import { buildVegetation } from './vegetation';
import { buildCar, CarModel, CarType, CAR_COLORS, CAR_SPECS } from './vehicles';
import { groundHeight, terrainHeight, WATER_LEVEL, WORLD_W, WORLD_H, CITIES, insideCity, regionAt, distToHighway, terrainColor, slopeAt, HIGHWAYS } from './terrain';
import { RNG, clamp, lerp } from './noise';
import { Gameplay, GameplayHud, GameHost } from './gameplay';
import { buildCharacter, Character, Outfit } from './character';
import { buildInteriors, Interior, InteriorKind } from './interiors';
import { buildWeaponModel, WeaponId, weaponById } from './weapons';
import { buildHelicopter, HeliModel } from './vehicles';
import { POIS, PoiType } from './pois';
import { Pedestrians, cityBlocks, Block } from './peds';
import { buildStreetProps, StreetProps } from './streetprops';
import { net, PlayerState, RemotePlayer } from '../net/multiplayer';
import { LIVE } from '../live/live';

export interface HudState {
  speed: number; // km/h
  carName: string;
  location: string;
  timeLabel: string;
  camera: string;
  onRoad: boolean;
  fps: number;
  gp: GameplayHud | null;
  mode: 'car' | 'foot' | 'heli';
  nearVehicle: string; // name of a vehicle you can enter (on foot), '' otherwise
  paused: boolean;
  quality: 'high' | 'low';
  aiming: boolean;
  shop: PoiType | null;
  stolen: boolean;
  altitude: number;
}

type TimePreset = 'day' | 'sunset' | 'night';

interface LightingState {
  sunDir: THREE.Vector3;
  sunIntensity: number;
  sunColor: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  skyBottom: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  emissive: number;
  night: number;
}

const PRESETS: Record<TimePreset, LightingState> = {
  day: {
    sunDir: new THREE.Vector3(0.5, 0.9, 0.3).normalize(),
    sunIntensity: 2.6,
    sunColor: new THREE.Color(0xfff4e0),
    hemiSky: new THREE.Color(0x9fc8ff),
    hemiGround: new THREE.Color(0x6a5a40),
    hemiIntensity: 0.9,
    skyTop: new THREE.Color(0x2f6fc0),
    skyHorizon: new THREE.Color(0xbfe0f5),
    skyBottom: new THREE.Color(0x7090b0),
    fogColor: new THREE.Color(0xc7dcec),
    fogDensity: 0.00075,
    emissive: 0.0,
    night: 0,
  },
  sunset: {
    sunDir: new THREE.Vector3(-0.9, 0.18, 0.3).normalize(),
    sunIntensity: 1.8,
    sunColor: new THREE.Color(0xffa85a),
    hemiSky: new THREE.Color(0xd08a70),
    hemiGround: new THREE.Color(0x4a3a30),
    hemiIntensity: 0.6,
    skyTop: new THREE.Color(0x2a3c78),
    skyHorizon: new THREE.Color(0xff9a5c),
    skyBottom: new THREE.Color(0x60506a),
    fogColor: new THREE.Color(0xe3a37a),
    fogDensity: 0.0009,
    emissive: 0.8,
    night: 0.15,
  },
  night: {
    sunDir: new THREE.Vector3(0.2, 0.7, -0.5).normalize(),
    sunIntensity: 0.25,
    sunColor: new THREE.Color(0x8fa8ff),
    hemiSky: new THREE.Color(0x203050),
    hemiGround: new THREE.Color(0x101418),
    hemiIntensity: 0.35,
    skyTop: new THREE.Color(0x02040c),
    skyHorizon: new THREE.Color(0x101c30),
    skyBottom: new THREE.Color(0x05080e),
    fogColor: new THREE.Color(0x0a0f18),
    fogDensity: 0.0011,
    emissive: 1.6,
    night: 1,
  },
};

interface AICar {
  model: CarModel;
  color: number;
  parked?: boolean;
  cur?: number; // current speed (ramps towards the cruise speed)
  lane: LaneNode;
  t: number;
  speed: number;
  pos: THREE.Vector3;
  yaw: number;
}


const CAM_MODES = ['Chase', 'Far', 'Hood', 'Top-down'];

export class Game implements GameHost {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky!: THREE.Mesh;
  fog: THREE.FogExp2;

  // world
  colliders: AABB[] = [];
  grid = new Map<string, AABB[]>();
  lanes: LaneNode[] = [];
  facadeMats: THREE.MeshStandardMaterial[] = [];
  signMats: THREE.MeshStandardMaterial[] = [];
  lampMat!: THREE.MeshStandardMaterial;
  gameplay!: Gameplay;
  protoCache = new Map<string, THREE.Group>();
  water!: THREE.Mesh;

  // player
  car!: CarModel;
  carType: CarType = 'sports';
  carColor = CAR_COLORS[0];
  pos = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  steer = 0;
  pitch = 0;
  roll = 0;
  lastSafe = new THREE.Vector3();
  sinking = 0;
  onRoad = true;
  wheelSpin = 0;

  // ai
  ai: AICar[] = [];

  // 1.5.1: interiors, weapons, helicopter
  interiors!: Record<InteriorKind, Interior>;
  interior: Interior | null = null;
  outside = { pos: new THREE.Vector3(), yaw: 0 };
  aiming = false;
  weapon: WeaponId = 'pistol';
  weaponModel: THREE.Group | null = null;
  fireCooldown = 0;
  tracers: { line: THREE.Line; t: number }[] = [];
  flash!: THREE.PointLight;
  interiorLight!: THREE.PointLight;
  carStolen = false;
  shop: PoiType | null = null;
  heli: HeliModel | null = null;
  heliPos = new THREE.Vector3();
  heliYaw = 0;
  heliVel = new THREE.Vector3();
  heliRotor = 0;
  heliTilt = { pitch: 0, roll: 0 };
  heliHome: { x: number; y: number; z: number } | null = null;
  heliAvailable = false;
  heliRespawnAt = 0;
  onRoof = false;

  // street life (1.6)
  peds!: Pedestrians;
  props!: StreetProps;
  blocks: Block[] = [];
  lightPhase = 0;
  worldTime = 0;

  // on-foot
  mode: 'car' | 'foot' | 'heli' = 'car';
  char!: Character;
  carState = { pos: new THREE.Vector3(), yaw: 0 };
  parked: { group: THREE.Group; type: CarType; color: number; pos: THREE.Vector3; yaw: number; stolen: boolean }[] = [];
  nearVehicle = '';
  paused = false;
  typing = false;

  // multiplayer avatars
  remotes = new Map<string, { car: THREE.Group; wheels: THREE.Object3D[]; type: CarType; color: number; char: Character; tag: THREE.Sprite; name: string }>();
  quality: 'high' | 'low' = 'high';
  autoQualityChecked = false;
  playTime = 0;
  walkSpeed = 0;

  // control
  keys = new Set<string>();
  camMode = 0;
  camPos = new THREE.Vector3();
  camLook = new THREE.Vector3();
  timePreset: TimePreset = 'day';
  cur: LightingState;
  clock = new THREE.Clock();
  running = true;
  frame = 0;
  fpsAcc = 0;
  fpsCount = 0;
  fps = 60;

  // map
  mapCanvas: HTMLCanvasElement;
  onHud: (h: HudState) => void;
  hudTimer = 0;
  raf = 0;

  constructor(container: HTMLElement, onHud: (h: HudState) => void) {
    this.onHud = onHud;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(62, container.clientWidth / container.clientHeight, 0.3, 6000);
    this.fog = new THREE.FogExp2(0xc7dcec, 0.00075);
    this.scene.fog = this.fog;

    this.hemi = new THREE.HemisphereLight(0x9fc8ff, 0x6a5a40, 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -110;
    sc.right = 110;
    sc.top = 110;
    sc.bottom = -110;
    sc.near = 10;
    sc.far = 900;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target);

    this.cur = cloneLighting(PRESETS.day);

    this.mapCanvas = document.createElement('canvas');
    this.mapCanvas.width = 420;
    this.mapCanvas.height = Math.round((420 * WORLD_H) / WORLD_W);

    this.buildWorld();
    this.spawnPlayer('sports', CAR_COLORS[0]);
    this.timePreset = LIVE.patch.world.timeLock ?? LIVE.patch.world.defaultTime;
    this.cur = cloneLighting(PRESETS[this.timePreset]);
    this.blocks = cityBlocks();
    this.spawnTraffic(Math.max(0, Math.min(140, Math.round(LIVE.patch.tuning.traffic * 1.8))));
    this.spawnParked(34);
    this.props = buildStreetProps();
    this.scene.add(this.props.group);
    this.peds = new Pedestrians(170);
    this.scene.add(this.peds.group);
    this.char = buildCharacter();
    this.char.group.visible = false;
    this.scene.add(this.char.group);
    this.interiors = buildInteriors();
    for (const it of Object.values(this.interiors)) this.scene.add(it.group);
    this.flash = new THREE.PointLight(0xffd080, 0, 12, 2);
    this.scene.add(this.flash);
    this.interiorLight = new THREE.PointLight(0xfff2dd, 0, 40, 1.2);
    this.scene.add(this.interiorLight);
    this.setupHeli();
    this.gameplay = new Gameplay(this);
    this.renderMapBase();

    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onBlur);
    const el = this.renderer.domElement;
    el.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    el.addEventListener('contextmenu', this.onContext);
    this.applyLighting(1);
    this.loop();
  }

  // -----------------------------------------------------------------------
  private buildWorld() {
    this.sky = buildSky();
    this.scene.add(this.sky);
    this.scene.add(buildTerrain());
    this.water = buildWater();
    this.scene.add(this.water);
    this.scene.add(buildHighways());

    const city = buildAllCities();
    this.scene.add(city.group);
    this.colliders = city.colliders;
    city.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.name === 'facade') this.facadeMats.push((o as THREE.Mesh).material as THREE.MeshStandardMaterial);
      if ((o as THREE.Mesh).isMesh && o.name === 'sign') {
        const mats = (o as THREE.Mesh).material as THREE.MeshStandardMaterial[];
        this.signMats.push(mats[4]);
      }
    });
    const lamps = buildLamps(city.lamps);
    this.scene.add(lamps.group);
    this.lampMat = lamps.headMat;

    this.scene.add(buildVegetation());

    // collision grid
    for (const c of this.colliders) {
      const x0 = Math.floor(c.minX / 40);
      const x1 = Math.floor(c.maxX / 40);
      const z0 = Math.floor(c.minZ / 40);
      const z1 = Math.floor(c.maxZ / 40);
      for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
          const k = `${x},${z}`;
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k)!.push(c);
        }
    }
    // lane graph: split city lanes into block segments
    this.lanes = buildLaneGraph(city.lanes);
  }

  // -----------------------------------------------------------------------
  spawnPlayer(type: CarType, color: number) {
    const keepPos = this.car ? this.pos.clone() : null;
    if (this.car) this.scene.remove(this.car.group);
    this.carType = type;
    this.carColor = color;
    this.car = buildCar(type, color, true);
    this.scene.add(this.car.group);
    if (keepPos) {
      this.pos.copy(keepPos);
    } else {
      // start in downtown Los Santos on a road
      const ls = CITIES[0];
      const pitch = ls.block + ls.road;
      const cols = Math.floor(ls.w / pitch);
      const x0 = ls.x - (cols * pitch) / 2;
      this.pos.set(x0 + Math.floor(cols / 2) * pitch + ls.road * 0.25, ls.height, ls.z + 60);
      this.yaw = 0; // facing north (-z)
      this.lastSafe.copy(this.pos);
    }
    this.speed = Math.min(this.speed, this.car.spec.maxSpeed);
    if (this.mode === 'foot') {
      this.mode = 'car';
      this.char.group.visible = false;
    }
    this.carStolen = false;
    this.car.group.position.copy(this.pos);
    this.car.group.rotation.set(0, this.yaw, 0);
  }

  // ---- vehicles: exit / enter ---------------------------------------------
  /** Nearest vehicle the player can enter while on foot */
  private findEnterable(): { kind: 'own' | 'parked' | 'ai'; index: number; name: string; x: number; z: number } | null {
    if (this.mode !== 'foot') return null;
    const p = this.pos;
    let best: ReturnType<Game['findEnterable']> = null;
    let bd = 4.5 * 4.5;
    const d2 = (x: number, z: number) => (x - p.x) ** 2 + (z - p.z) ** 2;
    const own = d2(this.carState.pos.x, this.carState.pos.z);
    if (own < bd) {
      bd = own;
      best = { kind: 'own', index: -1, name: this.car.spec.name, x: this.carState.pos.x, z: this.carState.pos.z };
    }
    this.parked.forEach((pk, i) => {
      const d = d2(pk.pos.x, pk.pos.z);
      if (d < bd) {
        bd = d;
        best = { kind: 'parked', index: i, name: CAR_SPECS[pk.type].name, x: pk.pos.x, z: pk.pos.z };
      }
    });
    this.ai.forEach((a, i) => {
      const d = d2(a.pos.x, a.pos.z);
      if (d < bd) {
        bd = d;
        best = { kind: 'ai', index: i, name: a.model.spec.name, x: a.pos.x, z: a.pos.z };
      }
    });
    return best;
  }

  toggleVehicle() {
    if (this.gameplay?.inputLocked || this.paused || this.interior) return;
    if (this.mode === 'heli') {
      const ground = this.surfaceHeight(this.pos.x, this.pos.z, this.pos.y);
      if (this.pos.y > ground + 1.5) {
        this.gameplay?.notify('Land first (SHIFT to descend) before getting out.', 'info', 2);
        return;
      }
      this.mode = 'foot';
      this.pos.x += 2.5;
      this.pos.y = ground;
      this.onRoof = ground > terrainHeight(this.pos.x, this.pos.z) + 3;
      this.walkSpeed = 0;
      this.char.group.visible = true;
      this.char.group.position.copy(this.pos);
      if (this.weaponModel) this.weaponModel.visible = true;
      return;
    }
    if (this.mode === 'car') {
      if (Math.abs(this.speed) > 6) {
        this.gameplay?.notify('Slow down to exit the vehicle', 'info', 2);
        return;
      }
      this.speed = 0;
      this.carState.pos.copy(this.pos);
      this.carState.yaw = this.yaw;
      // step out on the left side
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      this.pos.set(this.pos.x - rx * (this.car.spec.width / 2 + 0.9), this.pos.y, this.pos.z - rz * (this.car.spec.width / 2 + 0.9));
      this.pos.y = groundHeight(this.pos.x, this.pos.z).h;
      this.mode = 'foot';
      this.walkSpeed = 0;
      this.char.group.visible = true;
      this.char.group.position.copy(this.pos);
      this.char.group.rotation.set(0, this.yaw, 0);
      if (this.weaponModel) this.weaponModel.visible = true;
      for (const m of this.car.brakeMats) m.emissiveIntensity = 0.3;
      for (const s of this.car.headlights) s.intensity = 0;
      return;
    }
    // enter the helicopter if we are standing next to it after hacking
    if (this.heli && this.heliAvailable && this.gameplay.heliHacked && this.nearHeli()) {
      this.takeHeli();
      return;
    }
    const e = this.findEnterable();
    if (!e) return;
    if (e.kind === 'own') {
      this.pos.copy(this.carState.pos);
      this.yaw = this.carState.yaw;
    } else if (e.kind === 'parked') {
      const pk = this.parked.splice(e.index, 1)[0];
      this.scene.remove(pk.group);
      const old = this.captureOwnCar();
      this.pos.copy(pk.pos);
      this.yaw = pk.yaw;
      this.spawnPlayer(pk.type, pk.color);
      this.carStolen = pk.stolen;
      this.keepParked(old);
    } else {
      const a = this.ai.splice(e.index, 1)[0];
      this.scene.remove(a.model.group);
      const old = this.captureOwnCar();
      this.pos.copy(a.pos);
      this.yaw = a.yaw;
      this.spawnPlayer(a.model.spec.type, a.color);
      this.carStolen = true;
      this.gameplay.notify(`Stolen ${a.model.spec.name} — sell it at a car pawn shop (💰)`, 'info', 4);
      this.keepParked(old);
    }
    this.speed = 0;
    this.mode = 'car';
    this.char.group.visible = false;
    this.pitch = 0;
    this.roll = 0;
    this.car.group.position.copy(this.pos);
    this.car.group.rotation.set(0, this.yaw, 0);
  }

  /** Snapshot the current player car so it can stay in the world as a parked vehicle */
  private captureOwnCar() {
    // remove the headlight spot lights from the car that stays behind: a changing number of lights
    // forces three.js to recompile every shader (a multi-second freeze on many machines)
    for (const s of this.car.headlights) {
      s.parent?.remove(s);
      s.target.parent?.remove(s.target);
    }
    this.car.headlights = [];
    return { group: this.car.group, type: this.carType, color: this.carColor, pos: this.carState.pos.clone(), yaw: this.carState.yaw, stolen: this.carStolen };
  }
  private keepParked(p: { group: THREE.Group; type: CarType; color: number; pos: THREE.Vector3; yaw: number; stolen: boolean }) {
    this.parked.push(p);
    if (!p.group.parent) this.scene.add(p.group);
    if (this.parked.length > 6) {
      const drop = this.parked.shift()!;
      this.scene.remove(drop.group);
    }
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (p) this.keys.clear();
    this.clock.getDelta();
  }

  setQuality(q: 'high' | 'low') {
    this.quality = q;
    const low = q === 'low';
    this.renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = !low;
    this.sun.castShadow = !low;
    this.sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
    this.camera.far = low ? 3200 : 6000;
    this.camera.updateProjectionMatrix();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat.needsUpdate = true;
      }
    });
    this.onResize();
  }

  /** virtual key (touch controls) */
  setKey(k: string, down: boolean) {
    if (down) this.keys.add(k);
    else this.keys.delete(k);
  }
  pressKey(k: string) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true })), 80);
  }

  private onBlur = () => {
    this.keys.clear();
  };

  private spawnTraffic(count: number) {
    const rng = new RNG(777);
    const types: CarType[] = ['sedan', 'sedan', 'taxi', 'taxi', 'suv', 'sports', 'muscle', 'pickup', 'police', 'sedan', 'taxi'];
    for (let i = 0; i < count && this.lanes.length; i++) {
      const type = rng.pick(types);
      const color = type === 'police' ? 0xffffff : type === 'taxi' ? 0xf5b400 : rng.pick(CAR_COLORS);
      const inst = this.makeTrafficCar(type, color);
      // wheels are tagged by name for spinning
      this.scene.add(inst);
      const lane = rng.pick(this.lanes);
      const t = rng.next();
      const model: CarModel = { group: inst, spec: CAR_SPECS[type], frontPivots: [], wheels: [], brakeMats: [], headMats: [], headlights: [] };
      inst.traverse((o) => {
        if (o.name === 'wheel') model.wheels.push(o as THREE.Mesh);
      });
      const pos = new THREE.Vector3(lerp(lane.ax, lane.bx, t), lane.y, lerp(lane.az, lane.bz, t));
      this.ai.push({ model, color, lane, t, speed: rng.range(7, 13), pos, yaw: Math.atan2(-(lane.bx - lane.ax), -(lane.bz - lane.az)) });
    }
  }

  // ---- GameHost -----------------------------------------------------------
  get carLength() {
    return this.car.spec.length;
  }
  get carMaxSpeed() {
    return this.car.spec.maxSpeed;
  }
  setSpeed(v: number) {
    this.speed = v;
  }
  isNight() {
    return this.timePreset !== 'day';
  }
  facing() {
    return { fx: -Math.sin(this.yaw), fz: -Math.cos(this.yaw) };
  }
  openShop(kind: PoiType) {
    this.shop = kind;
    this.keys.clear();
  }
  closeShop() {
    this.shop = null;
  }
  setOutfit(o: Partial<Outfit>) {
    this.char.setOutfit(o);
  }
  setWeapon(id: WeaponId) {
    this.weapon = id;
    if (this.weaponModel) this.char.hand.remove(this.weaponModel);
    this.weaponModel = buildWeaponModel(id);
    this.weaponModel.rotation.x = Math.PI / 2; // barrel forward when the arm is raised
    this.char.hand.add(this.weaponModel);
    this.weaponModel.visible = this.mode === 'foot';
  }

  // ---- interiors -------------------------------------------------------------
  enterInterior(kind: InteriorKind) {
    const it = this.interiors[kind];
    this.outside.pos.copy(this.pos);
    this.outside.yaw = this.yaw;
    this.interior = it;
    this.interiorLight.position.set(it.center.x, it.center.y, it.center.z);
    this.interiorLight.intensity = 120;
    this.pos.set(it.spawn.x, it.floorY, it.spawn.z);
    this.yaw = it.spawn.yaw;
    this.walkSpeed = 0;
    this.char.group.position.copy(this.pos);
    this.camPos.set(this.pos.x, this.pos.y + 2.2, this.pos.z + 4);
    this.camLook.copy(this.pos);
  }
  exitInterior() {
    if (!this.interior) return;
    this.interior = null;
    this.interiorLight.intensity = 0;
    this.pos.copy(this.outside.pos);
    this.yaw = this.outside.yaw;
    this.char.group.position.copy(this.pos);
    this.camPos.set(this.pos.x, this.pos.y + 2.2, this.pos.z + 4);
  }
  /** elevator: from the tower lobby straight to the helipad roof */
  goToRoof() {
    const tower = this.nearestTower(this.outside.pos.x, this.outside.pos.z);
    if (!tower || !tower.roofY) return;
    this.interior?.reset();
    this.interior = null;
    this.interiorLight.intensity = 0;
    this.pos.set(tower.bx - 6, tower.roofY, tower.bz + 2);
    this.yaw = -Math.PI / 2;
    this.onRoof = true;
    this.char.group.position.copy(this.pos);
    this.camPos.set(this.pos.x, this.pos.y + 2.2, this.pos.z + 4);
    this.gameplay?.notify('Rooftop. The helicopter is on the helipad.', 'info', 4);
  }
  private nearestTower(x: number, z: number) {
    let best: (typeof POIS)[number] | null = null;
    let bd = Infinity;
    for (const p of POIS) {
      if (p.type !== 'tower') continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }
  /** height of whatever is under (x,z) for something currently at height y: terrain or a rooftop */
  surfaceHeight(x: number, z: number, y: number): number {
    const g = groundHeight(x, z);
    let h = g.h;
    const base = terrainHeight(x, z);
    for (const c of this.nearColliders(x, z)) {
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      const top = Math.max(base, 0) + c.h + (insideCity(x, z) ? 0.25 : 0);
      if (y >= top - 2.5 && top > h) h = top;
    }
    return h;
  }

  // ---- helicopter -----------------------------------------------------------
  private setupHeli() {
    const tower = POIS.find((p) => p.type === 'tower' && p.cityId === 'ls') ?? POIS.find((p) => p.type === 'tower');
    if (!tower || !tower.roofY) return;
    this.heli = buildHelicopter();
    this.heliHome = { x: tower.bx, y: tower.roofY, z: tower.bz };
    this.heliPos.set(tower.bx, tower.roofY, tower.bz);
    this.heliYaw = Math.PI;
    this.heli.group.position.copy(this.heliPos);
    this.heli.group.rotation.y = this.heliYaw;
    this.scene.add(this.heli.group);
    this.heliAvailable = true;
  }
  nearHeli(): boolean {
    if (!this.heli || !this.heliAvailable || this.mode !== 'foot') return false;
    const d = (this.heliPos.x - this.pos.x) ** 2 + (this.heliPos.z - this.pos.z) ** 2;
    return d < 5.5 * 5.5 && Math.abs(this.heliPos.y - this.pos.y) < 3;
  }
  takeHeli() {
    if (!this.heli) return;
    this.mode = 'heli';
    this.char.group.visible = false;
    this.pos.copy(this.heliPos);
    this.yaw = this.heliYaw;
    this.heliVel.set(0, 0, 0);
    this.speed = 0;
    this.carStolen = true;
    this.onRoof = false;
    this.gameplay?.notify('Helicopter: W/S forward · A/D turn · SPACE up · SHIFT down · F exit. Sell it at a car pawn shop!', 'info', 8);
  }
  private updateHeli(dt: number) {
    const keys = this.keys;
    const locked = this.gameplay?.inputLocked ?? false;
    const fwd = !locked && (keys.has('w') || keys.has('arrowup'));
    const back = !locked && (keys.has('s') || keys.has('arrowdown'));
    const left = !locked && (keys.has('a') || keys.has('arrowleft'));
    const right = !locked && (keys.has('d') || keys.has('arrowright'));
    const up = !locked && keys.has(' ');
    const down = !locked && keys.has('shift');
    const throttle = (fwd ? 1 : 0) - (back ? 0.6 : 0);
    const turn = (left ? 1 : 0) - (right ? 1 : 0);
    const ground = this.surfaceHeight(this.pos.x, this.pos.z, this.pos.y);
    const airborne = this.pos.y > ground + 0.3;
    this.heliRotor += dt * (airborne || up ? 28 : 12);
    if (airborne || up) {
      this.yaw += turn * 1.3 * dt;
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      this.heliVel.x += fx * throttle * 10 * dt;
      this.heliVel.z += fz * throttle * 10 * dt;
    }
    const targetVy = up ? 9 : down ? -7 : airborne ? -1.2 : 0;
    this.heliVel.y += (targetVy - this.heliVel.y) * Math.min(1, dt * 2.5);
    const hs = Math.hypot(this.heliVel.x, this.heliVel.z);
    const maxH = 48 * LIVE.patch.tuning.speedMult;
    if (hs > maxH) {
      this.heliVel.x *= maxH / hs;
      this.heliVel.z *= maxH / hs;
    }
    this.heliVel.x *= 1 - 0.5 * dt;
    this.heliVel.z *= 1 - 0.5 * dt;
    this.pos.addScaledVector(this.heliVel, dt);
    this.pos.x = clamp(this.pos.x, -WORLD_W / 2 + 10, WORLD_W / 2 - 10);
    this.pos.z = clamp(this.pos.z, -WORLD_H / 2 + 10, WORLD_H / 2 - 10);
    this.pos.y = Math.min(this.pos.y, 420);
    // buildings: push out if flying into a facade
    const base = terrainHeight(this.pos.x, this.pos.z);
    for (const c of this.nearColliders(this.pos.x, this.pos.z)) {
      const top = Math.max(base, 0) + c.h;
      if (this.pos.y < top - 1 && this.pos.x > c.minX - 2 && this.pos.x < c.maxX + 2 && this.pos.z > c.minZ - 2 && this.pos.z < c.maxZ + 2) {
        const tmp = this.pos.clone();
        this.collide(tmp, this.yaw, 3, 3);
        this.pos.x = tmp.x;
        this.pos.z = tmp.z;
        this.heliVel.x *= -0.2;
        this.heliVel.z *= -0.2;
      }
    }
    const g2 = this.surfaceHeight(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y < g2) {
      this.pos.y = g2;
      if (this.heliVel.y < -4) this.heliVel.multiplyScalar(0.3);
      this.heliVel.y = 0;
      if (!up) {
        this.heliVel.x *= 1 - 3 * dt;
        this.heliVel.z *= 1 - 3 * dt;
      }
    }
    this.speed = hs;
    // visuals
    this.heliTilt.pitch += ((airborne ? -throttle * 0.22 : 0) - this.heliTilt.pitch) * Math.min(1, dt * 3);
    this.heliTilt.roll += ((airborne ? -turn * 0.18 : 0) - this.heliTilt.roll) * Math.min(1, dt * 3);
    this.heliPos.copy(this.pos);
    this.heliYaw = this.yaw;
    const h = this.heli!;
    h.group.position.copy(this.pos);
    h.group.rotation.set(this.heliTilt.pitch, this.yaw, this.heliTilt.roll, 'YXZ');
    h.rotor.rotation.y = this.heliRotor;
    h.tailRotor.rotation.x = this.heliRotor * 3;
    if (this.frame % 30 === 0 && !airborne && terrainHeight(this.pos.x, this.pos.z) > WATER_LEVEL + 1) this.lastSafe.copy(this.pos);
  }
  /** sell the current stolen vehicle (car pawn shop) */
  sellVehicle(): { name: string; value: number } | null {
    if (this.mode === 'heli' && this.heli) {
      const value = 45000;
      this.scene.remove(this.heli.group);
      this.heliAvailable = false;
      this.heliRespawnAt = performance.now() + 240000; // new one gets delivered to the roof later
      this.mode = 'foot';
      this.char.group.visible = true;
      this.pos.y = groundHeight(this.pos.x, this.pos.z).h;
      this.gameplay.heliHacked = false;
      return { name: 'Helicopter', value };
    }
    if (this.mode === 'car' && this.carStolen) {
      const spec = this.car.spec;
      const value = Math.round(({ sports: 95000, sedan: 18000, suv: 45000, muscle: 60000, pickup: 25000, police: 30000, taxi: 14000 } as Record<CarType, number>)[spec.type] * 0.35);
      // the car is taken; you step out on foot
      this.scene.remove(this.car.group);
      this.mode = 'foot';
      this.char.group.visible = true;
      this.char.group.position.copy(this.pos);
      this.carStolen = false;
      // rebuild an empty "own car" far away so references stay valid: spawn the last owned car type parked here later
      const owned = this.gameplay.ownedCars[0] ?? 'sedan';
      const keep = this.pos.clone();
      this.car = buildCar(owned, this.carColor, true);
      this.carState.pos.set(keep.x + 6, groundHeight(keep.x + 6, keep.z).h, keep.z);
      this.carState.yaw = this.yaw;
      this.car.group.position.copy(this.carState.pos);
      this.car.group.rotation.set(0, this.yaw, 0);
      this.carType = owned;
      this.scene.add(this.car.group);
      return { name: spec.name, value };
    }
    return null;
  }

  // ---- aiming & shooting -------------------------------------------------------
  private shoot() {
    if (this.mode !== 'foot' || !this.aiming || this.weapon === 'fists' || this.fireCooldown > 0) return;
    const def = weaponById(this.weapon);
    this.fireCooldown = 1 / def.fireRate;
    const { fx, fz } = this.facing();
    const origin = new THREE.Vector3(this.pos.x + fx * 0.6, this.pos.y + 1.4, this.pos.z + fz * 0.6);
    this.flash.position.copy(origin);
    this.flash.intensity = 60;
    if (!this.interior) this.peds.panic(this.pos, 30);
    for (let i = 0; i < Math.max(1, def.pellets); i++) {
      const dir = new THREE.Vector3(fx + (Math.random() - 0.5) * def.spread * 2, (Math.random() - 0.5) * def.spread, fz + (Math.random() - 0.5) * def.spread * 2).normalize();
      let dist = this.gameplay.onShot(origin, dir, def.damage, def.range);
      if (!this.interior) {
        const hit = this.peds.shoot(origin, dir, dist);
        if (hit) {
          dist = hit.dist;
          this.peds.knockDown(hit.index, this.pos);
          this.gameplay.crimeWitnessed(2, 'You shot a civilian!');
        }
      }
      const geo = new THREE.BufferGeometry().setFromPoints([origin, origin.clone().addScaledVector(dir, dist)]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.9 }));
      this.scene.add(line);
      this.tracers.push({ line, t: 0.09 });
    }
  }
  private updateTracers(dt: number) {
    this.fireCooldown -= dt;
    this.flash.intensity *= Math.max(0, 1 - dt * 25);
    for (const t of [...this.tracers]) {
      t.t -= dt;
      if (t.t <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
        this.tracers.splice(this.tracers.indexOf(t), 1);
      }
    }
    // helicopter re-delivery
    if (this.heli && !this.heliAvailable && this.heliRespawnAt && performance.now() > this.heliRespawnAt && this.heliHome && this.mode !== 'heli') {
      this.heliRespawnAt = 0;
      this.heliPos.set(this.heliHome.x, this.heliHome.y, this.heliHome.z);
      this.heliYaw = Math.PI;
      this.heliVel.set(0, 0, 0);
      this.heli.group.position.copy(this.heliPos);
      this.heli.group.rotation.set(0, this.heliYaw, 0);
      this.scene.add(this.heli.group);
      this.heliAvailable = true;
    }
  }
  mouseAim = false;
  private onMouseDown = (e: MouseEvent) => {
    if (this.paused || this.typing || this.shop) return;
    if (e.button === 2) {
      this.mouseAim = true;
      this.aiming = true;
    }
    if (e.button === 0 && this.aiming) this.shoot();
  };
  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 2) {
      this.mouseAim = false;
      this.aiming = false;
    }
  };
  private onMouseMove = (e: MouseEvent) => {
    if (this.aiming && this.mode === 'foot' && !this.paused) this.yaw -= (e.movementX || 0) * 0.0035;
  };
  private onContext = (e: Event) => e.preventDefault();
  makeTrafficCar(type: CarType, color: number): THREE.Group {
    const key = `${type}_${color}`;
    let g = this.protoCache.get(key);
    if (!g) {
      g = mergeCarForTraffic(buildCar(type, color, false));
      this.protoCache.set(key, g);
    }
    const inst = g.clone();
    // police lightbar materials must be unique per car so they can flash independently
    if (type === 'police') {
      inst.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && (m.material as THREE.MeshStandardMaterial).emissive) {
          const em = (m.material as THREE.MeshStandardMaterial).emissive.getHex();
          if (em === 0xff0000 || em === 0x0040ff) m.material = (m.material as THREE.MeshStandardMaterial).clone();
        }
      });
    }
    return inst;
  }

  /** a free curb spot on a city block within [minD,maxD] of the player; null if none */
  private curbSpot(minD: number, maxD: number): { x: number; z: number; yaw: number; y: number } | null {
    const p = this.mode === 'foot' && this.interior ? this.outside.pos : this.pos;
    for (let tries = 0; tries < 14; tries++) {
      const b = this.blocks[Math.floor(Math.random() * this.blocks.length)];
      if (b.city.dirt) continue;
      const dist = Math.hypot(b.x - p.x, b.z - p.z);
      if (dist < minD || dist > maxD) continue;
      const side = Math.floor(Math.random() * 4);
      const off = b.city.block / 2 + 1 + (b.city.road >= 14 ? 1.7 : 1.25);
      const along = (Math.random() - 0.5) * (b.city.block - 16);
      let x: number, z: number, yaw: number;
      if (side === 0) {
        x = b.x + off;
        z = b.z + along;
        yaw = Math.random() < 0.5 ? 0 : Math.PI;
      } else if (side === 1) {
        x = b.x - off;
        z = b.z + along;
        yaw = Math.random() < 0.5 ? 0 : Math.PI;
      } else if (side === 2) {
        x = b.x + along;
        z = b.z + off;
        yaw = Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        x = b.x + along;
        z = b.z - off;
        yaw = Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2;
      }
      let clash = false;
      for (const a of this.ai) {
        if ((a.pos.x - x) ** 2 + (a.pos.z - z) ** 2 < 7 * 7) {
          clash = true;
          break;
        }
      }
      if (clash) continue;
      if ((this.pos.x - x) ** 2 + (this.pos.z - z) ** 2 < 15 * 15) continue;
      return { x, z, yaw, y: b.city.height + 0.05 };
    }
    return null;
  }

  private spawnParked(count: number) {
    const rng = new RNG(4321);
    const types: CarType[] = ['sedan', 'sedan', 'suv', 'muscle', 'pickup', 'sports', 'taxi'];
    for (let i = 0; i < count && this.lanes.length; i++) {
      const type = rng.pick(types);
      const color = type === 'taxi' ? 0xf5b400 : rng.pick(CAR_COLORS);
      const inst = this.makeTrafficCar(type, color);
      inst.visible = false;
      this.scene.add(inst);
      const model: CarModel = { group: inst, spec: CAR_SPECS[type], frontPivots: [], wheels: [], brakeMats: [], headMats: [], headlights: [] };
      inst.traverse((o) => {
        if (o.name === 'wheel') model.wheels.push(o as THREE.Mesh);
      });
      this.ai.push({ model, color, parked: true, lane: this.lanes[0], t: 0, speed: 0, cur: 0, pos: new THREE.Vector3(0, -1000, 0), yaw: 0 });
    }
  }

  // -----------------------------------------------------------------------
  private onKey = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    this.keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (this.paused || this.typing) return;
    if (this.gameplay) {
      this.gameplay.onKeyDown(k);
      if (this.gameplay.inputLocked) return;
    }
    if (this.shop) return;
    if (k === 'f') this.toggleVehicle();
    if (k === 'c') this.camMode = (this.camMode + 1) % CAM_MODES.length;
    if (k === 'n') this.cycleTime();
    if (k === 'r') this.respawn();
    if (k === 'x') this.shoot();
    const num = parseInt(k);
    if (num >= 1 && num <= 6) this.gameplay.equipWeapon(num);
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
  setTyping(t: boolean) {
    this.typing = t;
    if (t) this.keys.clear();
  }
  private onResize = () => {
    const el = this.renderer.domElement.parentElement!;
    this.camera.aspect = el.clientWidth / el.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(el.clientWidth, el.clientHeight);
  };

  cycleTime(preset?: TimePreset) {
    const order: TimePreset[] = ['day', 'sunset', 'night'];
    this.timePreset = preset ?? order[(order.indexOf(this.timePreset) + 1) % 3];
    if (net.isHost) net.setHostTime(this.timePreset);
  }

  // ---- multiplayer -----------------------------------------------------------
  getNetState(): PlayerState {
    return {
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      yaw: this.yaw,
      pitch: this.mode === 'car' ? this.pitch : 0,
      roll: this.mode === 'car' ? this.roll : 0,
      speed: this.speed,
      steer: this.steer,
      mode: this.mode === 'foot' ? 'foot' : 'car',
      car: this.carType,
      color: this.carColor,
    };
  }

  private makeNameTag(name: string): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.roundRect(8, 8, 240, 48, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 16), 128, 33);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    s.scale.set(3.2, 0.8, 1);
    s.renderOrder = 10;
    return s;
  }

  private updateRemotes(dt: number) {
    if (!net.inRoom) {
      if (this.remotes.size) {
        for (const r of this.remotes.values()) {
          this.scene.remove(r.car, r.char.group, r.tag);
        }
        this.remotes.clear();
      }
      // follow nothing
    } else {
      // time of day follows the host
      const srv = net.currentServer();
      if (srv && !net.isHost && srv.time !== this.timePreset) this.timePreset = srv.time;
    }
    const seen = new Set<string>();
    net.remote.forEach((r: RemotePlayer, id: string) => {
      seen.add(id);
      let av = this.remotes.get(id);
      if (av && (av.type !== r.car || av.color !== r.color)) {
        this.scene.remove(av.car);
        av.car = this.makeTrafficCar(r.car, r.color);
        av.wheels = [];
        av.car.traverse((o) => {
          if (o.name === 'wheel') av!.wheels.push(o);
        });
        av.type = r.car;
        av.color = r.color;
        this.scene.add(av.car);
      }
      if (av && av.name !== r.name) {
        this.scene.remove(av.tag);
        av.tag = this.makeNameTag(r.name);
        av.name = r.name;
        this.scene.add(av.tag);
      }
      if (!av) {
        const car = this.makeTrafficCar(r.car, r.color);
        const wheels: THREE.Object3D[] = [];
        car.traverse((o) => {
          if (o.name === 'wheel') wheels.push(o);
        });
        const char = buildCharacter();
        const tag = this.makeNameTag(r.name);
        av = { car, wheels, type: r.car, color: r.color, char, tag, name: r.name };
        this.scene.add(car, char.group, tag);
        this.remotes.set(id, av);
      }
      // interpolate towards the latest network sample
      const k = Math.min(1, dt * 9);
      const far = (r.tx - r.x) ** 2 + (r.tz - r.z) ** 2 > 60 * 60;
      if (far) {
        r.x = r.tx;
        r.y = r.ty;
        r.z = r.tz;
        r.yaw = r.tyaw;
      } else {
        r.x += (r.tx - r.x) * k;
        r.y += (r.ty - r.y) * k;
        r.z += (r.tz - r.z) * k;
        let dy = r.tyaw - r.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        r.yaw += dy * k;
      }
      const onFoot = r.mode === 'foot';
      av.car.visible = !onFoot;
      av.char.group.visible = onFoot;
      if (onFoot) {
        av.char.group.position.set(r.x, r.y, r.z);
        av.char.group.rotation.set(0, r.yaw, 0);
        av.char.animate(dt, Math.abs(r.speed) > 0.3, Math.abs(r.speed) > 5);
        av.tag.position.set(r.x, r.y + 2.3, r.z);
      } else {
        av.car.position.set(r.x, r.y, r.z);
        av.car.rotation.set(r.pitch, r.yaw, r.roll, 'YXZ');
        const spin = (r.speed / 0.34) * dt;
        for (const w of av.wheels) w.rotation.x += spin;
        av.tag.position.set(r.x, r.y + 2.4, r.z);
      }
      // soft collision with the local player
      const dx = this.pos.x - r.x;
      const dz = this.pos.z - r.z;
      const d2 = dx * dx + dz * dz;
      const minD = onFoot || this.mode === 'foot' ? 1.6 : 3.2;
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = (minD - d) * 0.5;
        this.pos.x += (dx / d) * push;
        this.pos.z += (dz / d) * push;
        if (this.mode === 'car') this.speed *= 0.9;
      }
    });
    for (const [id, av] of this.remotes) {
      if (!seen.has(id)) {
        this.scene.remove(av.car, av.char.group, av.tag);
        this.remotes.delete(id);
      }
    }
  }

  setCamMode(i: number) {
    this.camMode = i % CAM_MODES.length;
  }

  respawn() {
    this.pos.copy(this.lastSafe);
    this.speed = 0;
    this.sinking = 0;
  }

  teleportTo(x: number, z: number) {
    this.pos.set(x, groundHeight(x, z).h, z);
    this.speed = 0;
    this.lastSafe.copy(this.pos);
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onBlur);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // -----------------------------------------------------------------------
  private applyLighting(dt: number) {
    if (LIVE.patch.world.timeLock) this.timePreset = LIVE.patch.world.timeLock;
    const target = PRESETS[this.timePreset];
    const k = 1 - Math.exp(-dt * 1.5);
    const c = this.cur;
    c.sunDir.lerp(target.sunDir, k).normalize();
    c.sunIntensity = lerp(c.sunIntensity, target.sunIntensity, k);
    c.sunColor.lerp(target.sunColor, k);
    c.hemiSky.lerp(target.hemiSky, k);
    c.hemiGround.lerp(target.hemiGround, k);
    c.hemiIntensity = lerp(c.hemiIntensity, target.hemiIntensity, k);
    c.skyTop.lerp(target.skyTop, k);
    c.skyHorizon.lerp(target.skyHorizon, k);
    c.skyBottom.lerp(target.skyBottom, k);
    c.fogColor.lerp(target.fogColor, k);
    c.fogDensity = lerp(c.fogDensity, target.fogDensity, k);
    c.emissive = lerp(c.emissive, target.emissive, k);
    c.night = lerp(c.night, target.night, k);

    this.sun.intensity = c.sunIntensity;
    this.sun.color.copy(c.sunColor);
    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    this.hemi.intensity = c.hemiIntensity;
    this.fog.color.copy(c.fogColor);
    this.fog.density = c.fogDensity;
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    u.top.value.copy(c.skyTop);
    u.horizon.value.copy(c.skyHorizon);
    u.bottom.value.copy(c.skyBottom);
    u.sunDir.value.copy(c.sunDir);
    u.sunColor.value.copy(c.sunColor);
    u.night.value = c.night;
    for (const m of this.facadeMats) m.emissiveIntensity = c.emissive;
    this.lampMat.emissiveIntensity = c.emissive * 2;
    for (const m of this.signMats) m.emissiveIntensity = 0.35 + c.emissive * 0.6;
    const head = c.night > 0.3 || this.timePreset !== 'day' ? 1 : 0;
    for (const s of this.car.headlights) s.intensity = lerp(s.intensity, head * 500, k);
    for (const m of this.car.headMats) m.emissiveIntensity = lerp(m.emissiveIntensity, 0.2 + head * 2.5, k);
    (this.water.material as THREE.MeshStandardMaterial).roughness = lerp(0.15, 0.3, c.night);
  }

  // -----------------------------------------------------------------------
  private updateFoot(dt: number) {
    const keys = this.keys;
    const locked = this.gameplay?.inputLocked ?? false;
    const fwd = !locked && (keys.has('w') || keys.has('arrowup'));
    const back = !locked && (keys.has('s') || keys.has('arrowdown'));
    const left = !locked && (keys.has('a') || keys.has('arrowleft'));
    const right = !locked && (keys.has('d') || keys.has('arrowright'));
    const sprint = !locked && keys.has('shift');
    if (!locked && keys.has('q')) this.aiming = true;
    else if (!this.mouseAim) this.aiming = false;
    const aim = this.aiming;
    const turn = (left ? 1 : 0) - (right ? 1 : 0);
    this.yaw += turn * (aim ? 1.6 : 2.8) * dt;
    const target = fwd ? (aim ? 2.2 : sprint ? 7.5 : 4.2) : back ? -2.5 : 0;
    this.walkSpeed += (target - this.walkSpeed) * Math.min(1, dt * 10);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const nx = this.pos.x + fx * this.walkSpeed * dt;
    const nz = this.pos.z + fz * this.walkSpeed * dt;
    if (this.interior) {
      const b = this.interior.bounds;
      this.pos.x = clamp(nx, b.minX, b.maxX);
      this.pos.z = clamp(nz, b.minZ, b.maxZ);
      if (this.collideList(this.pos, this.yaw, 0.6, 0.6, this.interior.colliders)) this.walkSpeed = 0;
      this.pos.y = this.interior.floorY;
      this.char.group.position.copy(this.pos);
      this.char.group.rotation.set(0, this.yaw, 0);
      this.char.setAiming(aim);
      this.char.animate(dt, Math.abs(this.walkSpeed) > 0.3, false);
      this.speed = this.walkSpeed;
      this.nearVehicle = '';
      return;
    }
    // cannot swim: block water
    if (terrainHeight(nx, nz) > WATER_LEVEL + 0.3 || groundHeight(nx, nz).onBridge || this.onRoof) {
      this.pos.x = nx;
      this.pos.z = nz;
    } else this.walkSpeed = 0;
    this.pos.x = clamp(this.pos.x, -WORLD_W / 2 + 10, WORLD_W / 2 - 10);
    this.pos.z = clamp(this.pos.z, -WORLD_H / 2 + 10, WORLD_H / 2 - 10);
    if (!this.onRoof && this.collide(this.pos, this.yaw, 0.6, 0.6)) this.walkSpeed = 0;
    // keep out of cars
    const avoid = (x: number, z: number, r: number) => {
      const dx = this.pos.x - x;
      const dz = this.pos.z - z;
      const d = Math.hypot(dx, dz);
      if (d < r && d > 0.001) {
        this.pos.x += (dx / d) * (r - d);
        this.pos.z += (dz / d) * (r - d);
      }
    };
    avoid(this.carState.pos.x, this.carState.pos.z, 2.2);
    for (const a of this.ai) avoid(a.pos.x, a.pos.z, 2.2);
    // standing on a rooftop? (after the elevator) — otherwise fall to the ground
    const surf = this.surfaceHeight(this.pos.x, this.pos.z, this.pos.y);
    if (this.onRoof) {
      if (surf < this.pos.y - 3) {
        // walked off the edge: fall
        this.pos.y = Math.max(surf, this.pos.y - 25 * dt);
        if (this.pos.y <= surf + 0.01) this.onRoof = false;
      } else this.pos.y = surf;
    } else this.pos.y = surf > this.pos.y + 1 ? groundHeight(this.pos.x, this.pos.z).h : surf;
    this.speed = this.walkSpeed;
    this.char.group.position.copy(this.pos);
    this.char.group.rotation.set(0, this.yaw, 0);
    this.char.setAiming(aim);
    this.char.animate(dt, Math.abs(this.walkSpeed) > 0.3, sprint && fwd && !aim);
    const e = this.findEnterable();
    this.nearVehicle = e ? e.name : '';
    if (this.frame % 30 === 0 && this.collisionFree()) this.lastSafe.copy(this.pos);
  }

  private updatePlayer(dt: number) {
    this.updateTracers(dt);
    if (this.mode === 'heli') {
      this.updateHeli(dt);
      this.nearVehicle = '';
      return;
    }
    if (this.mode === 'foot') {
      this.updateFoot(dt);
      return;
    }
    this.aiming = false;
    this.nearVehicle = '';
    const spec = this.car.spec;
    const keys = this.keys;
    const locked = this.gameplay?.inputLocked ?? false;
    const fwd = !locked && (keys.has('w') || keys.has('arrowup'));
    const back = !locked && (keys.has('s') || keys.has('arrowdown'));
    const left = !locked && (keys.has('a') || keys.has('arrowleft'));
    const right = !locked && (keys.has('d') || keys.has('arrowright'));
    const brake = locked || keys.has(' ');
    const boost = !locked && keys.has('shift');

    // on-road detection
    const city = insideCity(this.pos.x, this.pos.z);
    const g = groundHeight(this.pos.x, this.pos.z);
    this.onRoad = !!city || g.onBridge || distToHighway(this.pos.x, this.pos.z) < 9.5;
    const slope = this.onRoad ? 0 : slopeAt(this.pos.x, this.pos.z);
    const maxSpeed = (spec.maxSpeed * LIVE.patch.tuning.speedMult * (this.onRoad ? 1 : 0.55) * (boost ? 1.15 : 1)) / (1 + slope * 1.5);

    // acceleration
    const accel = spec.accel * LIVE.patch.tuning.accelMult * (this.onRoad ? 1 : 0.6);
    if (fwd) this.speed += accel * dt * (1 - clamp(this.speed / maxSpeed, 0, 1) * 0.7);
    if (back) {
      if (this.speed > 1) this.speed -= accel * 1.6 * dt;
      else this.speed -= accel * 0.5 * dt;
    }
    if (brake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), accel * 2.5 * dt);
    // drag + rolling resistance
    const drag = this.onRoad ? 0.25 : 0.9;
    this.speed -= this.speed * drag * dt;
    this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 0.6 * dt);
    this.speed = clamp(this.speed, -maxSpeed * 0.35, maxSpeed);

    // steering
    const steerIn = (left ? 1 : 0) - (right ? 1 : 0);
    const sf = 1 - clamp(Math.abs(this.speed) / spec.maxSpeed, 0, 0.85) * 0.75;
    const steerTarget = steerIn * 0.55 * sf;
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * 8);
    const wheelBase = (spec.frontAxle - spec.rearAxle) * spec.length;
    let yawRate = (this.speed / wheelBase) * Math.tan(this.steer) * spec.grip;
    if (brake && Math.abs(this.speed) > 5) yawRate *= 1.7; // handbrake slide
    this.yaw += yawRate * dt;

    // move
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    this.pos.x += fx * this.speed * dt;
    this.pos.z += fz * this.speed * dt;
    // keep inside world
    this.pos.x = clamp(this.pos.x, -WORLD_W / 2 + 10, WORLD_W / 2 - 10);
    this.pos.z = clamp(this.pos.z, -WORLD_H / 2 + 10, WORLD_H / 2 - 10);

    // collisions with buildings
    this.resolveCollisions();
    // collisions with traffic: shove the other car, lose some speed (no per-frame speed kill)
    for (const a of this.ai) {
      const dx = this.pos.x - a.pos.x;
      const dz = this.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 3.4 * 3.4 && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const overlap = 3.4 - d;
        this.pos.x += (dx / d) * overlap * 0.5;
        this.pos.z += (dz / d) * overlap * 0.5;
        a.pos.x -= (dx / d) * overlap * 0.5;
        a.pos.z -= (dz / d) * overlap * 0.5;
        a.model.group.position.copy(a.pos);
        if (!a.parked) a.cur = Math.min(a.cur ?? a.speed, 2);
        this.speed *= 1 - Math.min(0.5, dt * 6);
      }
    }

    // ground follow
    const gh = groundHeight(this.pos.x, this.pos.z);
    const targetY = gh.h;
    this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 12);
    if (Math.abs(targetY - this.pos.y) > 3) this.pos.y = targetY;

    // water
    const th = terrainHeight(this.pos.x, this.pos.z);
    if (th < WATER_LEVEL + 0.4 && !gh.onBridge) {
      this.sinking += dt;
      this.speed *= 0.9;
      this.pos.y = th - Math.min(1.2, this.sinking);
      if (this.sinking > 1.8) this.respawn();
    } else {
      this.sinking = 0;
      if (this.frame % 30 === 0 && th > WATER_LEVEL + 2 && !gh.onBridge && this.collisionFree()) this.lastSafe.copy(this.pos);
    }

    // orientation from ground samples
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const L = spec.length * 0.45;
    const W = spec.width * 0.5;
    const hf = groundHeight(this.pos.x + fx * L, this.pos.z + fz * L).h;
    const hb = groundHeight(this.pos.x - fx * L, this.pos.z - fz * L).h;
    const hr = groundHeight(this.pos.x + rx * W, this.pos.z + rz * W).h;
    const hl = groundHeight(this.pos.x - rx * W, this.pos.z - rz * W).h;
    const tp = Math.atan2(hf - hb, 2 * L);
    const tr = Math.atan2(hr - hl, 2 * W);
    this.pitch += (tp - this.pitch) * Math.min(1, dt * 8);
    this.roll += (tr - this.roll) * Math.min(1, dt * 8);

    const g3 = this.car.group;
    g3.position.copy(this.pos);
    g3.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    // wheels
    this.wheelSpin += (this.speed / spec.wheelRadius) * dt;
    for (const w of this.car.wheels) w.rotation.x = this.wheelSpin;
    for (const p of this.car.frontPivots) p.rotation.y = this.steer;
    // brake lights
    const braking = brake || back;
    for (const m of this.car.brakeMats) m.emissiveIntensity = braking ? 3 : this.cur.night > 0.3 ? 1 : 0.3;
    // police lightbar
    if (this.car.lightbar) {
      const t = performance.now() / 150;
      const a = Math.floor(t) % 2 === 0;
      this.car.lightbar.red.emissiveIntensity = a ? 4 : 0.2;
      this.car.lightbar.blue.emissiveIntensity = a ? 0.2 : 4;
    }
  }

  private collisionFree() {
    const list = this.nearColliders(this.pos.x, this.pos.z);
    for (const c of list) {
      if (this.pos.x > c.minX - 2 && this.pos.x < c.maxX + 2 && this.pos.z > c.minZ - 2 && this.pos.z < c.maxZ + 2) return false;
    }
    return true;
  }

  private nearColliders(x: number, z: number): AABB[] {
    const out: AABB[] = [];
    const cx = Math.floor(x / 40);
    const cz = Math.floor(z / 40);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const l = this.grid.get(`${cx + i},${cz + j}`);
        if (l) for (const c of l) out.push(c);
      }
    return out;
  }

  private resolveCollisions() {
    if (this.collide(this.pos, this.yaw, this.car.spec.length, this.car.spec.width)) this.speed *= -0.25;
  }

  /** Push a vehicle footprint out of building colliders. Returns true if it hit something. */
  collide(pos: THREE.Vector3, yaw: number, length: number, width: number): boolean {
    return this.collideList(pos, yaw, length, width, this.nearColliders(pos.x, pos.z));
  }
  collideList(pos: THREE.Vector3, yaw: number, length: number, width: number, list: AABB[]): boolean {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const r = width * 0.5;
    if (!list.length) return false;
    const samples = [-0.4, 0, 0.4].map((k) => k * length);
    let hit = false;
    for (let iter = 0; iter < 2; iter++) {
      for (const s of samples) {
        const px = pos.x + fx * s;
        const pz = pos.z + fz * s;
        for (const c of list) {
          if (px < c.minX - r || px > c.maxX + r || pz < c.minZ - r || pz > c.maxZ + r) continue;
          const dxl = px - (c.minX - r);
          const dxr = c.maxX + r - px;
          const dzl = pz - (c.minZ - r);
          const dzr = c.maxZ + r - pz;
          const m = Math.min(dxl, dxr, dzl, dzr);
          if (m === dxl) pos.x -= dxl + 0.01;
          else if (m === dxr) pos.x += dxr + 0.01;
          else if (m === dzl) pos.z -= dzl + 0.01;
          else pos.z += dzr + 0.01;
          hit = true;
        }
      }
    }
    return hit;
  }

  // -----------------------------------------------------------------------
  private updateTraffic(dt: number) {
    const camPos = this.camera.position;
    const focus = this.interior ? this.outside.pos : this.pos;
    const crossing = this.peds ? this.peds.crossing() : [];
    const pfx = -Math.sin(this.yaw);
    const pfz = -Math.cos(this.yaw);
    for (const a of this.ai) {
      const distP = Math.hypot(a.pos.x - focus.x, a.pos.z - focus.z);
      // ---- parked cars: static, relocated near the player when far away
      if (a.parked) {
        if (distP > 420 || a.pos.y < -500) {
          const spot = this.curbSpot(50, 300);
          if (spot) {
            a.pos.set(spot.x, spot.y, spot.z);
            a.yaw = spot.yaw;
            a.model.group.position.copy(a.pos);
            a.model.group.rotation.set(0, a.yaw, 0);
            a.model.group.visible = true;
          }
        }
        continue;
      }
      // ---- moving traffic: keep it dense around the player
      if (distP > 650 && this.lanes.length) {
        for (let tries = 0; tries < 12; tries++) {
          const l = this.lanes[Math.floor(Math.random() * this.lanes.length)];
          const d = Math.hypot(l.ax - focus.x, l.az - focus.z);
          if (d < 140 || d > 330) continue;
          a.lane = l;
          a.t = Math.random();
          a.pos.set(lerp(l.ax, l.bx, a.t), l.y + 0.05, lerp(l.az, l.bz, a.t));
          a.yaw = Math.atan2(-(l.bx - l.ax), -(l.bz - l.az));
          a.cur = a.speed * 0.5;
          break;
        }
      }
      const lane = a.lane;
      const vertical = Math.abs(lane.bz - lane.az) > Math.abs(lane.bx - lane.ax);
      // desired speed: cruise unless red light / car ahead / pedestrian / player blocking
      let target = a.speed;
      const red = vertical ? this.lightPhase !== 0 : this.lightPhase !== 1;
      if (red && a.t > 0.84 && a.t < 0.985) target = 0;
      const fx = -Math.sin(a.yaw);
      const fz = -Math.cos(a.yaw);
      if (distP < 60) {
        // same-lane car ahead
        for (const b of this.ai) {
          if (b === a || b.parked) continue;
          const dx = b.pos.x - a.pos.x;
          const dz = b.pos.z - a.pos.z;
          const ahead = dx * fx + dz * fz;
          if (ahead > 0 && ahead < 9 && Math.abs(dx * fz - dz * fx) < 2.2) target = Math.min(target, ahead < 5 ? 0 : b.cur ?? b.speed);
        }
        // the player (car, on foot or stopped) in front
        const pdx = this.pos.x - a.pos.x;
        const pdz = this.pos.z - a.pos.z;
        const pAhead = pdx * fx + pdz * fz;
        if (!this.interior && pAhead > 0 && pAhead < 9 && Math.abs(pdx * fz - pdz * fx) < 2.6 && (this.mode !== 'car' || Math.abs(this.speed) < 6 || pfx * fx + pfz * fz < 0.5)) target = Math.min(target, pAhead < 5 ? 0 : 3);
        // pedestrians crossing
        for (const c of crossing) {
          const dx = c.x - a.pos.x;
          const dz = c.z - a.pos.z;
          const ahead = dx * fx + dz * fz;
          if (ahead > 0 && ahead < 8 && Math.abs(dx * fz - dz * fx) < 2.4) target = 0;
        }
      }
      a.cur = a.cur ?? a.speed;
      a.cur += (target - a.cur) * Math.min(1, dt * (target < a.cur ? 4 : 1.5));
      a.t += (a.cur * dt) / lane.len;
      if (a.t >= 1) {
        a.t -= 1;
        const nxt = lane.next[Math.floor(Math.random() * lane.next.length)];
        a.lane = nxt;
        a.t = (a.t * lane.len) / nxt.len;
      }
      const l = a.lane;
      const tx = lerp(l.ax, l.bx, a.t);
      const tz = lerp(l.az, l.bz, a.t);
      const k = Math.min(1, dt * 6);
      a.pos.x += (tx - a.pos.x) * k;
      a.pos.z += (tz - a.pos.z) * k;
      a.pos.y = l.y + 0.05;
      const targetYaw = Math.atan2(-(l.bx - l.ax), -(l.bz - l.az));
      let dy = targetYaw - a.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      a.yaw += dy * Math.min(1, dt * 5);
      const g = a.model.group;
      g.position.copy(a.pos);
      g.rotation.set(0, a.yaw, 0);
      if (a.pos.distanceToSquared(camPos) < 250 * 250) {
        g.visible = true;
        const spin = (a.cur / a.model.spec.wheelRadius) * dt;
        for (const w of a.model.wheels) w.rotation.x += spin;
      } else {
        g.visible = a.pos.distanceToSquared(camPos) < 900 * 900;
      }
    }
  }

  private updateStreetLife(dt: number) {
    this.worldTime += dt;
    const phase = Math.floor(this.worldTime / 11) % 2;
    if (phase !== this.lightPhase) {
      this.lightPhase = phase;
      this.props.setPhase(phase);
    }
    this.props.update(dt);
    const focus = this.interior ? this.outside.pos : this.pos;
    const threat = this.mode === 'foot' && this.aiming && this.weapon !== 'fists' && !this.interior;
    this.peds.update(dt, focus, this.mode === 'car' ? this.speed : 0, threat, this.mode === 'car' && !this.interior, this.mode === 'car' ? this.car.spec.length : 0, (_p, fatal) => {
      this.gameplay.crimeWitnessed(fatal ? 2 : 1, fatal ? 'You ran someone over!' : 'You hit a pedestrian');
    });
  }

  // -----------------------------------------------------------------------
  private updateCamera(dt: number) {
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const p = this.pos;
    let desired: THREE.Vector3;
    let look: THREE.Vector3;
    const sp = clamp(Math.abs(this.speed) / 40, 0, 1);
    const foot = this.mode === 'foot';
    const heli = this.mode === 'heli';
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    switch (heli ? (this.camMode === 3 ? 3 : 0) : foot ? (this.camMode === 3 ? 3 : this.camMode === 2 ? 2 : 0) : this.camMode) {
      case 1:
        desired = new THREE.Vector3(p.x - fx * (14 + sp * 4), p.y + 6, p.z - fz * (14 + sp * 4));
        look = new THREE.Vector3(p.x + fx * 6, p.y + 1.5, p.z + fz * 6);
        break;
      case 2:
        if (foot) {
          desired = new THREE.Vector3(p.x + fx * 0.2, p.y + 1.62, p.z + fz * 0.2);
          look = new THREE.Vector3(p.x + fx * 40, p.y + 1.4, p.z + fz * 40);
        } else {
          desired = new THREE.Vector3(p.x + fx * this.car.spec.length * 0.42, p.y + 1.15, p.z + fz * this.car.spec.length * 0.42);
          look = new THREE.Vector3(p.x + fx * 40, p.y + 0.6, p.z + fz * 40);
        }
        break;
      case 3:
        desired = new THREE.Vector3(p.x - fx * 2, p.y + 90, p.z - fz * 2);
        look = new THREE.Vector3(p.x, p.y, p.z);
        break;
      default:
        if (heli) {
          desired = new THREE.Vector3(p.x - fx * 16, p.y + 6, p.z - fz * 16);
          look = new THREE.Vector3(p.x + fx * 6, p.y + 1, p.z + fz * 6);
        } else if (foot && this.aiming) {
          // over-the-shoulder
          desired = new THREE.Vector3(p.x - fx * 2.2 + rx * 0.8, p.y + 1.9, p.z - fz * 2.2 + rz * 0.8);
          look = new THREE.Vector3(p.x + fx * 12 + rx * 0.8, p.y + 1.4, p.z + fz * 12 + rz * 0.8);
        } else if (foot) {
          desired = new THREE.Vector3(p.x - fx * 4.2, p.y + 2.2, p.z - fz * 4.2);
          look = new THREE.Vector3(p.x + fx * 3, p.y + 1.4, p.z + fz * 3);
        } else {
          desired = new THREE.Vector3(p.x - fx * (7.5 + sp * 2.5), p.y + 3 + sp * 0.5, p.z - fz * (7.5 + sp * 2.5));
          look = new THREE.Vector3(p.x + fx * 4, p.y + 1.3, p.z + fz * 4);
        }
    }
    // cutscene camera override
    const ov = this.gameplay?.cameraOverride();
    if (ov) {
      desired = ov.pos.clone();
      look = ov.look.clone();
    }
    // prevent camera below terrain (not inside buildings / on rooftops)
    if (this.interior) {
      const b = this.interior.bounds;
      desired.x = clamp(desired.x, b.minX - 0.3, b.maxX + 0.3);
      desired.z = clamp(desired.z, b.minZ - 0.3, b.maxZ + 0.3);
      desired.y = Math.max(desired.y, this.interior.floorY + 0.5);
    } else if (!this.onRoof && !heli) {
      const gh = groundHeight(desired.x, desired.z).h;
      if (desired.y < gh + 1.2) desired.y = gh + 1.2;
    }
    const k = this.camMode === 2 && !ov ? 1 : 1 - Math.exp(-dt * (ov ? 3 : this.camMode === 3 ? 4 : foot && this.aiming ? 12 : 7));
    if (this.frame < 2) {
      this.camPos.copy(desired);
      this.camLook.copy(look);
    }
    this.camPos.lerp(desired, k);
    this.camLook.lerp(look, Math.min(1, k * 1.4));
    this.camera.position.copy(this.camPos);
    if (this.camMode === 3 && !ov) this.camera.up.set(fx, 0, fz);
    else this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camLook);
    // sun follows the player for shadows
    this.sun.target.position.copy(this.pos);
    this.sun.position.copy(this.pos).addScaledVector(this.cur.sunDir, 300);
    this.sky.position.copy(this.camera.position);
  }

  // -----------------------------------------------------------------------
  private loop = () => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    this.frame++;
    this.fpsAcc += dt;
    this.fpsCount++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsCount / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsCount = 0;
    }
    if (!this.paused) {
      this.playTime += dt;
      // safety: never let a bad value freeze the simulation
      if (!isFinite(this.pos.x) || !isFinite(this.pos.y) || !isFinite(this.pos.z) || !isFinite(this.yaw) || !isFinite(this.speed)) {
        this.pos.copy(this.lastSafe);
        this.yaw = 0;
        this.speed = 0;
        this.heliVel.set(0, 0, 0);
        this.pitch = this.roll = 0;
      }
      this.updatePlayer(dt);
      this.updateTraffic(dt);
      this.updateStreetLife(dt);
      this.gameplay.update(dt);
      this.updateCamera(dt);
      this.applyLighting(dt);
    }
    this.updateRemotes(this.paused ? 0.016 : dt);
    net.sendState(this.getNetState());
    // automatic quality drop on slow machines (checked once after warm-up)
    if (!this.autoQualityChecked && this.playTime > 8) {
      this.autoQualityChecked = true;
      if (this.fps < 26 && this.quality === 'high') {
        this.setQuality('low');
        this.gameplay.notify('Low frame rate detected — switched to Low quality (change in menu)', 'info', 6);
      }
    }
    this.renderer.render(this.scene, this.camera);

    this.hudTimer += dt;
    if (this.hudTimer > 0.05) {
      this.hudTimer = 0;
      this.onHud({
        speed: Math.abs(this.speed) * 3.6,
        carName: this.mode === 'foot' ? 'On foot' : this.mode === 'heli' ? 'Helicopter' : this.car.spec.name,
        location: this.locationName(),
        timeLabel: this.timePreset === 'day' ? 'Midday' : this.timePreset === 'sunset' ? 'Golden Hour' : 'Night',
        camera: CAM_MODES[this.camMode],
        onRoad: this.onRoad,
        fps: this.fps,
        gp: this.gameplay.hud(),
        mode: this.mode,
        nearVehicle: this.nearVehicle,
        paused: this.paused,
        quality: this.quality,
        aiming: this.aiming,
        shop: this.shop,
        stolen: this.carStolen,
        altitude: this.mode === 'heli' ? this.pos.y - terrainHeight(this.pos.x, this.pos.z) : 0,
      });
    }
  };

  locationName() {
    const c = insideCity(this.pos.x, this.pos.z);
    if (c) return c.name;
    const th = terrainHeight(this.pos.x, this.pos.z);
    if (th < WATER_LEVEL + 0.5) return 'Open Water';
    const r = regionAt(this.pos.x, this.pos.z);
    if (r === 'north') return th > 120 ? 'Mount Chiliad' : 'Blaine County';
    if (r === 'east') return 'Alderney';
    if (r === 'vice') return 'Vice Shores';
    const v = this.pos.z / WORLD_H + 0.5;
    if (v > 0.78) return 'New Austin';
    if (this.pos.x > 150) return 'Lemoyne';
    return 'New Hanover';
  }

  // -----------------------------------------------------------------------
  private renderMapBase() {
    const c = this.mapCanvas;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0b4f8a';
    ctx.fillRect(0, 0, c.width, c.height);
    const img = ctx.createImageData(c.width, c.height);
    const tmp = [0, 0, 0];
    const deep = [11, 79, 138];
    const shallow = [79, 195, 232];
    let row = 0;
    const rowsPerChunk = 16;
    const step = () => {
      if (!this.running) return;
      const end = Math.min(c.height, row + rowsPerChunk);
      for (let j = row; j < end; j++) {
        for (let i = 0; i < c.width; i++) {
          const x = (i / c.width - 0.5) * WORLD_W;
          const z = (j / c.height - 0.5) * WORLD_H;
          const h = terrainHeight(x, z);
          let r: number, g: number, b: number;
          if (h < WATER_LEVEL + 0.3) {
            const t = clamp((WATER_LEVEL - h) / 22, 0, 1) ** 0.7;
            r = lerp(shallow[0], deep[0], t);
            g = lerp(shallow[1], deep[1], t);
            b = lerp(shallow[2], deep[2], t);
          } else {
            terrainColor(x, z, h, slopeAt(x, z) * 0.5, tmp);
            r = tmp[0] * 255;
            g = tmp[1] * 255;
            b = tmp[2] * 255;
          }
          const o = (j * c.width + i) * 4;
          img.data[o] = r;
          img.data[o + 1] = g;
          img.data[o + 2] = b;
          img.data[o + 3] = 255;
        }
      }
      row = end;
      ctx.putImageData(img, 0, 0, 0, row - rowsPerChunk, c.width, rowsPerChunk);
      if (row < c.height) setTimeout(step, 0);
      else this.drawMapOverlays(ctx);
    };
    setTimeout(step, 0);
  }

  private drawMapOverlays(ctx: CanvasRenderingContext2D) {
    const c = this.mapCanvas;
    const sx = c.width / WORLD_W;
    const sz = c.height / WORLD_H;
    // highways (casing + fill)
    for (const [style, width] of [
      ['rgba(60,50,30,0.9)', 3.2],
      ['rgba(245,235,200,0.95)', 1.8],
    ] as [string, number][]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      for (const pl of HIGHWAYS) {
        ctx.beginPath();
        pl.forEach(([x, z], i) => {
          const px = (x + WORLD_W / 2) * sx;
          const pz = (z + WORLD_H / 2) * sz;
          if (i === 0) ctx.moveTo(px, pz);
          else ctx.lineTo(px, pz);
        });
        ctx.stroke();
      }
    }
    // city grids
    for (const city of CITIES) {
      const pitch = city.block + city.road;
      const cols = Math.max(2, Math.floor(city.w / pitch));
      const rows = Math.max(2, Math.floor(city.d / pitch));
      const x0 = city.x - (cols * pitch) / 2;
      const z0 = city.z - (rows * pitch) / 2;
      ctx.fillStyle = city.dirt ? 'rgba(150,120,80,0.85)' : 'rgba(80,80,86,0.92)';
      ctx.fillRect((x0 + WORLD_W / 2) * sx, (z0 + WORLD_H / 2) * sz, cols * pitch * sx, rows * pitch * sz);
      ctx.strokeStyle = city.dirt ? 'rgba(230,210,170,0.8)' : 'rgba(225,225,225,0.85)';
      ctx.lineWidth = 0.8;
      for (let i = 0; i <= cols; i++) {
        const px = (x0 + i * pitch + WORLD_W / 2) * sx;
        ctx.beginPath();
        ctx.moveTo(px, (z0 + WORLD_H / 2) * sz);
        ctx.lineTo(px, (z0 + rows * pitch + WORLD_H / 2) * sz);
        ctx.stroke();
      }
      for (let j = 0; j <= rows; j++) {
        const pz = (z0 + j * pitch + WORLD_H / 2) * sz;
        ctx.beginPath();
        ctx.moveTo((x0 + WORLD_W / 2) * sx, pz);
        ctx.lineTo((x0 + cols * pitch + WORLD_W / 2) * sx, pz);
        ctx.stroke();
      }
    }
  }

  /** Draw the minimap (or full map) to a target canvas */
  drawMap(target: HTMLCanvasElement, full: boolean) {
    const ctx = target.getContext('2d')!;
    const pos = this.interior ? this.outside.pos : this.pos;
    const W = target.width;
    const H = target.height;
    ctx.clearRect(0, 0, W, H);
    const mx = (pos.x / WORLD_W + 0.5) * this.mapCanvas.width;
    const mz = (pos.z / WORLD_H + 0.5) * this.mapCanvas.height;
    if (full) {
      const scale = Math.min(W / this.mapCanvas.width, H / this.mapCanvas.height);
      const dw = this.mapCanvas.width * scale;
      const dh = this.mapCanvas.height * scale;
      const ox = (W - dw) / 2;
      const oy = (H - dh) / 2;
      ctx.drawImage(this.mapCanvas, ox, oy, dw, dh);
      // labels
      ctx.font = `bold ${Math.max(11, scale * 7)}px system-ui`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      for (const c of CITIES) {
        const px = ox + (c.x / WORLD_W + 0.5) * dw;
        const pz = oy + (c.z / WORLD_H + 0.5) * dh - c.d * 0.5 * (dh / WORLD_H) - 4;
        ctx.fillText(c.name.toUpperCase(), px, pz);
      }
      ctx.font = `${Math.max(10, scale * 5.5)}px system-ui`;
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      const regionLabel = (u0: number, v0: number, text: string) => {
        const u = ((u0 - 0.5) * 2400) / WORLD_W + 0.5;
        const v = ((v0 - 0.5) * 2900) / WORLD_H + 0.5;
        ctx.fillText(text, ox + u * dw, oy + v * dh);
      };
      regionLabel(0.5, 0.16, 'BLAINE COUNTY');
      regionLabel(0.46, 0.2, '▲ Mt. Chiliad');
      regionLabel(0.8, 0.24, 'ALDERNEY');
      regionLabel(0.55, 0.53, 'NEW HANOVER');
      regionLabel(0.66, 0.68, 'LEMOYNE');
      regionLabel(0.42, 0.9, 'NEW AUSTIN');
      regionLabel(0.12, 0.93, 'GUARMA');
      regionLabel(1.24, 0.5, 'VICE SHORES');
      regionLabel(0.52, -0.18, 'NORTH POINT');
      ctx.shadowBlur = 0;
      // traffic
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      for (const a of this.ai) {
        ctx.fillRect(ox + (a.pos.x / WORLD_W + 0.5) * dw - 1, oy + (a.pos.z / WORLD_H + 0.5) * dh - 1, 2, 2);
      }
      // gameplay markers
      for (const m of this.gameplay.mapMarkers()) {
        const px = ox + (m.x / WORLD_W + 0.5) * dw;
        const pz = oy + (m.z / WORLD_H + 0.5) * dh;
        this.drawMarker(ctx, px, pz, m.color, m.kind, m.label, scale * 2.2);
      }
      // player
      this.drawArrow(ctx, ox + (pos.x / WORLD_W + 0.5) * dw, oy + (pos.z / WORLD_H + 0.5) * dh, this.yaw, 7);
    } else {
      // rotated minimap centered on the player
      const zoom = 1.6; // screen px per map px
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, Math.min(W, H) / 2 - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#0b4f8a';
      ctx.fillRect(0, 0, W, H);
      ctx.translate(W / 2, H / 2);
      ctx.rotate(this.yaw);
      ctx.scale(zoom, zoom);
      ctx.translate(-mx, -mz);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.mapCanvas, 0, 0);
      // traffic dots
      ctx.fillStyle = '#fff';
      for (const a of this.ai) {
        const ax = (a.pos.x / WORLD_W + 0.5) * this.mapCanvas.width;
        const az = (a.pos.z / WORLD_H + 0.5) * this.mapCanvas.height;
        ctx.fillRect(ax - 0.5, az - 0.5, 1, 1);
      }
      ctx.restore();
      // gameplay markers (rotated with the map)
      for (const m of this.gameplay.mapMarkers()) {
        const ax = ((m.x / WORLD_W + 0.5) * this.mapCanvas.width - mx) * zoom;
        const az = ((m.z / WORLD_H + 0.5) * this.mapCanvas.height - mz) * zoom;
        const c = Math.cos(this.yaw);
        const s = Math.sin(this.yaw);
        const rx = ax * c - az * s + W / 2;
        const rz = ax * s + az * c + H / 2;
        const rr = Math.hypot(rx - W / 2, rz - H / 2);
        const lim = Math.min(W, H) / 2 - 8;
        let fx2 = rx;
        let fz2 = rz;
        if (rr > lim) {
          if (m.kind === 'poi') continue; // off-map shops are not shown
          fx2 = W / 2 + ((rx - W / 2) / rr) * lim;
          fz2 = H / 2 + ((rz - H / 2) / rr) * lim;
        }
        this.drawMarker(ctx, fx2, fz2, m.color, m.kind, m.label, 5);
      }
      this.drawArrow(ctx, W / 2, H / 2, 0, 7);
      // north indicator
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.rotate(this.yaw);
      ctx.fillStyle = '#ff5252';
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('N', 0, -Math.min(W, H) / 2 + 14);
      ctx.restore();
    }
  }

  private drawMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, kind: string, label: string | undefined, s: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.lineWidth = 1.2;
    if (kind === 'cop') {
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'mission' || kind === 'objective') {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? s * 1.4 : s * 0.6;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (label) {
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.max(7, s * 1.3)}px system-ui`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, 0.5);
      }
    }
    ctx.restore();
  }

  private drawArrow(ctx: CanvasRenderingContext2D, x: number, y: number, yaw: number, s: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-yaw);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.7, s * 0.8);
    ctx.lineTo(0, s * 0.4);
    ctx.lineTo(-s * 0.7, s * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
function cloneLighting(l: LightingState): LightingState {
  return {
    sunDir: l.sunDir.clone(),
    sunIntensity: l.sunIntensity,
    sunColor: l.sunColor.clone(),
    hemiSky: l.hemiSky.clone(),
    hemiGround: l.hemiGround.clone(),
    hemiIntensity: l.hemiIntensity,
    skyTop: l.skyTop.clone(),
    skyHorizon: l.skyHorizon.clone(),
    skyBottom: l.skyBottom.clone(),
    fogColor: l.fogColor.clone(),
    fogDensity: l.fogDensity,
    emissive: l.emissive,
    night: l.night,
  };
}

/** Merge a car group into few meshes by material (wheels kept separate) for cheap traffic */
function mergeCarForTraffic(model: CarModel): THREE.Group {
  const g = model.group;
  g.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const wheelSet = new Set<THREE.Object3D>();
  for (const w of model.wheels) {
    w.traverse((o) => wheelSet.add(o));
  }
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || wheelSet.has(o) || (o as THREE.Light).isLight) return;
    const geo = m.geometry.clone().toNonIndexed();
    geo.applyMatrix4(m.matrixWorld);
    // strip extra attributes for consistent merge
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    const mat = m.material as THREE.Material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(geo);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    out.add(mesh);
  }
  // wheels: simple tire+rim meshes
  for (const w of model.wheels) {
    const parent = w.parent!;
    const wheel = new THREE.Mesh(w.geometry, w.material);
    wheel.rotation.copy(w.rotation);
    wheel.name = 'wheel';
    const holder = new THREE.Group();
    holder.position.copy(parent.position);
    holder.add(wheel);
    // rim child
    const rim = w.children[0] as THREE.Mesh | undefined;
    if (rim) {
      const rm = new THREE.Mesh(rim.geometry, rim.material);
      wheel.add(rm);
    }
    out.add(holder);
  }
  return out;
}
