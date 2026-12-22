// What makes each boss more than a long sentence. An act brings its own scenery
// and one trick, played between two phrases: the Gondolier floods the street
// and rams you, the Chef sets the market on fire, and the Chancellor does not
// die the first time.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Typeable } from './typeable.js';
import { Zombie } from './zombie.js';
import { hullGeometry } from './canal.js';
import { pickWord, bossText } from './words.js';
import { smooth, lerp } from './anatomy.js';

const rand = (a, b) => a + Math.random() * (b - a);
const ACCENT = 'rgba(255,90,60,0.95)';

class Act {
  // z: where on the rail the fight takes place
  constructor(game, z) {
    this.game = game;
    this.z = z;
    this.t = 0;
    this.over = false;
    this.props = new THREE.Group();
    this.mats = [];
    game.scene.add(this.props);
  }

  mat(m) { this.mats.push(m); return m; }
  // what follows after the n-th phrase: 'trick', 'volley', or null for another phrase
  next(n) { return n % 2 ? 'trick' : 'volley'; }
  trick() {}
  update(dt) { this.t += dt; }
  // coffee: another try
  reset() {}
  // the boss is down
  end() { this.over = true; }
  // more in him than you thought? Then it is not over yet.
  transform() { return false; }

  // hand a hazard to the game, to be typed away
  send(hazard) {
    this.game.scene.add(hazard.group);
    this.game.zombies.push(hazard);
  }

  words(n, tier) {
    const words = [];
    for (let i = 0; i < n; i++) words.push(pickWord(tier, [...this.game.wordsInUse(), ...words], this.game.dice('trick', `${this.game.phrasesDone}-${i}`)));
    return words;
  }

  dispose() {
    this.game.scene.remove(this.props);
    this.props.traverse((o) => o.geometry?.dispose?.());
    for (const m of this.mats) m.dispose();
    if (this.game.world) { this.game.world.flood = false; this.game.world.extraLights = []; }
  }
}

// ---------------------------------------------------------------------------
// Big Beppe comes by boat. When he rams you, the word is on the bow, and there
// is another one behind it.
const BOAT = 2.3, LENGTH = 7, DECK = 0.66, BOW = 0.42, STERN = 0.5;

class Ram extends Typeable {
  constructor(act, words, time) {
    super(words[0]);
    this.kind = 'projectile';
    this.isProjectile = true;
    this.damage = 2;
    this.act = act;
    this.words = words.slice(1);
    this.time = time;
    this.way = 0;    // 0: where he started .. 1: on top of you
    this.shove = 0;
    this.tag(ACCENT, -0.35);
  }

  update(dt, camPos, slow = 1) {
    this.stateT += dt;
    if (this.state === 'dying') { this.dead = this.stateT > 0.25; return null; }
    this.way = Math.max(0, this.flight(this.way, dt * slow, 1, 1 / this.time) - this.shove * dt);
    this.shove *= Math.exp(-dt * 3);
    this.act.charge = this.way ** 1.5;
    this.act.bow(this.group.position);
    if (this.way < 1) return null;
    this.words = [];
    this.die();
    return 'strike';
  }

  hit() { this.act.splinter(3); }

  // one word less between you and the canal
  die() {
    if (this.state === 'dying') return;
    this.act.splinter(16);
    const next = this.words.shift();
    if (!next) { super.die(); this.act.recoil(); return; }
    this.shove = 0.75;
    this.progress = 0;
    this.shorten(next);
  }
}

class Flood extends Act {
  constructor(game, z) {
    super(game, z);
    if (game.world) game.world.flood = true;
    const lacquer = this.mat(new THREE.MeshStandardMaterial({ color: 0x2c0d10, roughness: 0.3, metalness: 0.35, envMap: Zombie.env, envMapIntensity: 1.6 }));
    const brass = this.mat(new THREE.MeshStandardMaterial({ color: 0x9a742c, roughness: 0.35, metalness: 0.85, envMap: Zombie.env }));
    const wood = this.mat(new THREE.MeshStandardMaterial({ color: 0x4a2c1a, roughness: 0.7 }));
    this.glow = this.mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5a30).multiplyScalar(2.4) }));
    const boat = this.boat = new THREE.Group(), part = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      boat.add(m);
      return m;
    };
    part(hullGeometry(LENGTH, BOW, STERN), lacquer, 0, 0, 0);
    part(new THREE.BoxGeometry(0.72, 0.03, LENGTH * 0.6), wood, 0.04, 0.285, 0);
    for (const s of [-1, 1]) for (const [h, r] of [[0.29, 0.035], [0.12, 0.016]]) { // brass along the sheer
      const line = Array.from({ length: 25 }, (_, i) => {
        const t = -0.99 + (i / 24) * 1.98;
        return new THREE.Vector3(s * 0.635 * (1 - t * t) ** 0.55 + 0.08 * (1 - t * t), h + Math.abs(t) ** 3.5 * (t > 0 ? BOW : STERN), (t * LENGTH) / 2);
      });
      part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 48, r, 6), brass, 0, 0, 0);
    }
    // the iron comb on the prow, and a lamp that has seen better years
    part(new THREE.BoxGeometry(0.05, 0.6, 0.26), brass, 0, 0.92, LENGTH / 2 - 0.02);
    for (let i = 0; i < 6; i++) part(new THREE.BoxGeometry(0.045, 0.045, 0.22), brass, 0, 0.68 + i * 0.09, LENGTH / 2 + 0.17);
    for (const s of [-1, 1]) {
      part(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), brass, s * 0.3, 0.62, LENGTH / 2 - 0.75);
      part(new THREE.CylinderGeometry(0.05, 0.036, 0.1, 6), this.glow, s * 0.3, 0.8, LENGTH / 2 - 0.75);
    }
    boat.scale.setScalar(BOAT);
    this.props.add(boat);
    this.charge = 0;   // how far the ram has come
    this.come = 0;     // 0 .. 1 over the first seconds
    this.pos = 0;      // eased charge
    this.sunk = 0;
    this.at = new THREE.Vector3();
    this.place(0);
  }

  // the boat, and whoever stands on it
  place(dt) {
    const { game, boat } = this, water = game.world?.waterline ?? 0;
    this.come = Math.min(1, this.come + dt / 5);
    this.pos += (this.charge - this.pos) * (1 - Math.exp(-dt * 4));
    if (this.over) this.sunk += dt;
    if (this.sunk > 4 && game.world) game.world.flood = false; // he takes the water with him
    const x = Math.sin(this.t * 0.33) * 1.5 * (1 - this.pos * 0.8), drift = Math.sin(this.t * 0.21) * 0.8;
    const z = this.z - 17 - (1 - this.come) ** 2 * 16 + drift * (1 - this.pos) + this.pos * 7.6 - this.sunk * 0.8;
    const y = water - 0.12 + Math.sin(this.t * 1.15) * 0.06 - this.sunk ** 2 * 0.12;
    const { boss } = game;
    if (boss && this.boarded === boss) boss.ride(x - this.at.x, z - this.at.z);
    this.at.set(x, y, z);
    boat.position.copy(this.at);
    boat.rotation.set(Math.sin(this.t * 0.9) * 0.012 - this.pos * 0.05, 0.34 * (1 - this.pos * 0.75) + Math.sin(this.t * 0.33 + 1) * 0.05, Math.sin(this.t * 0.75) * 0.03 + Math.min(0.5, this.sunk * 0.12));
    if (boss) {
      if (this.boarded !== boss) { // all aboard
        this.boarded = boss;
        boss.ride(x - boss.group.position.x, z - boss.group.position.z);
        boss.group.position.y = y + DECK;
      }
      boss.floor = y + DECK;
      if (boss.state === 'dying') boss.group.position.y = y + DECK; // goes down with the ship
    }
  }

  bow(out) { return this.boat.localToWorld(out.set(0, 0.6, LENGTH / 2)); }

  splinter(n) {
    const at = this.bow(new THREE.Vector3());
    this.game.fx.spray(at, null, n, 0.9, 0x6a4a2a);
    this.game.fx.spark(at, n, 0xffc870, 5);
  }

  trick() {
    const { game } = this, words = this.words(game.bossHP <= 1 ? 3 : 2, 1);
    game.shout(game.tr('ram'), 'bad', game.tr('ramSub'));
    game.sfx.bossRoar();
    game.sfx.splash();
    this.ram = new Ram(this, words, (3.6 + words.join('').length * 0.27) / game.speed);
    this.bow(this.ram.group.position);
    this.send(this.ram);
  }

  recoil() {
    const { game } = this, won = this.charge < 0.98, at = this.bow(new THREE.Vector3());
    this.charge = 0;
    game.sfx.splash();
    game.fx.spray(at.setY(0.4), null, 40, 1.5, 0x9fc0e8);
    game.fx.puff(at, { color: 0xb8cce0, size: 1.4, grow: 2.5, ttl: 0.9, opacity: 0.35 });
    if (won) { game.boss?.setState('stagger'); game.sfx.explosion(0.6); }
  }

  update(dt) {
    super.update(dt);
    this.place(dt);
    // a wake while he is coming
    if (this.charge > this.pos + 0.02 && Math.random() < 0.5) {
      const at = this.bow(new THREE.Vector3()).setY((this.game.world?.waterline ?? 0) + 0.1);
      this.game.fx.spray(at, new THREE.Vector3(rand(-1, 1), 0.3, 0.6), 4, 0.6, 0xa8c4e0);
    }
    if (this.game.world) this.game.world.extraLights = this.sunk > 3 ? [] : [{ pos: this.boat.localToWorld(new THREE.Vector3(0, 1.1, LENGTH / 2 - 0.5)), k: 0.9 }];
  }

  reset() { this.charge = 0; }

  end() {
    super.end();
    this.charge = 0;
  }
}

// ---------------------------------------------------------------------------
let flameTex = null;
function flameTexture() {
  if (flameTex) return flameTex;
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 128;
  const c = cv.getContext('2d');
  c.globalCompositeOperation = 'lighter';
  for (const [w, colour] of [[1, 'rgba(255,60,10,'], [0.66, 'rgba(255,140,30,'], [0.36, 'rgba(255,230,150,']]) {
    for (let i = 0; i < 26; i++) { // a stack of discs, narrower towards the tip
      const k = i / 25, r = 26 * w * Math.sin(Math.PI * Math.min(1, 0.28 + k * 0.72)) ** 1.2 + 1, y = 104 - k * 96 * (0.55 + 0.45 * w);
      const g = c.createRadialGradient(32, y, 0, 32, y, r);
      g.addColorStop(0, `${colour}0.16)`);
      g.addColorStop(1, `${colour}0)`);
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 128);
    }
  }
  flameTex = new THREE.CanvasTexture(cv);
  flameTex.colorSpace = THREE.SRGBColorSpace;
  return flameTex;
}

// a handful of tongues around a point on the ground
class Fire {
  constructor(n, spread, size, own) {
    this.group = new THREE.Group();
    this.mat = own(new THREE.SpriteMaterial({ map: flameTexture(), color: 0xc87a50, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tongues = Array.from({ length: n }, () => {
      const s = new THREE.Sprite(this.mat);
      s.center.set(0.5, 0.16);
      s.position.set(rand(-1, 1) * spread, 0, rand(-0.5, 0.5) * spread);
      this.group.add(s);
      return { s, size: size * rand(0.65, 1.2), phase: rand(0, 9), pace: rand(5, 8) };
    });
  }

  // k: how much it burns, 0 out .. 1
  update(t, k) {
    this.group.visible = k > 0.02;
    this.mat.opacity = Math.min(1, k * 1.4);
    for (const { s, size, phase, pace } of this.tongues) {
      const lick = 0.85 + 0.17 * Math.sin(t * pace + phase) + 0.1 * Math.sin(t * pace * 2.3 + phase * 2);
      s.scale.set(size * 0.42 * (0.6 + 0.4 * k), size * lick * (0.35 + 0.65 * k), 1);
      this.mat.rotation = Math.sin(t * 1.7) * 0.05;
    }
  }
}

// fire that knows where you live
class Creeper extends Typeable {
  constructor(word, { from, to, time, delay, side, slot }) {
    super(word);
    this.kind = 'projectile';
    this.isProjectile = true;
    Object.assign(this, { from, to, time, delay, side });
    this.fire = new Fire(5, 0.34, 1.35, (m) => this.mat(m));
    this.body.add(this.fire.group);
    this.body.position.y = 0.05;
    this.heat = 0;
    this.tag(ACCENT, 1.5 + slot * 0.4);
    this.group.position.copy(from);
    this.group.visible = false;
  }

  headWorldPos(out) { return this.body.getWorldPosition(out).add(new THREE.Vector3(0, 0.45, 0)); }

  update(dt, camPos, slow = 1) {
    this.stateT += dt;
    this.t += dt;
    if (this.state === 'dying') {
      this.fire.update(this.t, Math.max(0, this.heat * (1 - this.stateT / 0.35)));
      this.dead = this.stateT > 0.35;
      return null;
    }
    if (this.delay > 0) { this.delay -= dt; return null; }
    let event = null;
    if (!this.group.visible) { this.group.visible = true; event = 'launch'; this.age = 0; }
    this.age = this.flight(this.age, dt * slow, this.time);
    const p = Math.min(1, this.age / this.time), e = p * (0.55 + 0.45 * p);
    this.heat += ((1 - 0.6 * (this.progress / this.word.length)) - this.heat) * (1 - Math.exp(-dt * 6));
    this.fire.update(this.t, this.heat);
    this.group.position.lerpVectors(this.from, this.to, e);
    this.group.position.x += Math.sin(p * 7 + this.side) * 0.9 * (1 - p) + this.side * Math.sin(Math.PI * p);
    if (p >= 1) { this.die(); event = 'strike'; }
    return event;
  }
}

function awning(a, b) {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 32;
  const c = cv.getContext('2d');
  for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? a : b; c.fillRect(i * 16, 0, 16, 32); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The Night Market is made of wood and cloth, and Madame Griselda cooks with
// an open flame.
class Blaze extends Act {
  constructor(game, z) {
    super(game, z);
    const wood = this.mat(new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.85 }));
    const cloths = [['#9a2018', '#d8d0c0'], ['#1c5a34', '#d8d0c0'], ['#b07818', '#5a1810']].map(([a, b]) => {
      const map = awning(a, b);
      this.mats.push(map);
      return this.mat(new THREE.MeshStandardMaterial({ map, roughness: 0.95, side: THREE.DoubleSide }));
    });
    this.heat = 0;
    this.stalls = [[-8.2, -9], [8.6, -11], [-8.4, -17], [8.4, -20], [-8, -26], [8.7, -29]].map(([x, dz], i) => {
      const stall = new THREE.Group(), box = (w, h, d, bx, by, bz) => new THREE.BoxGeometry(w, h, d).translate(bx, by, bz);
      const parts = [box(2.6, 0.12, 1.1, 0, 0.95, 0), box(2.5, 0.8, 0.08, 0, 0.5, 0.45)];
      for (const px of [-1.25, 1.25]) for (const [pz, h] of [[-0.6, 2.75], [0.65, 2.35]]) parts.push(box(0.08, h, 0.08, px, h / 2, pz));
      for (let k = 0; k < 4; k++) parts.push(box(rand(0.35, 0.55), rand(0.2, 0.35), 0.45, -0.95 + k * 0.62, 1.12, rand(-0.2, 0.2)));
      const frame = new THREE.Mesh(mergeGeometries(parts), wood), roof = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.65), cloths[i % 3]);
      roof.position.set(0, 2.58, 0.05);
      roof.rotation.x = -Math.PI / 2 + 0.28;
      frame.castShadow = roof.castShadow = true;
      const fire = new Fire(6, 1.05, 2.6, (m) => this.mat(m));
      fire.group.position.y = 0.9;
      stall.add(frame, roof, fire.group);
      stall.position.set(x, 0, z + dz);
      stall.rotation.y = x < 0 ? 1.15 : -1.15; // facing the street and you
      this.props.add(stall);
      return { stall, fire, burn: 0, from: i / 6 };
    });
  }

  trick() {
    const { game } = this, n = game.bossHP <= 2 ? 4 : 3, words = this.words(n, 0);
    game.shout(game.tr('fire'), 'bad', game.tr('fireSub'));
    game.boss.setState('throw');
    const from = game.boss.group.position.clone().setY(0);
    words.forEach((word, i) => {
      const x = (i - (n - 1) / 2) * 2.2;
      this.send(new Creeper(word, {
        from: from.clone().add(new THREE.Vector3(x * 0.6, 0, 2)), to: new THREE.Vector3(x * 0.25, 0, game.baseZ - 0.9),
        time: (5.4 + i * 1.3 + word.length * 0.2) / game.speed, delay: 0.45 + i * 0.35, side: x, slot: i % 2,
      }));
    });
  }

  update(dt) {
    super.update(dt);
    const { game } = this;
    // the more she suffers, the more of it burns
    const hurt = game.boss && !this.over ? 1 - game.bossHP / game.bossMaxHP : this.over ? 0.35 : 0;
    this.heat += ((game.boss || this.over ? 0.2 + 0.8 * hurt : 0) - this.heat) * (1 - Math.exp(-dt * 0.8));
    const lights = [];
    for (const { stall, fire, from } of this.stalls) {
      const k = smooth(from * 0.85, from * 0.85 + 0.22, this.heat);
      fire.update(this.t + from * 9, k);
      if (k > 0.05) lights.push({ pos: stall.position.clone().setY(2.2), k: k * (0.95 + 0.12 * Math.sin(this.t * 9 + from * 30)) });
      if (k > 0.4 && Math.random() < dt * 1.2) game.fx.puff(stall.position.clone().setY(3.4), { color: 0x1a1614, size: 1, grow: 3, ttl: 2.6, opacity: 0.35, vel: new THREE.Vector3(rand(-0.3, 0.3), 1.3, 0) });
      if (k > 0.4 && Math.random() < dt * 3) game.fx.spark(stall.position.clone().setY(2.6), 3, 0xff9a40, 2.4, -2, 1.4);
    }
    for (const z of game.zombies) if (z instanceof Creeper && z.group.visible) lights.push({ pos: z.group.position.clone().setY(0.9), k: z.heat * 0.4 });
    if (game.world) game.world.extraLights = lights;
  }
}

// ---------------------------------------------------------------------------
// Aurelius Vane is bigger on the inside.
const FAR = 15.5, NEAR = 7.2, SECOND_HP = 4;

class Audit extends Act {
  constructor(game, z) {
    super(game, z);
    this.second = false;
  }

  // in his first form he throws money at the problem
  next(n) { return this.second ? super.next(n) : n % 2 ? 'volley' : null; }

  transform() {
    if (this.second) return false;
    const { game } = this;
    this.second = true;
    this.bursting = 0;
    game.hud.phrasebox.style.display = 'none';
    game.setState('transform');
    game.sfx.bossRoar();
    game.shout(game.tr('notOver'), 'bad');
    return true;
  }

  burst() {
    const { game } = this, old = game.boss, at = old.group.position.clone(), mid = at.clone().setY(3.6);
    game.sfx.explosion(1.5);
    game.sfx.bossRoar();
    game.effects.gore(mid, 90, 2.6);
    game.effects.gore(mid.clone().setY(5.4), 40, 2);
    game.fx.spark(mid, 60, 0xffd060, 13);
    game.fx.puff(mid, { color: 0x5a0a06, size: 3, grow: 2, ttl: 1.4, opacity: 0.6 });
    game.fx.impactLight(mid, 3);
    game.effects.ring(at.clone().setY(0.15), 0xffc040, true);
    game.effects.bloodPool(at);
    game.shakeT = 0.8;
    if (game.post) { game.post.punch = 2; game.post.splat('spatter'); }
    old.dispose(game.scene);

    const text = bossText('chancellor');
    game.boss = new Zombie('', at.x, at.z, 0, { boss: 'horror', tint: 0x7a6a5c });
    game.boss.setState('idle');
    game.boss.label.visible = false;
    game.scene.add(game.boss.group);
    game.bossPhrases = text.second.phrases;
    game.bossMaxHP = game.bossHP = SECOND_HP;
    game.hud.bossname.innerHTML = `${text.name} &mdash; "${text.second.title}"`;
    game.hud.bosshp.style.width = '100%';
  }

  // he sends people round
  trick() {
    const { game } = this, n = game.bossHP <= 1 ? 3 : 2;
    game.shout(game.tr('collectors'), 'bad', game.tr('collectorsSub'));
    game.sfx.groan(-0.4);
    game.sfx.groan(0.4);
    this.words(n, 1).forEach((word, i) => {
      const z = new Zombie(word, game.camera.position.x + (i - (n - 1) / 2) * 4.5, game.baseZ - 13 - i * 1.5, 0.85 * game.speed, { kind: 'crawler' });
      this.send(z);
    });
  }

  update(dt) {
    super.update(dt);
    const { game } = this, { boss } = game;
    if (game.state === 'transform' && boss) {
      const before = this.bursting;
      this.bursting += dt;
      const at = (t) => before < t && this.bursting >= t;
      if (this.bursting < 2) { // something wants out
        if (boss.state === 'idle' || boss.stateT > 0.42) boss.setState('stagger');
        boss.hitFlash = Math.max(boss.hitFlash, 0.5 * this.bursting);
        game.shakeT = Math.max(game.shakeT, 0.08 + this.bursting * 0.1);
        for (const coin of boss.coins ?? []) { coin.userData.r = Math.max(0.12, coin.userData.r - dt * 0.55); coin.userData.sp += dt * 5; }
        if (Math.random() < dt * 9) game.effects.gore(boss.headWorldPos(new THREE.Vector3()).add(new THREE.Vector3(rand(-1, 1), rand(-3, -0.5), 1)), 8, 0.9);
      }
      if (at(2)) this.burst();
      if (at(4.2)) { game.nextPhrase(); game.setState('boss'); }
      return;
    }
    // The second one does not wait for you to finish. Every sentence drives him
    // back, and then he is on his way again.
    if (!this.second || !boss || boss.boss !== 'horror' || boss.state === 'dying') return;
    const gone = game.state === 'boss' ? 1 - Math.max(0, game.phraseTimer / game.phraseTimeMax) : 0;
    const want = boss.state === 'attack' ? NEAR : lerp(FAR, NEAR, gone), off = game.baseZ - want - boss.group.position.z;
    boss.group.position.z += Math.max(-4.5 * dt, Math.min(2.2 * dt, off));
  }
}

const ACTS = { gondolier: Flood, chef: Blaze, chancellor: Audit };
export function createAct(kind, game, z) { return new ACTS[kind](game, z); }
