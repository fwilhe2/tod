import * as THREE from 'three';
import { radialCanvas } from './textures.js';
import { WordLabel } from './label.js';
import { rimmed } from './surfaces.js';
import { Corpse, FACES_OF } from './corpse.js';
import { Motion } from './motion.js';
import { headScale, eyePosition, smooth } from './anatomy.js';

// pallid, desaturated corpse tones — no healthy saturation
const SKIN = [0x87927a, 0x7d8a68, 0x8e9a84, 0x707d5e, 0x939c7d, 0x9a8f86, 0x7a8478];
// faded, filthy clothes: a once-white shirt, office blue, khaki, flannel
const SHIRTS = [
  { color: 0xb8b0a0, buttons: 1 }, { color: 0x7488a0, buttons: 1 }, { color: 0x8a7c5c, buttons: 1 },
  { color: 0x6a7258 }, { color: 0x7a4a42 }, { color: 0x5a5f6c }, { color: 0x9a8a78 },
  { color: 0x8a3a30, pattern: 'checks', patternColor: 0x1a1614, buttons: 1 },
  { color: 0x4a5a78, pattern: 'checks', patternColor: 0x14161c, buttons: 1 },
];
const TROUSERS = [0x4a4e58, 0x5a5040, 0x3a3e46, 0x646050, 0x44546e, 0x3c3630];
const HAIR = [0x1a1612, 0x2a2018, 0x2e2a26, 0x3a332c, 0x14100c, 0x5a5048];
// the living are easy to see, which is part of their problem
const LIVING = [0xd8a888, 0xc89070, 0xe0b498, 0x8a5a3c, 0x6a4028];
const COATS = [0xe8b018, 0xc83a30, 0x2a90c0, 0xe0dcd0, 0x3aa060];
const TIES = [0x7a1420, 0x24386a, 0x3a5030, 0x6a5418];

// soft contact shadow under the feet
const SHADOW_MAT = new THREE.MeshBasicMaterial({
  map: new THREE.CanvasTexture(radialCanvas([[0, 'rgba(0,0,0,0.75)'], [0.5, 'rgba(0,0,0,0.4)'], [1, 'rgba(0,0,0,0)']])),
  transparent: true, depthWrite: false,
});
const SHADOW_GEO = new THREE.PlaneGeometry(1.9, 1.9);

// soft radial glow texture, shared by all eye glows
const GLOW_TEX = new THREE.CanvasTexture(radialCanvas([
  [0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)'],
], 64));

function rand(a, b) { return a + Math.random() * (b - a); }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// Successive zombies cycle through these label heights so words on
// overlapping zombies don't cover each other.
const LABEL_HEIGHTS = [2.9, 3.6, 4.3];
const CRAWL_LABEL_HEIGHTS = [1.7, 2.4, 3.1];
let labelSlot = 0;

const GHOSTLY = 0.36; // how much of a ghost there is

let policeTex = null;
function policeSign() {
  if (policeTex) return policeTex;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 76;
  const c = cv.getContext('2d');
  c.fillStyle = '#0c1220';
  c.fillRect(0, 0, 512, 76);
  c.fillStyle = '#d8dce4';
  c.font = 'bold 58px Impact, "Arial Black", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('P O L I Z I A', 256, 42);
  policeTex = new THREE.CanvasTexture(cv);
  policeTex.colorSpace = THREE.SRGBColorSpace;
  return policeTex;
}

// the bodies are sculpted at natural size; the dead of this town are larger
const RIG = 1.3;

// per-kind look: eye colour, rim colour, label accent
const KIND_STYLE = {
  walker: { eye: 0xc8d86a, rim: 0x9aa8b8 },
  runner: { eye: 0xff5a2a, rim: 0xc89080 },
  crawler: { eye: 0xd8e070, rim: 0x9aa8b8 },
  bloater: { eye: 0x9aff40, rim: 0x80ff40, accent: 'rgba(150,255,90,0.75)' },
  brute: { eye: 0xffd040, rim: 0xb0a080, accent: 'rgba(255,170,60,0.6)' },
  screamer: { eye: 0xe8d0ff, rim: 0xb890e0, accent: 'rgba(200,140,255,0.85)' },
  ghost: { eye: 0xa0f0ff, rim: 0x70c8ff, accent: 'rgba(130,220,255,0.6)' },
  riot: { eye: 0xff6a50, rim: 0x8098d0, accent: 'rgba(110,150,255,0.8)' },
  survivor: { eye: 0x140a05, rim: 0xffe0c0, accent: 'rgba(120,255,150,0.95)' },
};

export class Zombie {
  static env = null; // reflection map for the bosses' gold and steel, set by main

  // opts: { kind, boss, tint, special, leg, tough }
  // leg: the how-manieth hit takes a leg off (0: none does)
  // tough: its word only costs it a leg, and then it needs another one
  constructor(word, x, z, speed, opts = {}) {
    this.word = word;
    this.boss = opts.boss ?? null;   // 'gondolier' | 'chef' | 'chancellor' | 'horror', what is inside him
    this.isBoss = !!this.boss;
    this.kind = this.isBoss ? 'boss' : opts.kind ?? 'walker';
    this.special = opts.special ?? null; // 'coffee': amber-eyed barista ghoul, heals on kill
    this.progress = 0;
    this.rank = 0;       // how many ghouls are closer to the player
    this.speed = speed;
    this.pace = speed; // what it currently manages
    this.state = 'walk'; // walk | rise | enter | drop | vault | trip | scream | attack | grab | knock | dying | idle | stagger | throw
    this.stateT = 0;
    this.dead = false;   // fully finished, safe to remove
    this.t = rand(0, 10);
    this.turn = 0;       // how far it looks away from the player
    this.floor = 0;      // what it stands on, if not the street
    const baseScale = this.isBoss ? 3.0 : this.kind === 'brute' ? 1.42 : 1;
    this.scale = baseScale * (this.isBoss ? 1 : rand(0.92, 1.1));
    this.seed = rand(0, 100);
    this.damage = this.kind === 'brute' ? 2 : 1;
    this.isSurvivor = this.kind === 'survivor'; // one of the living, for now
    this.prey = null;    // hunting somebody other than the player
    this.crawl = this.kind === 'crawler';
    this.leg = opts.leg ?? 0;
    this.tough = !!opts.tough;

    // every corpse reanimated a little differently
    this.hunch = this.boss === 'horror' ? 0.85 : this.kind === 'runner' ? rand(0.7, 0.9)
      : this.kind === 'brute' || this.kind === 'riot' ? rand(0.35, 0.5)
      : rand(0.4, 0.75);
    this.pose = {
      armMode: this.isBoss ? 3 : this.kind === 'brute' ? pick([1, 2, 3]) : pick([0, 1, 1, 2, 2, 3]), // 0: both reach; 1/2: one hangs dead; 3: both hang
      dragLeg: Math.random() < 0.5 ? 0 : 1,
      headTilt: rand(0.2, 0.5) * (Math.random() < 0.5 ? -1 : 1),
      twist: rand(-0.14, 0.14),      // permanent spine twist
      reach: [rand(-0.2, 0.08), rand(-0.2, 0.08)], // uneven arm heights
    };

    this.geos = [];
    this.mats = [];

    // body type: most are ordinary corpses, some bloated, some starved
    this.build = this.boss === 'chef' ? 'bloated' : this.boss === 'horror' ? 'horror' : this.isBoss ? 'normal'
      : this.kind === 'runner' ? 'gaunt'
      : this.kind === 'bloater' ? 'bloater'
      : this.kind === 'brute' ? 'brute'
      : this.kind === 'screamer' ? 'gaunt'
      : this.kind === 'riot' ? 'normal'
      : this.isSurvivor ? 'alive'
      : pick(['normal', 'normal', 'bloated', 'gaunt']);

    const style = KIND_STYLE[this.kind] ?? KIND_STYLE.walker;
    const bossRim = { gondolier: 0x4a90ff, chef: 0xff7020, chancellor: 0xc01818, horror: 0xff2a10 }[this.boss];
    const skinColor = opts.tint ?? ({ bloater: 0x8a9a5a, screamer: 0xa8a4a8, ghost: 0x9ab8c8, survivor: pick(LIVING) }[this.kind] ?? pick(SKIN));
    const rimC = bossRim ?? (this.special === 'coffee' ? 0xffb040 : style.rim);
    const rimK = this.boss === 'horror' ? 0.7 : this.isBoss ? 0.32 : { bloater: 0.3, ghost: 1.6, survivor: 0.8 }[this.kind] ?? 0.22;
    this.rimC = rimC;
    const eyeColor = this.boss === 'chancellor' || this.boss === 'horror' ? 0xff4030 : this.boss === 'gondolier' ? 0x60b0ff
      : this.boss === 'chef' ? 0xff8020 : this.special === 'coffee' ? 0xffc040 : style.eye;
    this.eyeBase = new THREE.Color(eyeColor).multiplyScalar(this.isBoss ? 2 : 2.8);
    this.eyeMat = this.mat(new THREE.MeshBasicMaterial({ color: this.eyeBase.clone() }));
    this.glowMat = this.mat(new THREE.SpriteMaterial({
      map: GLOW_TEX, color: eyeColor, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: this.isBoss ? 0.9 : 0.75,
    }));
    this.glowBase = this.glowMat.opacity;
    if (this.isSurvivor) this.glowMat.opacity = 0;
    this.glare = 1;

    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(this.scale);
    this.group = g;

    this.corpse = new Corpse(this.dress(skinColor, rimK, rimC), (m) => this.mat(m));
    this.corpse.root.scale.setScalar(RIG);
    g.add(this.corpse.root);
    this.hitMats = this.mats.filter((m) => m.userData.hit);
    this.hitFlash = 0;
    this.body = this.corpse.bones.body;
    this.head = this.corpse.bones.head;
    this.dangling = [this.pose.armMode & 1, this.pose.armMode & 2].map(Boolean); // limp instead of reaching
    this.rags = [];
    if (this.crawl) for (const i of [0, 1]) this.corpse.sever(`knee${i}`, { size: 0.055, keep: false });

    for (const s of [-1, 1]) {
      const glow = new THREE.Sprite(this.glowMat);
      glow.position.set(...eyePosition(this.corpse.frame.b, s));
      glow.scale.setScalar(this.isBoss ? 0.05 : 0.085);
      this.head.add(glow);
    }
    if (this.boss === 'chancellor') this.buildChancellor();
    if (this.boss === 'horror') this.buildHorror();
    if (this.boss === 'gondolier') this.buildGondolier();
    if (this.boss === 'chef') this.buildChef();
    if (this.kind === 'brute') this.buildHardHat();
    if (this.kind === 'bloater') this.buildPustules();
    if (this.kind === 'riot') this.buildRiotGear();
    if (this.kind === 'ghost') this.thinOut();
    if (this.isSurvivor) for (const i of [0, 1]) this.corpse.bones[`fingers${i}`].rotation.z = (i ? -1 : 1) * 1.1; // loose fists
    this.screams = this.kind === 'screamer' ? [15, 9] : []; // at these distances
    if (this.special === 'coffee') this.buildCup();
    this.buildShedQueue();
    this.motion = new Motion(this, RIG * this.scale);

    const shadow = new THREE.Mesh(SHADOW_GEO, SHADOW_MAT);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    shadow.renderOrder = 1;
    if (this.crawl) shadow.scale.set(1, 1.5, 1);
    g.add(shadow);
    this.shadow = shadow;

    this.wl = new WordLabel(word, this.special === 'coffee' ? 'rgba(255,196,96,0.8)' : style.accent ?? null);
    this.wl.backwards = this.kind === 'riot';
    this.shownT = 0;
    this.recall = 0; // seconds a ghost's word is back for
    this.held = 0;   // seconds for which it is kept at bay
    this.label = this.wl.sprite;
    this.slot = labelSlot++ % LABEL_HEIGHTS.length;
    this.label.position.set(0, this.labelHeight(), 0);
    this.baseLabelW = this.wl.baseW;
    g.add(this.label);
  }

  labelHeight() { return (this.crawl ? CRAWL_LABEL_HEIGHTS : LABEL_HEIGHTS)[this.slot] / (this.kind === 'brute' ? 1.25 : 1); }

  // hang another word on it
  rename(word) {
    this.word = word;
    this.progress = 0;
    this.shownT = 0;
    this.wl.setWord(word);
    this.baseLabelW = this.wl.baseW;
  }

  // a scream mixes up what others have written on them; null: all clear
  garble(word) {
    if (this.wl.jumble === word) return;
    this.wl.jumble = word;
    this.wl.draw(this.progress, !!this.targeted);
  }

  // the end of its word burnt off
  shorten(word) {
    this.word = word;
    this.wl.setWord(word);
    this.baseLabelW = this.wl.baseW;
    this.drawLabel(!!this.targeted);
  }

  geo(g) { this.geos.push(g); return g; }
  mat(m) { this.mats.push(m); return m; }
  get burnMats() { return this.mats.filter((m) => m.userData.dissolve); }
  mesh(g, m) { return new THREE.Mesh(this.geo(g), m); }

  // choose what this one was buried in
  dress(skin, rim, rimColor) {
    const ordinary = !this.isBoss, { build } = this;
    const wounds = [];
    if (ordinary && Math.random() < 0.75) wounds.push([rand(1.12, 1.34), rand(-0.09, 0.09), rand(0.06, 0.12)]);
    if (ordinary && Math.random() < 0.4) wounds.push([rand(1.38, 1.44), rand(-0.12, 0.12), rand(0.03, 0.06)]);
    const look = {
      build, skin, rim, rimColor, wounds, eyes: this.eyeMat,
      face: build === 'horror' ? 1 : this.isBoss ? 0 : pick(FACES_OF[build]),
      bloody: ordinary ? rand(0.75, 1.25) : 0.7,
      trousers: { part: 'trousers', color: pick(TROUSERS), cuts: [0, rand(-0.05, 0.12), rand(-0.05, 0.12)], holes: 0.25 },
      shoes: { part: 'shoes', color: 0x2e241c, roughness: 0.55, holes: 0, cuts: [0, 0, 0] },
    };
    if (ordinary) {
      look.shirt = { part: 'shirt', cuts: [rand(-0.05, 0.08), rand(-0.05, 0.3), rand(-0.05, 0.3)], holes: rand(0.2, 0.65), ...pick(SHIRTS) };
      if (Math.random() < 0.4) look.trousers.cuts[1 + Math.floor(Math.random() * 2)] = rand(0.2, 0.38); // a torn-off leg
      if (Math.random() < 0.45) look.shoes.cuts[1 + Math.floor(Math.random() * 2)] = 9; // lost a shoe
      if (look.shirt.buttons && this.kind !== 'brute' && this.kind !== 'bloater' && Math.random() < 0.5) {
        look.tie = { part: 'tie', color: pick(TIES), holes: 0.1, roughness: 0.6 };
      }
      if (this.kind !== 'brute' && Math.random() < 0.8) look.hair = { color: pick(HAIR), cut: Math.random() < 0.6 ? 0 : 1 };
    }
    if (this.kind === 'screamer') Object.assign(look, { hair: { color: 0xb8b0a8, cut: 1 }, tie: null, shoes: null, shirt: { ...look.shirt, color: 0xa8a8c8, pattern: 'plain', buttons: 0 } });
    if (this.kind === 'ghost') {
      const veil = { color: 0x8ab0c4, pattern: 'plain', buttons: 0 };
      Object.assign(look, { shirt: { ...look.shirt, ...veil }, trousers: { ...look.trousers, ...veil }, shoes: null, tie: null, bloody: 0 });
    }
    if (this.kind === 'riot') {
      const uniform = { color: 0x1a2236, cuts: [-0.05, -0.05, -0.05], holes: 0.15, pattern: 'plain', buttons: 0, roughness: 0.7 };
      Object.assign(look, { shirt: { part: 'shirt', ...uniform }, trousers: { part: 'trousers', ...uniform }, shoes: { ...look.shoes, color: 0x0c0c10, cuts: [0, 0, 0] }, tie: null, hair: null });
    }
    if (this.isSurvivor) {
      const whole = { cuts: [-0.12, -0.12, -0.12], holes: 0, buttons: 1, pattern: 'plain' };
      Object.assign(look, {
        wounds: [], bloody: 0, tie: null, hair: { color: pick([...HAIR, 0x6a3a1c, 0xb08850]), cut: 2 },
        shirt: { part: 'shirt', color: pick(COATS), roughness: 0.6, ...whole }, trousers: { ...look.trousers, ...whole }, shoes: { ...look.shoes, cuts: [0, 0, 0] },
      });
    }
    if (this.kind === 'runner') look.shoes = null; // ran out of them
    if (this.kind === 'bloater') look.shirt.part = 'crop';
    if (this.kind === 'brute') Object.assign(look.shirt, { part: 'vest', color: 0xffffff, pattern: 'plain', buttons: 0, cuts: [0, 0.05, 0.2] });
    if (this.crawl) { look.trousers.cuts = [0, rand(0.3, 0.38), rand(0.3, 0.38)]; look.shoes = null; }
    const whole = { cuts: [-0.06, -0.06, -0.06], holes: 0.1 };
    if (this.boss === 'chancellor') {
      const suit = { color: 0x2a2c3c, pattern: 'pinstripe', patternColor: 0x8a8a9c, roughness: 0.75, ...whole };
      Object.assign(look, { shirt: { part: 'coat', ...suit }, trousers: { part: 'trousers', ...suit } });
    }
    if (this.boss === 'horror') { // what is left of the suit
      const suit = { color: 0x2a2c3c, pattern: 'pinstripe', patternColor: 0x8a8a9c, roughness: 0.75, holes: 0.6 };
      Object.assign(look, {
        shirt: { part: 'vest', ...suit, cuts: [0.04, 0.05, 0.12] }, trousers: { part: 'trousers', ...suit, cuts: [0, 0.12, 0.28] }, shoes: null,
        bloody: 1.25, wounds: [[1.3, 0.05, 0.11], [1.1, -0.09, 0.08]],
      });
    }
    if (this.boss === 'gondolier') {
      look.shirt = { part: 'shirt', color: 0xd8d2c4, pattern: 'hoops', patternColor: 0x18264e, ...whole, holes: 0.3 };
      look.trousers = { part: 'trousers', color: 0x20242e, ...whole };
    }
    if (this.boss === 'chef') {
      look.shirt = { part: 'shirt', color: 0xd8d4c8, buttons: 1, ...whole };
      look.trousers = { part: 'trousers', color: 0x8a8a8a, pattern: 'checks', patternColor: 0x1c1c20, ...whole };
    }
    return look;
  }

  // something to put on the head, modelled for a skull of radius 0.21
  putOn(hat, y) {
    const k = 0.42 * (headScale(this.corpse.frame.b) / 1.06);
    hat.scale.set(k, k, k * 1.12);
    hat.position.set(0, y * k / 0.42, -0.011);
    this.corpse.strap('head', hat);
    this.hat = hat;
  }

  // shiny metal for boss props
  goldMaterial(color = 0xd8a848) {
    return this.mat(rimmed(new THREE.MeshStandardMaterial({
      color, metalness: 1, roughness: 0.28, envMap: Zombie.env, emissive: 0x1a1004,
    }), 0.1, this.rimC));
  }

  plainMaterial(color, roughness = 0.6, rim = 0.2) {
    return this.mat(rimmed(new THREE.MeshStandardMaterial({ color, roughness, envMap: Zombie.env }), rim, this.rimC));
  }

  // crimson (or other) pool of light at a boss's feet
  buildAura(color) {
    const aura = new THREE.Mesh(SHADOW_GEO, this.mat(new THREE.MeshBasicMaterial({
      map: GLOW_TEX, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6,
    })));
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.03;
    aura.scale.setScalar(1.6);
    this.group.add(aura);
    this.aura = aura;
  }

  buildChancellor() {
    // The Chancellor dresses for the occasion
    const hatMat = this.plainMaterial(0x101016, 0.35);
    const gold = this.goldMaterial();
    const hat = new THREE.Group();
    const crown = this.mesh(new THREE.CylinderGeometry(0.21, 0.225, 0.38, 24), hatMat);
    crown.position.y = 0.5;
    const brim = this.mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.025, 28), hatMat);
    brim.position.y = 0.31;
    const band = this.mesh(new THREE.CylinderGeometry(0.226, 0.23, 0.07, 24), gold);
    band.position.y = 0.36;
    hat.add(crown, brim, band);
    this.putOn(hat, 0.003);

    // monocle over the left eye, its lens catching the light
    const [ex, ey, ez] = eyePosition(this.corpse.frame.b, -1);
    const monocle = new THREE.Group();
    monocle.position.set(ex, ey, ez);
    const lens = this.mesh(new THREE.CircleGeometry(0.021, 20), this.mat(rimmed(new THREE.MeshStandardMaterial({
      color: 0x99aacc, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.35, envMap: Zombie.env,
    }), 0.6, 0xffffff)));
    const chain = this.mesh(new THREE.TorusGeometry(0.06, 0.0015, 4, 16, Math.PI * 0.6), gold);
    chain.position.set(-0.018, -0.06, -0.01);
    chain.rotation.set(0.2, 0.5, 1.6);
    monocle.add(this.mesh(new THREE.TorusGeometry(0.022, 0.003, 6, 24), gold), lens, chain);
    this.corpse.strap('head', monocle);

    // white shirt-front, crimson cravat, and a gold watch chain
    const up = this.corpse.frame.J.up;
    this.corpse.lay('shirtfront', this.corpse.clothMaterial(0xd0ccc0, { buttons: 1 }),
      (u, v) => [u * (0.07 * (1 - v) + 0.004), up + 1.475 - v * 0.33], { across: 6, down: 14, lift: 0.006 });
    this.corpse.lay('cravat', this.corpse.clothMaterial(0x7a0a14, { roughness: 0.45 }),
      (u, v) => [u * (v < 0.25 ? 0.022 : 0.034 * (1 - v) + 0.012), up + 1.49 - v * 0.15], { across: 4, down: 10, lift: 0.018 });
    const fob = this.mesh(new THREE.TorusGeometry(0.075, 0.004, 6, 24, Math.PI), gold);
    fob.rotation.set(-0.1, 0, Math.PI);
    this.corpse.strapAt('spine', fob, this.corpse.front(1.17, 0, true));
    this.buildTails(0.5);

    // a halo of gold coins orbiting him: the debts he's owed
    this.coins = [];
    const coinGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.012, 16);
    for (let i = 0; i < 20; i++) {
      const coin = this.mesh(coinGeo, gold);
      coin.castShadow = true;
      coin.userData = { a: (i / 20) * Math.PI * 2, r: rand(0.9, 1.25), y: rand(0.4, 1.9), sp: rand(0.35, 0.6), wob: rand(0, 6) };
      this.group.add(coin);
      this.coins.push(coin);
    }
    this.buildAura(0xb01010);
  }

  // The gold was inside him all along, and it has grown.
  buildHorror() {
    const gold = this.goldMaterial(0xe0a838), { up } = this.corpse.frame.J, Y = new THREE.Vector3(0, 1, 0);
    const grow = (bone, from, dir, length, thick) => {
      const d = new THREE.Vector3(...dir).normalize(), spike = this.mesh(new THREE.ConeGeometry(thick, length, 7), gold);
      const [x, y, z] = this.corpse.skinAt(from, d.toArray());
      const out = d.clone().lerp(Y, 0.3).normalize();
      spike.quaternion.setFromUnitVectors(Y, out);
      this.corpse.strapAt(bone, spike, [x + out.x * length * 0.4, y + out.y * length * 0.4, z + out.z * length * 0.4]);
    };
    const chest = [0, up + 1.38, -0.02];
    for (let i = 0; i < 9; i++) { // a crest over the shoulders
      const a = (i / 8 - 0.5) * 2.7;
      grow('chest', chest, [Math.sin(a), 0.75 + 0.35 * Math.cos(a), -0.35 - 0.3 * Math.cos(a)], 0.2 + 0.2 * Math.cos(a) + rand(0, 0.08), rand(0.022, 0.034));
    }
    for (let i = 0; i < 10; i++) grow('chest', chest, [rand(-1, 1), rand(-0.4, 0.5), -1], rand(0.08, 0.2), rand(0.014, 0.024));
    for (let i = 0; i < 6; i++) grow('spine', [0, up + 1.14, 0], [rand(-0.8, 0.8), rand(-0.3, 0.2), -1], rand(0.07, 0.15), 0.016);
    for (let i = 0; i < 9; i++) { // and coins coming through the skin
      const [x, y, z] = this.corpse.front(rand(1.05, 1.42), rand(-0.17, 0.17));
      const coin = this.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.006, 14), gold);
      coin.rotation.set(Math.PI / 2 + rand(-0.6, 0.6), 0, rand(-0.6, 0.6));
      this.corpse.strapAt('chest', coin, [x, y, z]);
    }
    const hat = new THREE.Group(), felt = this.plainMaterial(0x101016, 0.5);
    const crown = this.mesh(new THREE.CylinderGeometry(0.2, 0.225, 0.2, 16), felt);
    crown.position.set(0.02, 0.4, 0);
    crown.rotation.z = -0.12;
    const brim = this.mesh(new THREE.CylinderGeometry(0.36, 0.34, 0.025, 20), felt);
    brim.position.y = 0.31;
    hat.add(crown, brim);
    hat.rotation.set(-0.1, 0, 0.3);
    this.putOn(hat, 0.003);
    this.buildAura(0xd01008);
  }

  // tailcoat tails hanging behind
  buildTails(len) {
    const mat = this.plainMaterial(0x14151e, 0.8);
    mat.side = THREE.DoubleSide;
    for (const sx of [-1, 1]) {
      const tail = this.mesh(new THREE.PlaneGeometry(0.15, len, 1, 4), mat);
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.085, 0, -0.14);
      tail.position.y = -len / 2;
      pivot.add(tail);
      pivot.userData.phase = sx;
      this.corpse.strap('body', pivot);
      this.rags.push(pivot);
    }
  }

  buildGondolier() {
    // straw boater with a red ribbon, sailor stripes, neckerchief, and the oar
    const straw = this.plainMaterial(0xc8a860, 0.8);
    const ribbon = this.plainMaterial(0x9a1018, 0.5);
    const hat = new THREE.Group();
    const crown = this.mesh(new THREE.CylinderGeometry(0.215, 0.22, 0.13, 24), straw);
    crown.position.y = 0.37;
    const band = this.mesh(new THREE.CylinderGeometry(0.222, 0.223, 0.05, 24), ribbon);
    band.position.y = 0.34;
    const brim = this.mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.02, 28), straw);
    brim.position.y = 0.3;
    hat.add(crown, band, brim);
    hat.rotation.z = 0.12;
    this.putOn(hat, 0.003);
    const { up } = this.corpse.frame.J;
    const scarf = this.mesh(new THREE.TorusGeometry(0.078, 0.02, 8, 20), ribbon);
    scarf.rotation.x = Math.PI / 2 - 0.35;
    this.corpse.strapAt('chest', scarf, [0, up + 1.49, -0.012]);
    const [kx, ky, kz] = this.corpse.front(1.43, 0.015, true);
    const knot = this.mesh(new THREE.ConeGeometry(0.03, 0.1, 5), ribbon);
    knot.rotation.set(Math.PI + 0.15, 0, 0.3);
    this.corpse.strapAt('chest', knot, [kx, ky, kz + 0.012]);

    // the oar, rotten and dripping, in the right hand
    const wood = this.plainMaterial(0x4a3422, 0.85);
    const oar = new THREE.Group();
    const shaft = this.mesh(new THREE.CylinderGeometry(0.016, 0.02, 2, 8), wood);
    shaft.position.y = -0.35;
    const blade = this.mesh(new THREE.BoxGeometry(0.13, 0.5, 0.02), wood);
    blade.position.y = -1.5;
    oar.add(shaft, blade);
    this.grip(oar);
    this.buildAura(0x2050c0);
  }

  buildChef() {
    // a towering toque, a bloodied apron, and a cleaver
    const white = this.plainMaterial(0xe8e4d8, 0.8);
    const hat = new THREE.Group();
    const band = this.mesh(new THREE.CylinderGeometry(0.235, 0.222, 0.16, 24), white);
    band.position.y = 0.34;
    hat.add(band);
    for (let i = 0; i < 7; i++) { // puffed and pleated
      const a = (i / 6) * Math.PI * 2, middle = i === 6;
      const puff = this.mesh(new THREE.SphereGeometry(0.17, 14, 10), white);
      puff.position.set(middle ? 0 : Math.sin(a) * 0.14, middle ? 0.66 : 0.56 + (i % 2) * 0.03, middle ? 0 : Math.cos(a) * 0.14);
      hat.add(puff);
    }
    this.putOn(hat, 0.003);
    const { up } = this.corpse.frame.J;
    const apron = this.corpse.clothMaterial(0xc8c0b0, { wounds: { value: [[0.05, 1.15, 0.3, 0.11], [-0.1, 0.95, 0.3, 0.08], [0, 0, 0, 0], [0, 0, 0, 0]].map((w) => new THREE.Vector4(...w)) } });
    apron.userData.uniforms.stained.value = 1; // soaked, but whole
    this.corpse.lay('apron', apron, (u, v) => [u * (v < 0.25 ? 0.1 + v * 0.4 : 0.2), up + 1.36 - v * 0.8], { across: 12, down: 26, lift: 0.022, apron: true });
    const steel = this.goldMaterial(0xc8ccd4);
    const cleaver = new THREE.Group();
    const handle = this.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 8), this.plainMaterial(0x2a1a10, 0.7));
    const blade = this.mesh(new THREE.BoxGeometry(0.006, 0.2, 0.13), steel);
    blade.position.set(0, 0.17, 0.035);
    cleaver.add(handle, blade);
    this.grip(cleaver);
    this.buildAura(0xc05010);
  }

  // close the right hand around a prop that stands along +y
  grip(prop) {
    prop.position.set(-0.03, -0.1, 0.004);
    prop.rotation.x = Math.PI / 2;
    this.corpse.strap('hand1', prop);
    this.corpse.bones.fingers1.rotation.z = -0.9;
    this.prop = prop;
  }

  buildHardHat() {
    const yellow = this.plainMaterial(0xd8a818, 0.4);
    const hat = new THREE.Group();
    const dome = this.mesh(new THREE.SphereGeometry(0.25, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), yellow);
    dome.scale.set(0.98, 0.9, 1.05);
    const ridge = this.mesh(new THREE.TorusGeometry(0.235, 0.028, 8, 24, Math.PI), yellow);
    ridge.rotation.y = Math.PI / 2;
    ridge.scale.set(1.05, 0.93, 1);
    const brim = this.mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 24), yellow);
    brim.scale.set(0.93, 1, 1.12);
    brim.position.z = 0.03;
    hat.add(dome, ridge, brim);
    hat.rotation.set(-0.12, 0, rand(-0.15, 0.15));
    this.putOn(hat, 0.108);
    hat.scale.multiplyScalar(1.1);
  }

  // helmet with the visor down, and a shield he can hardly see over
  buildRiotGear() {
    const shell = this.plainMaterial(0x141c30, 0.3, 0.35);
    const hat = new THREE.Group();
    const dome = this.mesh(new THREE.SphereGeometry(0.262, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), shell);
    dome.scale.set(0.98, 0.98, 1.05);
    const glass = this.mat(rimmed(new THREE.MeshStandardMaterial({
      color: 0x6a88a8, roughness: 0.22, metalness: 0.3, transparent: true, opacity: 0.28, envMap: Zombie.env, side: THREE.DoubleSide, depthWrite: false,
    }), 0.5, this.rimC));
    const visor = this.mesh(new THREE.SphereGeometry(0.29, 18, 8, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.42, Math.PI * 0.3), glass);
    visor.scale.set(1, 1, 1.05);
    hat.add(dome, visor);
    this.putOn(hat, 0.105);
    hat.scale.multiplyScalar(1.16);

    const shield = new THREE.Group(), R = 0.55;
    const plate = this.mesh(new THREE.CylinderGeometry(R, R, 0.86, 16, 1, true, -0.52, 1.04), glass);
    const sign = this.mesh(new THREE.CylinderGeometry(R + 0.004, R + 0.004, 0.13, 12, 1, true, -0.44, 0.88), this.mat(rimmed(new THREE.MeshStandardMaterial({
      map: policeSign(), roughness: 0.6, side: THREE.DoubleSide,
    }), 0.1, this.rimC)));
    sign.position.y = 0.2;
    shield.add(plate, sign);
    for (const y of [-0.43, 0.43]) {
      const edge = this.mesh(new THREE.TorusGeometry(R, 0.011, 6, 16, 1.04), shell);
      edge.rotation.set(Math.PI / 2, 0, Math.PI / 2 - 0.52);
      edge.position.y = y;
      shield.add(edge);
    }
    for (const a of [-0.52, 0.52]) {
      const edge = this.mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.86, 6), shell);
      edge.position.set(Math.sin(a) * R, 0, Math.cos(a) * R);
      shield.add(edge);
    }
    for (const o of shield.children) o.position.z -= R; // turn around its own middle
    this.corpse.strapAt('chest', shield, [0.09, this.corpse.frame.J.up + 1.14, 0.46]);
    shield.rotation.x = -this.hunch - 0.12; // upright, however he stoops
    this.shield = shield;
    this.shieldHits = 2;
  }

  // barely there
  thinOut() {
    this.thin = this.mats.filter((m) => m.userData.dissolve);
    for (const m of this.thin) { m.transparent = true; m.opacity = GHOSTLY; }
    this.corpse.root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  }

  buildPustules() {
    // glowing green boils across the swollen gut: it's going to pop
    this.pusMat = this.mat(rimmed(new THREE.MeshStandardMaterial({
      color: 0x8adf40, emissive: 0x5aff20, emissiveIntensity: 1.2, roughness: 0.25,
    }), 0.2, 0x80ff40));
    const belly = new THREE.Group();
    const geo = this.geo(new THREE.SphereGeometry(1, 10, 8));
    for (let i = 0; i < 26; i++) {
      const [x, y, z] = this.corpse.front(rand(0.93, 1.3), rand(-0.22, 0.22));
      const boil = new THREE.Mesh(geo, this.pusMat);
      const size = rand(0.007, 0.026);
      boil.scale.set(size, size, size * 0.8);
      const at = this.corpse.frame.J.spine;
      boil.position.set(x - at[0], y - at[1], z - at[2] - size * 0.25);
      belly.add(boil);
    }
    const glow = new THREE.Sprite(this.mat(new THREE.SpriteMaterial({
      map: GLOW_TEX, color: 0x60ff30, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.35,
    })));
    glow.scale.setScalar(0.95);
    glow.position.set(0, -0.02, 0.36);
    belly.add(glow);
    this.corpse.strap('spine', belly);
    this.bellyGlow = glow;
  }

  buildCup() {
    // the barista ghoul still carries a fresh cup
    const i = this.dangling[0] ? 1 : 0, s = i ? 1 : -1;
    const cup = new THREE.Group();
    const paper = this.mesh(new THREE.CylinderGeometry(0.034, 0.026, 0.09, 14), this.plainMaterial(0xe8e2d4, 0.7));
    const lid = this.mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.012, 14), this.plainMaterial(0x2a2420, 0.5));
    lid.position.y = 0.05;
    const sleeve = this.mesh(new THREE.CylinderGeometry(0.0335, 0.0305, 0.04, 14), this.plainMaterial(0x7a5230, 0.9));
    const steam = new THREE.Sprite(this.mat(new THREE.SpriteMaterial({
      map: GLOW_TEX, color: 0xfff4e0, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.35,
    })));
    steam.position.y = 0.11;
    steam.scale.setScalar(0.13);
    cup.add(paper, lid, sleeve, steam);
    cup.position.set(-s * 0.045, -0.095, 0.01);
    cup.rotation.x = Math.PI / 2;
    this.corpse.strap(`hand${i}`, cup);
    this.corpse.bones[`fingers${i}`].rotation.z = -s * 0.7;
  }

  // ---------- typed dismemberment ----------
  // Every landed letter can strip a part; the last letter takes the head.
  buildShedQueue() {
    const parts = ['hand0', 'hand1', 'elbow0', 'elbow1'];
    for (let i = parts.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [parts[i], parts[j]] = [parts[j], parts[i]];
    }
    this.shedQueue = [...parts, 'jaw'];
    if (this.leg) this.shedQueue.splice(this.leg - 1, 0, 'leg');
  }

  // takes the next part off and returns it, ready to be flung
  shed() {
    if (this.kind === 'ghost') return null;
    if (this.shield && --this.shieldHits <= 0) {
      const { shield } = this;
      this.shield = null;
      return shield;
    }
    if (this.shield) return null;
    if (this.hat?.parent) { // the hat goes first, obviously
      const { hat } = this;
      this.hat = null;
      return hat;
    }
    while (this.shedQueue.length) {
      const name = this.shedQueue.shift();
      if (name === 'leg') {
        const leg = this.topple();
        if (leg) return leg;
        continue;
      }
      const size = { hand: 0.03, elbow: 0.042, jaw: 0 }[name.replace(/\d/, '')] * Math.max(1, this.corpse.frame.b.arms);
      const part = this.corpse.sever(name, { size });
      if (part) return part; // or it flew off with the rest of the arm
    }
    return null;
  }

  // A leg shot from under it. It goes down and comes on along the ground.
  // Returns the leg.
  topple() {
    if (this.crawl || this.isBoss || !['walk', 'attack', 'knock'].includes(this.state)) return null;
    const i = this.motion.feet[0].u < 1 ? 1 : 0; // the one it stands on
    const leg = this.corpse.sever(`knee${i}`, { size: 0.055 * this.corpse.frame.b.legs });
    if (!leg) return null;
    this.motion.missing = i ? 1 : -1;
    this.setState('trip');
    return leg;
  }

  // does it take hold, or just hit?
  get grabs() { return !this.crawl && !this.armless && this.kind !== 'ghost'; }

  // nothing left to grab you with
  get armless() { return !this.corpse.has('hand0') && !this.corpse.has('hand1'); }

  get headless() { return !this.corpse.has('head'); }

  decapitate() { return this.kind === 'ghost' ? null : this.corpse.sever('head', { size: 0.05 * this.corpse.frame.b.neck }); }

  // ---------- canal spawn ----------
  // out of the canal, or out of a grave
  beginRise(grave = null) {
    this.way = grave;
    this.setState('rise');
    this.group.position.y = -1.75;
    this.splashed = false;
  }

  // ---------- other ways in ----------
  // through a door: { x, z } of a doorway that faces +x
  beginEnter(door) {
    this.way = door;
    this.heading = Math.PI / 2;
    this.group.position.set(door.x - 1.5 * this.scale, 0, door.z);
    this.label.visible = false;
    this.setState('enter');
  }

  // Head first out of a window, or over the parapet of a balcony. It gets up
  // again, they always do.
  beginDrop(ledge, window) {
    this.way = ledge;
    this.diving = window;
    this.heading = 1.05;
    this.group.position.set(ledge.x + (window ? -1.1 : 0.42), ledge.y, ledge.z);
    const go = window ? 0.35 : 1.7, land = go + Math.sqrt((2 * ledge.y) / 11);
    this.drop = { lean: window ? 0 : 0.95, go, land, up: land + rand(0.5, 0.9), end: land + 2.7, from: this.group.position.clone() };
    if (window) this.label.visible = false;
    this.setState('drop');
  }

  // ---------- the living ----------
  // Runs for its life past the player, x metres to the side.
  flee(x) {
    this.lane = x;
    this.setState('flee');
  }

  // somebody shouted: over here!
  called() {
    this.saved = true;
    this.speed *= 1.6;
    this.label.visible = false;
  }

  // Not fast enough. Goes down as one of the living and gets up as one of the
  // others.
  caught() {
    this.isSurvivor = false;
    this.kind = 'walker';
    this.label.visible = false;
    this.progress = 0;
    this.diving = false;
    this.heading = this.group.rotation.y;
    this.drop = { lean: 0, go: 0.01, land: 0.8, up: 2.6, end: 4.9, from: this.group.position.clone() };
    this.setState('drop');
    this.turned = 0;
  }

  // the colour goes, the eyes light up
  rot(dt) {
    const before = this.turned;
    this.turned = Math.min(1, before + dt / 2.4);
    const { flesh } = this.corpse;
    if (!before) {
      this.wasSkin = flesh.color.clone();
      this.deadSkin = new THREE.Color(pick(SKIN));
      this.eyeBase.set(KIND_STYLE.walker.eye).multiplyScalar(2.8);
      this.glowMat.color.set(KIND_STYLE.walker.eye);
      this.corpse.wound(1.4, 0.07, 0.08);
      this.corpse.wound(1.2, -0.05, 0.07);
    }
    const eyes = smooth(0.6, 1, this.turned);
    flesh.color.lerpColors(this.wasSkin, this.deadSkin, this.turned);
    flesh.userData.uniforms.bloody.value = this.turned;
    this.eyeMat.color.copy(this.eyeBase).multiplyScalar(eyes);
    this.glowMat.opacity = this.glowBase * eyes;
  }

  // over somebody who is in the way. high: how far up that takes it
  vault(high) {
    this.leap = high;
    this.setState('vault');
  }

  drawLabel(targeted) { this.wl.draw(this.progress, targeted); this.targeted = targeted; }

  // the middle of the skull
  headWorldPos(out) { return this.head.localToWorld(out.set(0, 0.09, 0)); }

  // where a thrown prop leaves the boss's hand
  handWorldPos(out) { return this.corpse.bones[this.corpse.has('hand1') ? 'hand1' : 'shoulder1'].getWorldPosition(out); }

  // the stump of the neck, and which way it points
  neckWorldPos(out, up) {
    up.set(0, 1, 0).applyQuaternion(this.corpse.bones.neck.getWorldQuaternion(new THREE.Quaternion()));
    return this.head.getWorldPosition(out);
  }

  // some point on the trunk
  fleshWorldPos(out) { return this.body.localToWorld(out.set(rand(-0.18, 0.18), rand(0, 0.55), rand(-0.12, 0.12))); }

  setState(s) {
    this.state = s;
    this.stateT = 0;
  }

  // a landed letter: flare the flesh, open a hole, jolt the body
  hit() {
    this.hitFlash = 1;
    const k = (this.kind === 'brute' ? 0.4 : 1) * (this.isBoss ? 0.5 : 1);
    this.motion.push({ cx: -1.5 * k, sx: -0.8 * k, cy: rand(-1.6, 1.6) * k, hx: -1.4 * k, hz: rand(-1, 1) * k });
    if (!this.isBoss && !this.thin && !this.shield) this.corpse.shoot();
  }

  die() {
    if (this.state === 'dying') return;
    this.setState('dying');
    this.label.visible = false;
  }

  // push: how hard, 1 is two metres
  knockback(push = 1) {
    this.setState('knock');
    this.shoved = push;
  }

  // carried along by what it stands on: the feet come, too
  ride(dx, dz) {
    for (const p of [this.group.position, this.motion.lastAt, ...this.motion.feet.flatMap((f) => [f.at, f.from])]) { p.x += dx; p.z += dz; }
  }

  // returns what happened in this frame, if anything did: 'strike' when its
  // attack lands, 'splash' when it breaks the canal surface, 'step' on a heavy
  // footfall, 'thud' on a heavier one, 'bang', 'burst' and 'smash' for what it
  // does to doors and windows, 'scream' and 'wave' for a scream
  update(dt, camPos, slow = 1) {
    this.held = Math.max(0, this.held - dt);
    // frozen ghouls move through syrup, but their deaths don't
    if (this.state !== 'dying') dt *= slow;
    this.t += dt;
    this.stateT += dt;
    const g = this.group;
    let event = null;
    if (this.prey && !(this.prey.state === 'flee' && !this.prey.saved)) { // lost it
      this.prey = null;
      this.speed = this.cruise ?? this.speed;
    }
    const goal = this.prey?.group.position ?? camPos;
    const toCam = new THREE.Vector3(goal.x, 0, goal.z).sub(new THREE.Vector3(g.position.x, 0, g.position.z));
    const dist = toCam.length();
    toCam.normalize();
    const bearing = Math.atan2(toCam.x, toCam.z);
    if (this.state === 'flee') this.heading = Math.atan2(camPos.x + this.lane - g.position.x, 6); // straight on, in its own lane
    if (['enter', 'drop', 'flee'].includes(this.state)) this.turn = this.heading - bearing;
    else if (this.state !== 'dying') this.turn *= Math.exp(-dt * 1.9);
    g.rotation.y = bearing + this.turn;
    toCam.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)); // it goes where it looks

    // the tag burns red when it's close enough to hurt
    const danger = !this.isBoss && !this.isSurvivor && !this.prey && dist < 6.5 && this.state !== 'dying';
    if (danger !== this.wl.danger) {
      this.wl.danger = danger;
      this.wl.draw(this.progress, !!this.targeted);
    }

    // a ghost shows its word every now and then, when you start on it, and for a
    // moment when you get it wrong
    if (this.thin) {
      this.recall = Math.max(0, this.recall - dt);
      const seen = 1.6 + this.word.length * 0.16, gone = seen + 3.4;
      this.shownT = (this.shownT + dt) % (gone + 0.6);
      const fade = this.recall > 0 ? 0 : Math.round((smooth(seen, seen + 1.6, this.shownT) - smooth(gone, gone + 0.6, this.shownT)) * 16) / 16;
      if (fade !== this.wl.fade) { this.wl.fade = fade; this.wl.draw(this.progress, !!this.targeted); }
    }

    // rags flutter in every state
    for (const rag of this.rags) {
      const p = rag.userData.phase;
      rag.rotation.x = Math.sin(this.t * 3.1 + p) * 0.3;
      rag.rotation.z = Math.sin(this.t * 2.3 + p * 1.7) * 0.2;
    }
    if (this.bellyGlow) this.bellyGlow.material.opacity = 0.25 + Math.max(0, Math.sin(this.t * 5.5)) * 0.25;

    if (this.coins) {
      const falling = this.state === 'dying';
      for (const c of this.coins) {
        const u = c.userData;
        if (falling) { // the debts scatter and drop
          u.vy = (u.vy ?? rand(0.5, 2)) - 9 * dt / this.scale;
          c.position.y = Math.max(0.01, c.position.y + u.vy * dt);
          c.position.x *= 1 + dt * 1.5;
          c.position.z *= 1 + dt * 1.5;
          continue;
        }
        u.a += u.sp * dt;
        c.position.set(Math.cos(u.a) * u.r, u.y + Math.sin(this.t * 1.3 + u.wob) * 0.12, Math.sin(u.a) * u.r);
        c.rotation.set(Math.PI / 2, 0, u.a + this.t * 2);
      }
    }
    if (this.aura) {
      this.aura.material.opacity = this.state === 'dying'
        ? Math.max(0, this.aura.material.opacity - dt) : 0.45 + Math.sin(this.t * 2.2) * 0.15;
    }

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 6);
      for (const m of this.hitMats) m.userData.hit.value = this.hitFlash * this.hitFlash;
    }

    if (this.turned >= 0 && this.turned < 1 && this.stateT > 1) this.rot(dt);

    const forward = (v) => { g.position.x += toCam.x * v * dt; g.position.z += toCam.z * v * dt; };
    const p = this.stateT;
    switch (this.state) {
      case 'rise': {
        // haul itself dripping over the edge of the canal, onto the street
        if (!this.splashed && p > 0.12) { this.splashed = true; event = 'splash'; }
        g.position.y = p < 1.35 ? -1.75 + 2 * (0.35 * smooth(0.1, 0.6, p) + 0.65 * smooth(0.55, 1.35, p)) : 0.25 * (1 - smooth(1.45, 2.05, p));
        if (p > 1.2 && !this.way) g.position.x += (11.7 - g.position.x) * 3 * smooth(1.2, 1.6, p) * dt;
        if (p > 2.1) { g.position.y = 0; this.setState('walk'); }
        break;
      }
      case 'enter': {
        // hammers on the door, and then there is no door
        const beat = p % 0.5 < (p - dt) % 0.5;
        if (p < 1.2) { if (beat || p === dt) event = 'bang'; break; }
        if (p - dt < 1.2) event = 'burst';
        this.pace += (Math.max(this.speed, 1) - this.pace) * (1 - Math.exp(-dt * 4));
        forward(this.pace);
        if (g.position.x > this.way.x + 0.1) this.label.visible = true;
        if (g.position.x > this.way.x + 1.4) this.setState('walk');
        break;
      }
      case 'drop': {
        const { lean, go, land, end, from } = this.drop, dir = this.diving ? 3.4 : 1.5;
        if (this.diving && p >= go && p - dt < go) { event = 'smash'; this.label.visible = true; }
        const q = p - go, over = this.diving ? 1 : 0.45 * smooth(lean, go, p);
        if (p < land) {
          const out = (this.diving ? 3.2 * p : over) + Math.max(0, q) * dir;
          g.position.x = from.x + Math.sin(this.heading) * out;
          g.position.z = from.z + Math.cos(this.heading) * (this.diving ? Math.max(0, out - 1.6) : out);
          g.position.y = Math.max(0, from.y - 5.5 * Math.max(0, q) ** 2);
        } else {
          if (p - dt < land) event = 'thud';
          g.position.y = 0;
          forward(1.1 * Math.exp(-(p - land) * 7));
        }
        this.pace = 0;
        if (p >= end) { this.label.visible = true; this.setState('walk'); }
        break;
      }
      case 'flee': {
        this.pace += (this.speed - this.pace) * (1 - Math.exp(-dt * 4));
        forward(this.pace);
        if (g.position.z > camPos.z + 1.5) { this.dead = true; event = 'safe'; }
        break;
      }
      case 'vault': {
        const q = p / 0.95;
        g.position.y = this.leap * 4 * q * (1 - q);
        forward(Math.max(this.speed * 1.15, 2.2));
        if (q >= 1) { g.position.y = 0; this.pace = this.speed * 0.5; this.setState('walk'); }
        break;
      }
      case 'walk': {
        const reach = this.crawl ? 2.3 : this.kind === 'brute' ? 3.2 : this.kind === 'runner' ? 2.9 : 2.7;
        let want = this.speed * (this.crawl ? 0.92 : 1.04);
        if (this.held > 0) want = dist < reach + 0.4 ? 0 : want * 0.4; // walking into a hail of bullets
        if (this.prey?.held > 0) want = Math.min(want, this.prey.pace * 0.95);
        this.pace += (want - this.pace) * (1 - Math.exp(-dt * 3)); // nobody starts at full speed
        forward(this.pace * (this.thin ? 1 : this.motion.surge(dt)));
        if (dist < this.screams[0]) { this.screams.shift(); this.setState('scream'); event = 'scream'; }
        // drift toward the middle of the street, plus a drunken sideways stagger
        g.position.x += (camPos.x - g.position.x) * 0.06 * dt;
        if (!this.crawl) g.position.x += Math.sin(this.t * 0.6 + this.seed) * (this.kind === 'runner' ? 0.45 : 0.22) * dt;
        if (this.prey) { if (dist < 1.5 && !(this.prey.held > 0)) { event = 'catch'; this.setState('attack'); } break; }
        // without arms it has to get close enough to bite
        if (this.held <= 0 && dist < (this.armless ? reach * 0.62 : reach)) this.setState('attack');
        break;
      }
      case 'scream': {
        this.pace = 0;
        if (Math.floor(p / 0.8) !== Math.floor((p - dt) / 0.8)) event = 'wave';
        if (p > 5) this.setState('walk');
        break;
      }
      case 'trip': {
        forward(this.pace * 0.6 * (1 - smooth(0, 0.7, p)));
        if (p > 0.95) {
          this.crawl = true;
          this.pace = 0;
          this.speed *= this.armless ? 0.4 : 0.65;
          this.trail = 6; // seconds it goes on bleeding
          this.motion.goDown();
          this.setState('walk');
        }
        break;
      }
      case 'attack': {
        if (this.held > 0 && !this.isBoss) { this.setState('walk'); break; } // thinks better of it
        const q = p / (this.kind === 'brute' ? 1.35 : 1);
        if (!this.isBoss) forward(1.1 * smooth(0.25, 0.45, q)); // falls towards you
        if (q >= 0.55) { this.pace = 0; if (dist < 6 || this.isBoss) event = 'strike'; else this.setState('walk'); }
        break;
      }
      case 'knock': {
        // stumbles back two metres
        const q = Math.min(p / 0.75, 1);
        forward(-36 * this.shoved * (this.kind === 'brute' ? 0.5 : 1) * q * (1 - q) ** 2);
        this.pace = 0;
        if (q === 1) this.setState('walk');
        break;
      }
      case 'dying': {
        if (g.position.y > (this.sink ? 0 : 0.3) && !this.thin && !this.splashed) { // shot in mid-air, or off a balcony
          this.sink = (this.sink ?? 0) + 11 * dt;
          g.position.y = Math.max(0, g.position.y - this.sink * dt);
          g.position.x += (this.drop ? 1.7 : 0) * dt;
          if (g.position.y === 0) event = 'thud';
        } else forward(-(this.crawl ? 0.5 : 1.7) * Math.exp(-p * 5));
        // burn away from a noise front: flesh chars, embers glow, then it's gone
        const burn = Math.min(1, Math.max(0, (p - 0.65) / 1.1));
        if (!this.thin) for (const m of this.burnMats) m.userData.dissolve.value = burn * 1.02;
        this.eyeMat.color.setScalar(0).lerp(this.eyeBase, 1 - Math.min(1, p * 2));
        this.glowMat.opacity = this.glowBase * (1 - Math.min(1, p * 2));
        if (this.pusMat) this.pusMat.emissiveIntensity = 1.2 * (1 - burn);
        this.shadow.scale.setScalar(1 - burn);
        if (this.thin) { // it just goes
          for (const m of this.thin) m.opacity = GHOSTLY * Math.max(0, 1 - p / 1.1);
          g.position.y += dt * 1.4;
        }
        if (p > (this.thin ? 1.1 : 1.85)) this.dead = true;
        break;
      }
      case 'throw': { // boss hurls something: wind up overhead, whip forward
        if (p >= 0.46 && !this.thrown) { this.thrown = true; event = 'throw'; }
        if (p >= 0.75) { this.thrown = false; this.setState('idle'); }
        break;
      }
      case 'stagger':
        if (p >= 0.5) this.setState('idle');
        break;
    }

    // up close, the tag comes down to where it can still be read
    const tag = Math.min(this.labelHeight(), (1.6 + dist * 0.34) / this.scale);
    this.label.position.y += (tag - this.label.position.y) * (1 - Math.exp(-dt * 5));
    if (!this.isBoss) this.corpse.detail(dist < (this.corpse.near ? 9 : 8) && this.rank < 5, !this.thin && this.rank < 8);

    // everything above moves the ghoul; its limbs keep up on their own
    const eyes = 1.75 * RIG * this.scale;
    const look = Math.atan2((this.crawl ? 0.45 : eyes) - camPos.y, Math.max(dist, 1.5));
    const landed = this.motion.update(dt, { dist, look });
    if (this.state === 'grab') {
      // its face goes where the clutch says, the rest hangs from that
      g.updateMatrixWorld(true);
      g.position.add(this.clutch.face.clone().sub(this.headWorldPos(new THREE.Vector3())).multiplyScalar(1 - Math.exp(-dt * 16 * smooth(-0.1, 0.4, p))));
    } else if (!['rise', 'dying', 'drop', 'vault'].includes(this.state)) {
      const over = this.thin ? 0.34 + Math.sin(this.t * 1.3) * 0.08 : this.floor;
      g.position.y = over + (g.position.y - over) * Math.exp(-dt * 7);
    }
    // eyes this close would blind you
    const glare = this.state === 'grab' ? 0.22 : 1;
    if (this.state !== 'dying' && Math.abs(glare - this.glare) > 0.005) {
      this.glare += (glare - this.glare) * (1 - Math.exp(-dt * 8));
      this.glowMat.opacity = this.glowBase * this.glare;
      this.eyeMat.color.copy(this.eyeBase).multiplyScalar(this.glare);
    }
    this.shadow.visible = !this.thin && g.position.y < 0.3 + this.floor;
    // brutes shake the street with every footfall
    if (landed && ((this.kind === 'brute' && this.state === 'walk') || this.boss === 'horror')) event = 'step';
    return event;
  }

  dispose(scene) {
    scene.remove(this.group);
    this.wl.dispose();
    this.corpse.dispose();
    for (const geo of this.geos) geo.dispose();
    for (const mat of this.mats) mat.dispose();
  }
}
