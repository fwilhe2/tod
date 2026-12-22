import * as THREE from 'three';
import { radialCanvas } from './textures.js';
import { WordLabel } from './label.js';
import { rimmed } from './surfaces.js';
import { Corpse, FACES_OF } from './corpse.js';
import { headScale, eyePosition } from './anatomy.js';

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

// the bodies are sculpted at natural size; the dead of this town are larger
const RIG = 1.3;

// per-kind look: eye colour, rim colour, label accent
const KIND_STYLE = {
  walker: { eye: 0xc8d86a, rim: 0x9aa8b8 },
  runner: { eye: 0xff5a2a, rim: 0xc89080 },
  crawler: { eye: 0xd8e070, rim: 0x9aa8b8 },
  bloater: { eye: 0x9aff40, rim: 0x80ff40, accent: 'rgba(150,255,90,0.75)' },
  brute: { eye: 0xffd040, rim: 0xb0a080, accent: 'rgba(255,170,60,0.6)' },
};

export class Zombie {
  static env = null; // reflection map for the bosses' gold and steel, set by main

  // opts: { kind, boss, tint, special }
  constructor(word, x, z, speed, opts = {}) {
    this.word = word;
    this.boss = opts.boss ?? null;   // 'gondolier' | 'chef' | 'chancellor'
    this.isBoss = !!this.boss;
    this.kind = this.isBoss ? 'boss' : opts.kind ?? 'walker';
    this.special = opts.special ?? null; // 'coffee': amber-eyed barista ghoul, heals on kill
    this.progress = 0;
    this.speed = speed;
    this.state = 'walk'; // walk | rise | attack | knock | dying | idle | stagger | throw
    this.stateT = 0;
    this.dead = false;   // fully finished, safe to remove
    this.t = rand(0, 10);
    const baseScale = this.isBoss ? 3.0 : this.kind === 'brute' ? 1.42 : 1;
    this.scale = baseScale * (this.isBoss ? 1 : rand(0.92, 1.1));
    this.seed = rand(0, 100);
    this.damage = this.kind === 'brute' ? 2 : 1;
    this.crawl = this.kind === 'crawler';

    // every corpse reanimated a little differently
    this.hunch = this.kind === 'runner' ? rand(0.6, 0.75)
      : this.crawl ? 1.32
      : this.kind === 'brute' ? rand(0.2, 0.32)
      : rand(0.32, 0.55);
    this.pose = {
      armMode: this.kind === 'runner' || this.crawl ? 0 : pick([0, 0, 1, 2]), // 0: both reach; 1/2: one hangs dead
      dragLeg: Math.random() < 0.5 ? 0 : 1,
      headTilt: rand(0.2, 0.5) * (Math.random() < 0.5 ? -1 : 1),
      twist: rand(-0.14, 0.14),      // permanent spine twist
      gait: rand(0.85, 1.15),
      reach: [rand(-0.35, 0.1), rand(-0.35, 0.1)], // uneven arm heights
    };
    this.twitchT = rand(1.5, 4);
    this.twitchDur = 0;
    this.twitchSign = 1;

    this.geos = [];
    this.mats = [];

    // body type: most are ordinary corpses, some bloated, some starved
    this.build = this.boss === 'chef' ? 'bloated' : this.isBoss ? 'normal'
      : this.kind === 'runner' ? 'gaunt'
      : this.kind === 'bloater' ? 'bloater'
      : this.kind === 'brute' ? 'brute'
      : pick(['normal', 'normal', 'bloated', 'gaunt']);

    const style = KIND_STYLE[this.kind] ?? KIND_STYLE.walker;
    const bossRim = { gondolier: 0x4a90ff, chef: 0xff7020, chancellor: 0xc01818 }[this.boss];
    const skinColor = opts.tint ?? (this.kind === 'bloater' ? 0x8a9a5a : pick(SKIN));
    const rimC = bossRim ?? (this.special === 'coffee' ? 0xffb040 : style.rim);
    const rimK = this.isBoss ? 0.32 : this.kind === 'bloater' ? 0.3 : 0.22;
    this.rimC = rimC;
    const eyeColor = this.boss === 'chancellor' ? 0xff4030 : this.boss === 'gondolier' ? 0x60b0ff
      : this.boss === 'chef' ? 0xff8020 : this.special === 'coffee' ? 0xffc040 : style.eye;
    this.eyeBase = new THREE.Color(eyeColor).multiplyScalar(this.isBoss ? 2 : 2.8);
    this.eyeMat = this.mat(new THREE.MeshBasicMaterial({ color: this.eyeBase.clone() }));
    this.glowMat = this.mat(new THREE.SpriteMaterial({
      map: GLOW_TEX, color: eyeColor, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: this.isBoss ? 0.9 : 0.75,
    }));
    this.glowBase = this.glowMat.opacity;

    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(this.scale);
    this.group = g;

    this.corpse = new Corpse(this.dress(skinColor, rimK, rimC), (m) => this.mat(m));
    this.corpse.root.scale.setScalar(RIG);
    g.add(this.corpse.root);
    this.hitMats = this.mats.filter((m) => m.userData.hit);
    this.hitFlash = 0;
    const bones = this.corpse.bones, pair = (name) => [bones[name + 0], bones[name + 1]];
    Object.assign(this, { body: bones.body, head: bones.head, jaw: bones.jaw });
    Object.assign(this, { shoulders: pair('shoulder'), elbows: pair('elbow'), hands: pair('hand'), hips: pair('hip'), knees: pair('knee') });
    this.standY = this.crawl ? 0.32 : bones.body.position.y;
    this.dangling = [this.pose.armMode === 1, this.pose.armMode === 2]; // limp instead of reaching
    this.rags = [];
    if (this.crawl) for (const i of [0, 1]) this.corpse.sever(`knee${i}`, { size: 0.055, keep: false });

    for (const s of [-1, 1]) {
      const glow = new THREE.Sprite(this.glowMat);
      glow.position.set(...eyePosition(this.corpse.frame.b, s));
      glow.scale.setScalar(this.isBoss ? 0.05 : 0.085);
      this.head.add(glow);
    }
    if (this.boss === 'chancellor') this.buildChancellor();
    if (this.boss === 'gondolier') this.buildGondolier();
    if (this.boss === 'chef') this.buildChef();
    if (this.kind === 'brute') this.buildHardHat();
    if (this.kind === 'bloater') this.buildPustules();
    if (this.special === 'coffee') this.buildCup();
    this.buildShedQueue();

    const shadow = new THREE.Mesh(SHADOW_GEO, SHADOW_MAT);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    shadow.renderOrder = 1;
    if (this.crawl) shadow.scale.set(1, 1.5, 1);
    g.add(shadow);
    this.shadow = shadow;

    this.wl = new WordLabel(word, this.special === 'coffee' ? 'rgba(255,196,96,0.8)' : style.accent ?? null);
    this.label = this.wl.sprite;
    const heights = this.crawl ? CRAWL_LABEL_HEIGHTS : LABEL_HEIGHTS;
    this.label.position.set(0, heights[labelSlot++ % heights.length] / (this.kind === 'brute' ? 1.25 : 1), 0);
    this.baseLabelW = this.wl.baseW;
    g.add(this.label);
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
      face: this.isBoss ? 0 : pick(FACES_OF[build]),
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
    if (this.kind === 'runner') look.shoes = null; // ran out of them
    if (this.kind === 'bloater') look.shirt.part = 'crop';
    if (this.kind === 'brute') Object.assign(look.shirt, { part: 'vest', color: 0xffffff, pattern: 'plain', buttons: 0, cuts: [0, 0.05, 0.2] });
    if (this.crawl) { look.trousers.cuts = [0, rand(0.3, 0.38), rand(0.3, 0.38)]; look.shoes = null; }
    const whole = { cuts: [-0.06, -0.06, -0.06], holes: 0.1 };
    if (this.boss === 'chancellor') {
      const suit = { color: 0x2a2c3c, pattern: 'pinstripe', patternColor: 0x8a8a9c, roughness: 0.75, ...whole };
      Object.assign(look, { shirt: { part: 'coat', ...suit }, trousers: { part: 'trousers', ...suit } });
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
    this.corpse.lay('apron', apron, (u, v) => [u * (v < 0.25 ? 0.1 + v * 0.32 : 0.18), up + 1.36 - v * 0.8], { across: 12, down: 26, lift: 0.014, rigid: true });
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
    const ridge = this.mesh(new THREE.CapsuleGeometry(0.03, 0.3, 4, 8), yellow);
    ridge.rotation.x = Math.PI / 2;
    ridge.position.y = 0.21;
    const brim = this.mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 24), yellow);
    brim.scale.set(0.93, 1, 1.12);
    brim.position.z = 0.03;
    hat.add(dome, ridge, brim);
    hat.rotation.set(-0.12, 0, rand(-0.15, 0.15));
    this.putOn(hat, 0.13);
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
  }

  // takes the next part off and returns it, ready to be flung
  shed() {
    if (this.hat?.parent) { // the hat goes first, obviously
      const { hat } = this;
      this.hat = null;
      return hat;
    }
    while (this.shedQueue.length) {
      const name = this.shedQueue.shift();
      const size = { hand: 0.03, elbow: 0.042, jaw: 0 }[name.replace(/\d/, '')] * Math.max(1, this.corpse.frame.b.arms);
      const part = this.corpse.sever(name, { size });
      if (part) return part; // or it flew off with the rest of the arm
    }
    return null;
  }

  get headless() { return !this.corpse.has('head'); }

  decapitate() { return this.corpse.sever('head', { size: 0.05 * this.corpse.frame.b.neck }); }

  // ---------- canal spawn ----------
  beginRise() {
    this.setState('rise');
    this.group.position.y = -1.75;
    this.splashed = false;
  }

  drawLabel(targeted) { this.wl.draw(this.progress, targeted); this.targeted = targeted; }

  // the middle of the skull
  headWorldPos(out) { return this.head.localToWorld(out.set(0, 0.09, 0)); }

  // where a thrown prop leaves the boss's hand
  handWorldPos(out) { return (this.corpse.has('hand1') ? this.hands[1] : this.shoulders[1]).getWorldPosition(out); }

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

  // a landed letter: flare the flesh and jolt the body
  hit() {
    this.hitFlash = 1;
    this.flinch = this.kind === 'brute' ? 0.45 : 1;
  }

  die() {
    if (this.state === 'dying') return;
    this.setState('dying');
    this.label.visible = false;
  }

  knockback() {
    this.setState('knock');
    this.progress = 0;
    this.drawLabel(false);
  }

  // returns 'strike' the frame its attack lands, 'splash' when it breaks the
  // canal surface, 'step' on a heavy footfall
  update(dt, camPos, slow = 1) {
    // frozen ghouls move through syrup, but their deaths don't
    if (this.state !== 'dying') dt *= slow;
    this.t += dt;
    this.stateT += dt;
    const g = this.group;
    let event = null;
    const toCam = new THREE.Vector3(camPos.x, 0, camPos.z).sub(new THREE.Vector3(g.position.x, 0, g.position.z));
    const dist = toCam.length();
    toCam.normalize();
    g.rotation.y = Math.atan2(toCam.x, toCam.z);

    // the tag burns red when it's close enough to hurt
    const danger = !this.isBoss && dist < 6.5 && this.state !== 'dying';
    if (danger !== this.wl.danger) {
      this.wl.danger = danger;
      this.wl.draw(this.progress, !!this.targeted);
    }

    // rags flutter in every state
    for (const rag of this.rags) {
      const p = rag.userData.phase;
      rag.rotation.x = Math.sin(this.t * 3.1 + p) * 0.3;
      rag.rotation.z = Math.sin(this.t * 2.3 + p * 1.7) * 0.2;
    }
    if (this.bellyGlow) this.bellyGlow.material.opacity = 0.25 + Math.max(0, Math.sin(this.t * 5.5)) * 0.25;

    const ok = () => true;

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

    switch (this.state) {
      case 'rise': {
        // clamber dripping out of the canal, over the quay, onto the street
        const p = this.stateT;
        if (!this.splashed && p > 0.12) { this.splashed = true; event = 'splash'; }
        if (p < 1.3) {
          const q = p / 1.3;
          this.group.position.y = -1.75 + q * 2.0; // up onto the kerb
          this.body.rotation.x = this.hunch + 0.9 * (1 - q); // unfolding upright
          for (const i of [0, 1]) {
            this.shoulders[i].rotation.x = -2.6 + q * (Math.PI / 2 + 1.1); // arms haul upward
          }
          if (ok(this.head)) this.head.rotation.x = -0.3 + q * 0.5; // face tips up first
        } else if (p < 2.1) {
          const q = (p - 1.3) / 0.8;
          this.group.position.y = 0.25 * (1 - q); // step down off the kerb
          this.group.position.x += (11.7 - this.group.position.x) * 3 * dt;
          this.body.rotation.x = this.hunch;
          const w = this.t * 5;
          this.hips[0].rotation.x = Math.sin(w) * 0.4;
          this.hips[1].rotation.x = -Math.sin(w) * 0.4;
        } else {
          this.group.position.y = 0;
          this.setState('walk');
        }
        break;
      }
      case 'walk': {
        if (this.kind === 'runner') event = this.animRun(dt, toCam, camPos, ok);
        else if (this.crawl) this.animCrawl(dt, toCam, camPos, ok);
        else event = this.animShamble(dt, toCam, camPos, ok);
        const reach = this.kind === 'brute' ? 3.2 : this.crawl ? 2.3 : this.kind === 'runner' ? 2.9 : 2.7;
        if (dist < reach) this.setState('attack');
        break;
      }
      case 'attack': {
        // wind up then lunge
        const p = this.stateT / (this.kind === 'brute' ? 1.35 : 1);
        if (p < 0.35) {
          this.body.rotation.x = this.hunch - p * 1.0;                // rear back
          if (ok(this.jaw)) this.jaw.rotation.x = 0.55 + p * 1.6;     // gape
          for (const i of [0, 1]) {
            this.shoulders[i].rotation.x = -Math.PI / 2 - p * 1.8;    // arms up
            this.shoulders[i].rotation.z = (i === 0 ? -1 : 1) * p * 1.1; // spread wide
          }
        } else if (p < 0.55) {
          const q = p - 0.35;
          this.body.rotation.x = this.hunch - 0.35 + q * 5.5;         // lunge forward
          if (ok(this.jaw)) this.jaw.rotation.x = Math.max(0.15, 1.11 - q * 4.5); // jaw snaps shut
          for (const i of [0, 1]) {
            this.shoulders[i].rotation.x = -Math.PI / 2 - 0.63 + q * 5;
            this.shoulders[i].rotation.z = (i === 0 ? -1 : 1) * Math.max(0.1, 0.385 - q * 1.5); // clamp inward
          }
        } else {
          this.body.rotation.x = this.hunch;
          if (ok(this.jaw)) this.jaw.rotation.x = 0.55;
          this.shoulders[0].rotation.z = 0;
          this.shoulders[1].rotation.z = 0;
          event = 'strike';
        }
        break;
      }
      case 'knock': {
        const k = this.kind === 'brute' ? 0.5 : 1;
        const away = 7.5 * k * (1 - Math.min(this.stateT / 0.6, 1));
        g.position.x -= toCam.x * away * dt;
        g.position.z -= toCam.z * away * dt;
        this.body.rotation.x = this.hunch - 0.5 * (1 - this.stateT / 0.6);
        this.shoulders[0].rotation.z = Math.sin(this.stateT * 20) * 0.3;
        this.shoulders[1].rotation.z = -Math.sin(this.stateT * 20) * 0.3;
        if (this.stateT >= 0.6) {
          this.body.rotation.x = this.hunch;
          this.shoulders[0].rotation.z = 0;
          this.shoulders[1].rotation.z = 0;
          this.setState('walk');
        }
        break;
      }
      case 'dying': {
        const p = this.stateT;
        if (this.crawl) {
          this.body.rotation.x = this.hunch + Math.min(p * 2, 0.25); // slumps flat
          this.body.position.y = Math.max(0.15, this.standY - p * 0.4);
        } else {
          this.body.rotation.x = this.hunch - Math.min(p * 3.2, Math.PI / 2); // topple backward
        }
        g.position.x -= toCam.x * 2.5 * dt;
        g.position.z -= toCam.z * 2.5 * dt;
        // limbs splay, knees buckle, head lolls aside, jaw drops
        const s = Math.min(p * 2, 1);
        this.shoulders[0].rotation.z = -s * 1.2;
        this.shoulders[1].rotation.z = s * 1.2;
        this.knees[0].rotation.x = 0.15 + s * 1.1;
        this.knees[1].rotation.x = 0.15 + s * 0.8;
        if (ok(this.head)) this.head.rotation.z = this.pose.headTilt + s * 0.6;
        if (ok(this.jaw)) this.jaw.rotation.x = 0.55 + s * 0.6;
        // burn away from a noise front: flesh chars, embers glow, then it's gone
        const burn = Math.min(1, Math.max(0, (p - 0.4) / 1.1));
        for (const m of this.burnMats) m.userData.dissolve.value = burn * 1.02;
        this.eyeMat.color.setScalar(0).lerp(this.eyeBase, 1 - Math.min(1, burn * 2));
        this.glowMat.opacity = this.glowBase * (1 - Math.min(1, burn * 2));
        if (this.pusMat) this.pusMat.emissiveIntensity = 1.2 * (1 - burn);
        this.shadow.scale.setScalar(1 - burn);
        if (p > 1.6) this.dead = true;
        break;
      }
      case 'idle': { // boss loiter
        const w = this.t * 1.6;
        this.body.position.y = this.standY + Math.sin(w) * 0.03;
        this.body.rotation.x = this.hunch * 0.7;
        this.body.rotation.z = this.pose.twist + Math.sin(w * 0.7) * 0.05;
        this.shoulders[0].rotation.x = -Math.PI / 2 + Math.sin(w) * 0.1;
        this.shoulders[1].rotation.x = this.prop ? -0.5 + Math.sin(w) * 0.1 : -Math.PI / 2 - Math.sin(w) * 0.1;
        this.shoulders[0].rotation.z = 0;
        this.shoulders[1].rotation.z = 0;
        if (ok(this.head)) this.head.rotation.z = this.pose.headTilt * 0.5 + Math.sin(w * 0.4) * 0.1;
        if (ok(this.jaw)) this.jaw.rotation.x = 0.4 + Math.sin(w * 1.3) * 0.15;
        break;
      }
      case 'throw': { // boss hurls something: wind up overhead, whip forward
        const p = this.stateT;
        const arm = this.shoulders[1];
        if (p < 0.35) {
          arm.rotation.x = -0.5 - (p / 0.35) * 2.6;
          this.body.rotation.x = this.hunch * 0.7 - p * 0.6;
        } else if (p < 0.55) {
          const q = (p - 0.35) / 0.2;
          arm.rotation.x = -3.1 + q * 2.4;
          this.body.rotation.x = this.hunch * 0.7 - 0.21 + q * 0.5;
          if (!this.thrown) { this.thrown = true; event = 'throw'; }
        } else {
          this.thrown = false;
          this.setState('idle');
        }
        break;
      }
      case 'stagger': {
        this.body.rotation.x = this.hunch * 0.7 - 0.6 * Math.sin(Math.min(this.stateT / 0.5, 1) * Math.PI);
        this.body.rotation.z = Math.sin(this.stateT * 22) * 0.08 * (1 - this.stateT / 0.5);
        if (ok(this.jaw)) this.jaw.rotation.x = 1.0;
        if (this.stateT >= 0.5) { this.body.rotation.z = 0; this.setState('idle'); }
        break;
      }
    }

    // bullet flinch: snap backwards, recover over a fraction of a second
    if (this.flinch > 0) {
      this.flinch = Math.max(0, this.flinch - dt * 5);
      const f = this.flinch * this.flinch;
      this.body.rotation.x -= f * 0.35;
      this.body.rotation.z += f * 0.15 * Math.sin(this.seed);
      if (ok(this.head)) this.head.rotation.x -= f * 0.5;
    }

    // reanimated nerves: sudden head-snap / shoulder-jerk twitches
    if (this.state === 'walk' || this.state === 'idle') {
      this.twitchT -= dt;
      if (this.twitchT <= 0) {
        this.twitchT = rand(1.6, 4.5);
        this.twitchDur = 0.2;
        this.twitchSign = Math.random() < 0.5 ? -1 : 1;
      }
      if (this.twitchDur > 0) {
        this.twitchDur -= dt;
        const k = Math.sin(Math.max(this.twitchDur, 0) / 0.2 * Math.PI);
        if (ok(this.head)) this.head.rotation.z += k * 0.45 * this.twitchSign;
        this.shoulders[this.twitchSign < 0 ? 0 : 1].rotation.x += k * 0.4;
      }
    }
    return event;
  }

  // the classic: lurch on each step instead of gliding (mean ≈ base speed)
  animShamble(dt, toCam, camPos, ok) {
    const g = this.group;
    const cad = (2.6 + this.speed * 2.4) * this.pose.gait * (this.kind === 'brute' ? 0.7 : 1);
    const prevW = this.walkW ?? 0;
    this.walkW = prevW + dt * cad;
    const w = this.walkW;
    const surge = 0.5 + 0.85 * Math.abs(Math.sin(w));
    const sp = this.speed * surge;
    g.position.x += toCam.x * sp * dt;
    g.position.z += toCam.z * sp * dt;
    // drift toward center of street, plus a drunken sideways stagger
    g.position.x += (camPos.x - g.position.x) * 0.06 * dt;
    g.position.x += Math.sin(this.t * 0.6 + this.seed) * 0.25 * dt;

    // no lively bounce — a sagging dip on each step
    this.body.position.y = this.standY - 0.02 - Math.abs(Math.cos(w)) * 0.05;
    this.body.rotation.x = this.hunch + Math.sin(w) * 0.06;
    this.body.rotation.z = this.pose.twist + Math.sin(w * 0.5) * 0.1 + Math.sin(this.t * 0.7 + this.seed) * 0.06;
    this.body.rotation.y = this.pose.twist * 0.8 + Math.sin(this.t * 0.5 + this.seed) * 0.05;

    // one leg steps, the other stiffly drags behind
    const a = 1 - this.pose.dragLeg, b = this.pose.dragLeg;
    this.hips[a].rotation.x = Math.sin(w) * 0.5;
    this.knees[a].rotation.x = 0.12 + Math.max(0, Math.sin(w + 1.7)) * 0.85;
    this.hips[b].rotation.x = -Math.sin(w) * 0.18 - 0.12;
    this.knees[b].rotation.x = 0.3;

    for (const i of [0, 1]) {
      if (this.dangling[i]) {
        // dead arm swings passively
        this.shoulders[i].rotation.x = -0.15 + Math.sin(w + i) * 0.09;
        if (ok(this.elbows[i])) this.elbows[i].rotation.x = -0.12;
      } else {
        // reaching arm bobs limply, fingers grasping
        this.shoulders[i].rotation.x = -Math.PI / 2 + this.pose.reach[i] + Math.sin(w * 0.5 + i * 1.3) * 0.12;
        if (ok(this.elbows[i])) this.elbows[i].rotation.x = -0.3 + Math.sin(w * 0.5 + i) * 0.1;
        if (ok(this.hands[i])) this.hands[i].rotation.x = -0.8 + Math.sin(this.t * 3 + i * 2) * 0.25;
      }
    }

    // head lolls, jaw hangs and works slowly, snaps when close
    if (ok(this.head)) {
      this.head.rotation.z = this.pose.headTilt + Math.sin(this.t * 0.9 + this.seed) * 0.16;
      this.head.rotation.x = 0.24 + Math.sin(this.t * 0.6 + this.seed) * 0.1;
    }
    if (ok(this.jaw)) this.jaw.rotation.x = 0.55 + Math.sin(this.t * 1.7 + this.seed) * 0.2;
    // brutes shake the street (event fires once per footfall)
    if (this.kind === 'brute' && Math.floor(prevW / Math.PI) !== Math.floor(w / Math.PI)) return 'step';
    return null;
  }

  // sprinters: pitched forward, arms flailing back, knees pumping
  animRun(dt, toCam, camPos, ok) {
    const g = this.group;
    const w = this.t * 11 * this.pose.gait;
    const sp = this.speed * (0.85 + 0.3 * Math.abs(Math.sin(w)));
    g.position.x += toCam.x * sp * dt;
    g.position.z += toCam.z * sp * dt;
    g.position.x += (camPos.x - g.position.x) * 0.08 * dt;
    g.position.x += Math.sin(this.t * 1.3 + this.seed) * 0.6 * dt; // zig-zag

    this.body.position.y = this.standY - 0.04 + Math.abs(Math.sin(w)) * 0.09;
    this.body.rotation.x = this.hunch + Math.sin(w * 2) * 0.05;
    this.body.rotation.z = Math.sin(w) * 0.12;
    this.body.rotation.y = Math.sin(w) * 0.15;
    for (const i of [0, 1]) {
      const s = i === 0 ? 1 : -1;
      this.hips[i].rotation.x = Math.sin(w) * 0.95 * s - 0.25;
      this.knees[i].rotation.x = 0.4 + Math.max(0, Math.sin(w * s + 1.5)) * 1.3;
      // arms thrown forward, clawing at the air
      this.shoulders[i].rotation.x = -Math.PI / 2 - 0.4 + Math.sin(w + i * Math.PI) * 0.7;
      this.shoulders[i].rotation.z = s * -0.25;
      if (ok(this.elbows[i])) this.elbows[i].rotation.x = -0.5 + Math.sin(w + i) * 0.3;
    }
    if (ok(this.head)) {
      this.head.rotation.x = -0.35 + Math.sin(w * 2) * 0.08; // face up, eyes on you
      this.head.rotation.z = Math.sin(w) * 0.2;
    }
    if (ok(this.jaw)) this.jaw.rotation.x = 0.85 + Math.sin(this.t * 9) * 0.25; // shrieking
    return null;
  }

  // legless: drag the torso along the setts hand over hand
  animCrawl(dt, toCam, camPos, ok) {
    const g = this.group;
    const w = this.t * (3.2 + this.speed * 2) * this.pose.gait;
    const pull = Math.max(0, Math.sin(w)) + Math.max(0, Math.sin(w + Math.PI));
    const sp = this.speed * (0.35 + 0.9 * pull);
    g.position.x += toCam.x * sp * dt;
    g.position.z += toCam.z * sp * dt;
    g.position.x += (camPos.x - g.position.x) * 0.05 * dt;

    this.body.position.y = this.standY + Math.abs(Math.sin(w)) * 0.06;
    this.body.rotation.x = this.hunch + Math.sin(w * 2) * 0.04;
    this.body.rotation.z = Math.sin(w) * 0.14;
    for (const i of [0, 1]) {
      const ph = w + i * Math.PI;
      // reach far ahead, plant, haul back under the chest
      this.shoulders[i].rotation.x = -2.25 - Math.cos(ph) * 0.6;
      this.shoulders[i].rotation.z = (i === 0 ? -1 : 1) * 0.35;
      if (ok(this.elbows[i])) this.elbows[i].rotation.x = -0.3 - Math.max(0, Math.sin(ph)) * 0.7;
      // ruined legs trail limp behind
      this.hips[i].rotation.x = 0.15 + Math.sin(ph * 0.5) * 0.08;
    }
    if (ok(this.head)) {
      this.head.rotation.x = -1.05 + Math.sin(w) * 0.08; // neck craned up at you
      this.head.rotation.z = this.pose.headTilt * 0.5;
    }
    if (ok(this.jaw)) this.jaw.rotation.x = 0.6 + Math.sin(this.t * 2.3) * 0.25;
  }

  dispose(scene) {
    scene.remove(this.group);
    this.wl.dispose();
    this.corpse.dispose();
    for (const geo of this.geos) geo.dispose();
    for (const mat of this.mats) mat.dispose();
  }
}
