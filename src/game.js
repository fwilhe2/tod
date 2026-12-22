import * as THREE from 'three';
import { Zombie } from './zombie.js';
import { Floater } from './floater.js';
import { Fx } from './fx.js';
import { Effects } from './effects.js';
import { Reticle } from './reticle.js';
import { placeLabels } from './label.js';
import { pickWord, jumble, configureWords, practiseLetters, bossText, question, endings, TYPEABLE } from './words.js';
import { tr, num } from './strings.js';
import { KeyStats, loadKeys, saveKeys, practiceWeights } from './keys.js';
import { PLACES, STAGES, KINDS, PICKUPS } from './levels.js';
import { createRoute } from './modes.js';
import { dialAt, NORMAL } from './dial.js';
import { seededRandom, today } from './rng.js';
import { Attract, loadSettings, loadScores, modeLabel } from './attract.js';
import { Announcer } from './announcer.js';
import { Grapple } from './grapple.js';
import { Overdrive } from './overdrive.js';
import { createAct } from './bosses.js';
import { Sign } from './signs.js';

const ADVANCE_DIST = 26;
const RAIL_END = -330; // the street is 440 long, keep some of it ahead
const MAX_HP = 5;
const HOLD = 1.5; // seconds that a letter keeps its target at bay
const MOST_AT_ONCE = 14;
const EXTRA_LIFE_EVERY = 30000;
const LAMP_FAR = new THREE.Vector3(-0.3, -1.3, -12), LAMP_NEAR = new THREE.Vector3(0, -0.02, -0.6);
const COMBO_SHOUTS = [
  [10, 'NICE!', 'nice', ''], [25, 'GREAT!', 'great', 'good'], [50, 'EXCELLENT!', 'excellent', 'good'],
  [75, 'INCREDIBLE!', 'incredible', 'cool'], [100, 'UNSTOPPABLE!', 'unstoppable', 'bad'],
];
const NUMBERS = {
  en: ['one', 'two', 'three', 'four', 'five'],
  de: ['eins', 'zwei', 'drei', 'vier', 'fünf'],
};
const BOSS_VOLLEY = { gondolier: { prop: 'fish', n: 1 }, chef: { prop: 'cleaver', n: 2 }, chancellor: { prop: 'coin', n: 3 } };

function rand(a, b, rng = Math.random) { return a + rng() * (b - a); }
function weighted(mix, rng) {
  const entries = Object.entries(mix);
  let r = rng() * entries.reduce((n, [, w]) => n + w, 0);
  for (const [k, w] of entries) { r -= w; if (r <= 0) return k; }
  return entries[0][0];
}

const $ = (id) => document.getElementById(id);

export class Game {
  constructor(scene, camera, sfx, gun) {
    this.scene = scene;
    this.camera = camera;
    this.sfx = sfx;
    this.gun = gun;
    this.world = null;   // set by main.js, drives district moods
    this.post = null;    // set by main.js, screen-space hurt/kill pulses
    this.lamp = null;    // set by main.js, the light on your shoulder
    this.lampPower = 32;
    this.lampLevel = 1;
    this.dark = false;   // power failure
    this.gloom = 0;      // the same, but gradual
    this.fovKick = 0;
    this.groanT = 3;
    this.beatT = 0;
    this.slowmo = 0;     // real seconds of bullet-time remaining
    this.dangerAcc = 0;  // music-intensity poll timer
    this.demo = false;   // attract mode: the game plays itself
    this.autoT = 0;

    // title|intro|playing|junction|advance|bossintro|boss|volley|transform|question|ending|
    // gameover|tally|results|initials|pause
    this.state = 'title';
    this.stateT = 0;
    this.time = 0;
    this.pausedFrom = null; // { state, stateT } to go back to

    this.zombies = [];   // ghouls, power-up canisters and boss projectiles
    this.target = null;
    this.grapple = null; // the ghoul that has you by the collar
    this.pending = [];   // things due shortly on the game's own clock {t, fn}
    this.fx = new Fx(scene); // instanced blood, gibs, decals, sparks, smoke
    this.effects = new Effects(scene, camera, gun, this.fx); // tracers, limbs, shells, rings, popups
    this.reticle = new Reticle(scene);
    this.overdrive = new Overdrive(this); // the battery on your back
    this.baseZ = 0;      // camera rail position
    this.advanceFrom = 0;
    this.shakeT = 0;

    this.mode = 'campaign';
    this.day = today();
    this.route = createRoute('campaign');
    this.fightIdx = 0;
    this.spawned = 0;
    this.killed = 0;
    this.spawnTimer = 0;
    this.pickupsLeft = 0;
    this.pickupTimer = 0;
    this.survivorsAt = []; // which ghouls of the wave are chasing one
    this.turned = 0;     // survivors who joined the other side in this wave
    this.freezeT = 0;
    this.doubleT = 0;

    this.hp = MAX_HP;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.misses = 0;
    this.kills = 0;
    this.keys = new KeyStats(); // letters hit and missed this run
    this.met = new Set();       // kinds of ghoul seen this run
    this.typeTime = 0;   // real seconds with something to type, for WPM
    this.coffees = 0;    // continues used
    this.nextLife = EXTRA_LIFE_EVERY;
    this.resetStageStats();

    this.boss = null;
    this.act = null;     // the boss's scenery and tricks
    this.bossKind = null;
    this.bossHP = 6;
    this.bossMaxHP = 6;
    this.bossPhrases = [];
    this.phrase = '';
    this.phraseProgress = 0;
    this.phraseTimer = 0;
    this.phraseTimeMax = 1;
    this.usedPhrases = [];
    this.phrasesDone = 0;

    this.question = null;
    this.answerLock = -1; // question phase
    this.answerProgress = 0;
    this.initials = '';

    this.hud = {
      root: $('hud'), hearts: $('hearts'), score: $('score'), combo: $('combo'), mult: $('mult'),
      combobar: $('combobar').firstElementChild, powers: $('powers'),
      wavelabel: $('wavelabel'), banner: $('banner'), typebar: $('typebar'),
      bossui: $('bossui'), bossname: $('bossname'), bosshp: $('bosshp').firstElementChild,
      bosstimer: $('bosstimer').firstElementChild, phrasebox: $('phrasebox'),
      questionbox: $('questionbox'), answers: $('answers'), redflash: $('redflash'),
    };
    this.screens = {
      title: $('title'), pause: $('pause'), gameover: $('gameover'), ending: $('ending'),
      results: $('results'), tally: $('tally'), initials: $('initials'),
    };
    this.heartEls = [];
    for (let i = 0; i < MAX_HP; i++) {
      const h = document.createElement('div');
      h.className = 'heart';
      this.hud.hearts.appendChild(h);
      this.heartEls.push(h);
    }

    this.settings = loadSettings();
    this.announcer = new Announcer($('shouts'));
    this.attract = new Attract(this);

    window.addEventListener('keydown', (e) => this.onKey(e));
    // typing into another window doesn't stop a ghoul
    window.addEventListener('blur', () => this.pause());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
  }

  get fight() { return this.route.fight(this.fightIdx); }
  get lang() { return this.settings.lang; }
  tr(key, ...args) { return tr(this.lang, key, ...args); }
  // Hand the visual settings to everything that flashes or shakes. main.js
  // calls this again once the world and the post chain exist.
  applyEffects() {
    const { crt, calm } = this.settings;
    document.body.classList.toggle('crt', !!crt);
    document.body.classList.toggle('calm', !!calm);
    if (this.post) this.post.crt = crt ? 1 : 0;
    for (const part of [this.post, this.world, this.gun, this.fx]) if (part) part.calm = !!calm;
  }

  // the daily run is the same for everyone, whatever their settings
  get dial() { return dialAt(this.mode === 'daily' || this.demo ? NORMAL : this.settings.dial); }
  get speed() { return this.mode === 'daily' ? 1 : this.settings.speed * this.dial.pace; }
  get horde() { return this.mode === 'daily' ? 1 : this.settings.horde; }
  // Dice for one decision. In the daily run they are loaded: the n-th ghoul of
  // a district rolls the same however fast the ones before it went down.
  dice(what, n) {
    return this.mode === 'daily' ? seededRandom(this.day, this.fightIdx, what, n) : Math.random;
  }

  waveCount() { return Math.max(3, Math.round(this.fight.count * this.horde * this.dial.count)) + this.turned; }
  waveSimult() { return Math.max(1, Math.min(MOST_AT_ONCE, Math.round(this.fight.simult * this.horde * this.dial.crowd))); }
  ghouls() { return this.zombies.filter((z) => !z.isFloater && !z.isSurvivor); }
  wordsInUse() { return this.zombies.filter((z) => z.state !== 'dying').map((z) => z.word); }

  // ---------------- state helpers ----------------
  setState(s) {
    this.state = s;
    this.stateT = 0;
  }

  pause() {
    if (this.demo || !['playing', 'junction', 'advance', 'intro', 'boss', 'volley', 'question', 'bossintro', 'transform'].includes(this.state)) return;
    this.pausedFrom = { state: this.state, stateT: this.stateT };
    this.showScreen('pause');
    this.setState('pause');
  }

  resume() {
    this.showScreen(null);
    // pick the state up where it was: some of them run on stateT
    Object.assign(this, this.pausedFrom);
  }

  // Run fn in a moment. Unlike setTimeout this stops while the game is paused
  // and is forgotten when the field is cleared.
  after(seconds, fn) { this.pending.push({ t: seconds, fn }); }

  updatePending(dt) {
    for (const p of this.pending) p.t -= dt;
    const due = this.pending.filter((p) => p.t <= 0);
    if (!due.length) return;
    this.pending = this.pending.filter((p) => p.t > 0);
    for (const p of due) p.fn();
  }

  showScreen(name) {
    if (name) this.hideBanner();
    for (const k in this.screens) this.screens[k].classList.toggle('on', k === name);
    $('cabinet').style.display = name === 'title' ? 'flex' : 'none';
  }

  banner(text, sub = '', stage = '', warn = false) {
    const b = this.hud.banner;
    b.classList.remove('on');
    void b.offsetWidth; // restart the slam
    b.innerHTML = (stage ? `<span class="stage">${stage}</span>` : '') + text + (sub ? `<span class="sub">${sub}</span>` : '');
    b.style.color = warn ? '#ff3b3b' : '';
    b.classList.add('on');
  }
  hideBanner() { this.hud.banner.classList.remove('on'); }

  say(en, de, opts) { this.announcer.say(this.lang === 'de' ? de : en, opts); }

  // ---------------- game flow ----------------
  clearField() {
    for (const z of this.zombies) z.dispose(this.scene);
    if (this.boss) { this.boss.dispose(this.scene); this.boss = null; }
    this.act?.dispose();
    this.act = null;
    this.world?.enter(null, 0);
    this.zombies = [];
    this.pending = [];
    this.target = null;
    this.grapple = null;
    $('panic').classList.remove('on');
  }

  startGame() {
    this.clearField();
    this.baseZ = 0;
    this.mode = this.demo ? 'campaign' : this.settings.mode;
    this.day = today();
    this.route = createRoute(this.mode, { startStage: this.demo ? 0 : this.settings.startStage, day: this.day });
    if (this.dial.merciless) this.route.continues = false;
    if (this.world) this.world.storm = !!this.dial.merciless;
    configureWords({ theme: this.mode === 'daily' ? 'mixed' : this.settings.theme });
    this.fightIdx = this.route.start;
    $('blackout').classList.remove('on');
    this.hp = MAX_HP;
    this.score = 0; this.combo = 0; this.maxCombo = 0; this.kills = 0;
    this.hits = 0; this.misses = 0; this.typeTime = 0; this.coffees = 0;
    this.keys = new KeyStats();
    this.met = new Set();
    practiseLetters(this.demo || this.mode === 'daily' ? {} : practiceWeights(loadKeys()));
    this.nextLife = EXTRA_LIFE_EVERY;
    this.freezeT = 0; this.doubleT = 0;
    this.usedPhrases = [];
    this.overdrive.reset();
    this.sfx.setOverdrive(false);
    this.slowmo = 0;
    this.resetStageStats();
    this.hiScore = loadScores(this.mode, this.day)[0]?.score ?? 0;
    this.showScreen(null);
    this.announcer.clear();
    this.sfx.setMode('game');
    this.hud.root.style.display = 'block';
    this.hud.bossui.style.display = 'none';
    this.hud.phrasebox.style.display = 'none';
    this.hud.questionbox.style.display = 'none';
    this.startWave();
    this.updateHUD();
  }

  resetStageStats() {
    this.stage = { hits: 0, misses: 0, damage: 0, maxCombo: 0, saved: 0, lost: 0 };
  }

  startWave() {
    const f = this.fight;
    this.act?.dispose();
    this.act = null;
    this.spawned = 0;
    this.killed = 0;
    this.spawnTimer = 0.8;
    this.pickupsLeft = f.pickups;
    this.pickupTimer = rand(5, 10);
    this.turned = 0;
    const n = f.survivors ?? 0;
    this.survivorsAt = Array.from({ length: n }, (_, k) => Math.round(((k + 1) * this.waveCount()) / (n + 1)));
    this.world?.setMood(f.mood);
    this.world?.enter(f.place ?? null, this.baseZ);
    const st = STAGES[f.stage];
    this.hud.wavelabel.textContent = this.fightLabel();
    if (this.mode === 'endless') {
      this.banner(this.tr('wave', this.fightIdx + 1), f.sub[this.lang], this.fightIdx === 0 ? this.modeLabel() : '');
    } else if (this.mode === 'daily') {
      this.banner(st.name[this.lang], f.sub[this.lang], this.fightIdx === 0 ? this.modeLabel() : '');
    } else if (f.place) {
      this.banner(this.placeName(f.place), f.sub[this.lang], this.tr('area', f.stage + 1, f.area + 1));
    } else if (f.area === 0) {
      this.banner(st.name[this.lang], f.sub[this.lang], this.tr('stage', f.stage + 1));
      this.say(`Stage ${NUMBERS.en[f.stage]}`, `Level ${NUMBERS.de[f.stage]}`);
    } else {
      this.banner(this.tr('area', f.stage + 1, f.area + 1), f.sub[this.lang]);
    }
    this.sfx.waveChime();
    this.setState('intro');
  }

  modeLabel() { return modeLabel(this.lang, this.mode); }
  placeName(place) { return PLACES[place][this.lang].word.toUpperCase(); }

  // where on the rail we are, for the HUD
  fightLabel() {
    const f = this.fight;
    if (this.mode === 'endless') return `${this.modeLabel()} ${this.fightIdx + 1}`;
    if (this.mode === 'daily') return `${this.modeLabel()} ${this.fightIdx + 1}/4`;
    return `${f.place ? this.placeName(f.place) : STAGES[f.stage].name[this.lang]} ${f.stage + 1}-${f.type === 'boss' ? 'BOSS' : f.area + 1}`;
  }

  waveCleared() {
    this.hideBanner();
    for (const z of this.zombies) if (z.isPickup) z.die(); // unclaimed power-ups fizzle
    this.advanceFrom = this.baseZ;
    if (PLACES[this.fight.place]?.charge && this.overdrive.give(1)) this.shout(this.tr('overdrive'), 'good', this.tr('spareBattery'));
    const next = this.route.fight(this.fightIdx + 1), places = this.route.turnings(this.fightIdx + 1);
    if (next?.type === 'boss') {
      const b = bossText(next.boss);
      this.banner(this.tr('warning'), `${b.name} &mdash; ${b.title}`, '', true);
      this.say('Warning! A huge monster is approaching.', 'Achtung! Ein riesiges Monster nähert sich.');
      this.sfx.bossRoar();
      this.act = createAct(next.boss, this, this.baseZ - ADVANCE_DIST);
      this.setState('bossintro');
    } else if (places) {
      this.startJunction(places);
    } else {
      this.banner(this.tr('clear'), this.tr('advancing'));
      this.setState('advance');
      this.sfx.waveChime();
    }
  }

  // two signs, and the street goes on in between
  startJunction(places) {
    this.banner(this.tr('clear'), this.tr('junction'));
    places.forEach((place, i) => {
      const side = i ? 1 : -1;
      const sign = new Sign(place, side, this.lang, new THREE.Vector3(this.camera.position.x + side * 2.15, 2.35, this.baseZ - 6.2));
      this.scene.add(sign.group);
      this.zombies.push(sign);
    });
    this.sfx.waveChime();
    this.setState('junction');
  }

  // place: null to stay on the street
  leaveJunction(place = null) {
    if (place) {
      this.route.choose(this.fightIdx + 1, place);
      this.shout(this.placeName(place), 'good', PLACES[place][this.lang].gain);
      this.sfx.powerup();
    }
    for (const z of this.zombies) if (z.isSign) z.die();
    this.target = null;
    this.hideBanner();
    this.setState('advance');
  }

  startBoss() {
    this.hideBanner();
    for (const z of this.zombies.filter((o) => o.isSurvivor)) z.dead = true;
    const f = this.fight;
    this.bossKind = f.boss;
    const text = bossText(f.boss);
    this.bossPhrases = text.phrases;
    this.boss = new Zombie('', this.camera.position.x, this.baseZ - 17, 0, {
      boss: f.boss, tint: { gondolier: 0x7a8a8a, chef: 0x9a9480, chancellor: 0x86986a }[f.boss],
    });
    this.boss.setState('idle');
    this.boss.label.visible = false;
    this.scene.add(this.boss.group);
    this.act ??= createAct(f.boss, this, this.baseZ);
    this.bossMaxHP = f.hp;
    this.bossHP = f.hp;
    this.phrasesDone = 0;
    this.hud.bossui.style.display = 'block';
    this.hud.bossname.innerHTML = `${text.name} &mdash; "${text.title}"`;
    this.hud.bosshp.style.width = '100%';
    this.hud.phrasebox.style.display = 'block';
    this.hud.wavelabel.textContent = this.fightLabel();
    this.world?.setMood(f.mood);
    this.sfx.bossRoar();
    this.shakeT = 0.6;
    this.nextPhrase();
    this.setState('boss');
  }

  nextPhrase() {
    const pool = this.bossPhrases.filter((p) => !this.usedPhrases.includes(p));
    const list = pool.length ? pool : this.bossPhrases;
    this.phrase = list[Math.floor(this.dice('phrase', this.usedPhrases.length)() * list.length)];
    this.usedPhrases.push(this.phrase);
    this.phraseProgress = 0;
    this.setPhraseTimer();
    this.hud.phrasebox.style.display = 'block';
    this.drawPhrase();
  }

  // time for what there is left to type
  setPhraseTimer() {
    this.phraseTimeMax = (5 + (this.phrase.length - this.phraseProgress) * 0.33) / this.speed;
    this.phraseTimer = this.phraseTimeMax;
  }

  drawPhrase() {
    const done = this.phrase.slice(0, this.phraseProgress);
    const todo = this.phrase.slice(this.phraseProgress);
    this.hud.phrasebox.innerHTML =
      `<span class="done">${done}</span><span class="todo">${todo}</span>`;
  }

  // whatever this boss does that no other does; over when nothing is left of it
  startTrick() {
    this.hud.phrasebox.style.display = 'none';
    this.setState('volley');
    this.volleyThrown = true;
    this.act.trick();
  }

  // the boss winds up and throws: every projectile is a short word to shoot down
  startVolley() {
    this.hud.phrasebox.style.display = 'none';
    this.boss.setState('throw');
    this.setState('volley');
    this.volleyThrown = false;
    this.shout(this.tr('incoming'), 'bad');
  }

  spawnVolley() {
    this.volleyThrown = true;
    const v = BOSS_VOLLEY[this.bossKind];
    const n = v.n + (this.bossHP <= 2 ? 1 : 0);
    const from = this.boss.handWorldPos(new THREE.Vector3());
    this.sfx.whoosh();
    for (let i = 0; i < n; i++) {
      const inUse = this.wordsInUse();
      const word = pickWord(i === 0 ? 1 : 0, inUse, this.dice('volley', `${this.phrasesDone}-${i}`));
      const to = this.camera.position.clone().add(new THREE.Vector3(rand(-0.6, 0.6), rand(-0.3, 0.1), -0.6));
      const time = (3.2 + i * 0.5 + word.length * 0.18) / this.speed;
      const p = new Floater(word, 'projectile', { prop: v.prop, from, to, time, delay: i * 0.45, slot: i % 2 }, Zombie.env);
      this.scene.add(p.group);
      this.zombies.push(p);
    }
  }

  startQuestion() {
    this.hud.bossui.style.display = 'none';
    this.hud.phrasebox.style.display = 'none';
    this.question = question();
    this.answerLock = -1;
    this.answerProgress = 0;
    this.hud.questionbox.style.display = 'block';
    this.hud.questionbox.querySelector('h2').textContent = this.question.prompt;
    this.drawAnswers();
    this.setState('question');
  }

  drawAnswers() {
    this.hud.answers.innerHTML = this.question.answers.map((a, i) => {
      const locked = this.answerLock === i;
      const done = locked ? a.text.slice(0, this.answerProgress) : '';
      const todo = locked ? a.text.slice(this.answerProgress) : a.text;
      const dim = this.answerLock !== -1 && !locked ? 'opacity:0.25' : '';
      return `<div class="answer" style="${dim}"><span class="done">${done}</span><span>${todo}</span></div>`;
    }).join('');
  }

  // a boss goes down: decapitation, coins, slow motion
  killBoss() {
    const b = this.boss;
    this.effects.gore(b.headWorldPos(new THREE.Vector3()), 70, 2.2);
    this.effects.bloodPool(b.group.position);
    const skull = b.decapitate();
    if (skull) { this.effects.fling(skull, 2); this.effects.fountain(b, 1.6); }
    b.die();
    this.sfx.kill();
    this.slowmo = 1.4;
    this.shakeT = 0.6;
  }

  bossDefeated() {
    this.addScore(5000);
    this.killBoss();
    this.act?.end();
    this.shout('K.O.!', 'bad', '+5000');
    this.say('Boss defeated!', 'Boss besiegt!');
    this.hud.phrasebox.style.display = 'none';
    this.hud.bossui.style.display = 'none';
    this.hud.questionbox.style.display = 'none';
    this.setState('bossdown');
  }

  showEnding() {
    const e = endings()[this.endingKey];
    $('endingtitle').textContent = e.title;
    $('endingtext').textContent = e.text;
    this.showScreen('ending');
    this.setState('ending');
  }

  // the stage boss is down: count up the bonuses, arcade style
  startTally() {
    this.hud.bossui.style.display = 'none';
    this.hud.phrasebox.style.display = 'none';
    const s = this.stage;
    const acc = s.hits + s.misses > 0 ? s.hits / (s.hits + s.misses) : 1;
    const rows = [
      [this.tr('accuracy'), `${num(this.lang, acc * 100, 1)}%`, Math.round(acc * acc * 20000)],
      [this.tr('maxCombo'), `${s.maxCombo}`, s.maxCombo * 60],
      ...(s.saved + s.lost ? [[this.tr('survivors'), `${s.saved}/${s.saved + s.lost}`, s.saved * 2500]] : []),
      [this.tr('noDamage'), s.damage === 0 ? this.tr('yes') : '—', s.damage === 0 ? 15000 : 0],
    ];
    const total = rows.reduce((n, r) => n + r[2], 0);
    this.tally = { rows, total, shown: 0, counted: 0, t: 0, done: false };
    $('tally-name').textContent = this.mode === 'daily' ? this.modeLabel() : `${this.tr('stage', this.fight.stage + 1)} — ${STAGES[this.fight.stage].name[this.lang]}`;
    $('tally-table').innerHTML = rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${num(this.lang, r[2])}</td></tr>`).join('')
      + `<tr class="total"><td>${this.tr('bonus')}</td><td></td><td id="tally-total">0</td></tr>`;
    this.showScreen('tally');
    this.sfx.fanfare();
    this.say('Stage clear!', 'Level geschafft!');
    this.setState('tally');
  }

  updateTally(dt) {
    const T = this.tally;
    T.t += dt;
    const rowsEls = $('tally-table').querySelectorAll('tr');
    const want = Math.min(rowsEls.length, Math.floor(T.t / 0.55));
    while (T.shown < want) {
      rowsEls[T.shown].classList.add('on');
      T.shown++;
      this.sfx.tick();
    }
    if (T.shown >= rowsEls.length && T.counted < T.total) {
      const add = Math.min(Math.max(150, Math.ceil(T.total / 60)), T.total - T.counted);
      T.counted += add;
      this.score += add;
      $('tally-total').textContent = num(this.lang, T.counted);
      if (Math.floor(T.t * 30) % 2 === 0) this.sfx.tick();
      this.updateHUD();
      if (T.counted >= T.total) { T.done = true; T.doneT = T.t; }
    } else if (T.shown >= rowsEls.length && !T.done) {
      T.done = true; T.doneT = T.t;
    }
    if (T.done && T.t - T.doneT > (this.demo ? 1.5 : 3.5)) this.leaveTally();
  }

  leaveTally() {
    if (this.state !== 'tally') return;
    // make sure the whole bonus landed even if the count was skipped
    if (this.tally.counted < this.tally.total) { this.score += this.tally.total - this.tally.counted; this.tally.counted = this.tally.total; }
    this.checkExtraLife();
    if (!this.route.fight(this.fightIdx + 1)) { // that was the last one
      if (this.mode === 'campaign') this.showEnding(); else this.showResults();
      return;
    }
    this.showScreen(null);
    this.resetStageStats();
    this.advanceFrom = this.baseZ;
    this.setState('advance');
  }

  showResults() {
    if (!this.demo) saveKeys(KeyStats.merge(loadKeys(), this.keys));
    const acc = this.hits + this.misses > 0 ? (100 * this.hits) / (this.hits + this.misses) : 100;
    const minutes = Math.max(this.typeTime / 60, 0.01);
    const wpm = Math.round(this.hits / 5 / minutes);
    const detail = { endless: this.tr('wave', this.fightIdx + 1), daily: this.day }[this.mode];
    $('r-mode').textContent = [this.modeLabel(), detail].filter(Boolean).join(' — ');
    $('r-score').textContent = num(this.lang, this.score);
    $('r-acc').textContent = num(this.lang, acc, 1) + '%';
    $('r-combo').textContent = this.maxCombo;
    $('r-wpm').textContent = wpm;
    $('r-kills').textContent = this.kills;
    $('r-keys').textContent = this.keys.weakest(3)
      .map((k) => `${this.keyName(k.ch)} ${num(this.lang, k.accuracy * 100)}%`).join('  ') || '—';
    $('r-coffee').textContent = this.tr('cups', this.coffees);
    let rank = 'D';
    if (acc >= 97 && this.coffees === 0 && wpm >= 45) rank = 'S';
    else if (acc >= 93 && this.coffees <= 1) rank = 'A';
    else if (acc >= 85) rank = 'B';
    else if (acc >= 70) rank = 'C';
    $('rank').textContent = rank;
    this.hud.root.style.display = 'none';
    this.showScreen('results');
    this.setState('results');
  }

  keyName(ch) {
    if (ch === ' ') return this.tr('keySpace');
    return ch === 'ß' ? ch : ch.toUpperCase();
  }

  leaveResults() {
    if (!this.demo && this.attract.qualifies(this.score)) {
      this.initials = '';
      this.drawInitials();
      $('initials-score').textContent = num(this.lang, this.score);
      this.showScreen('initials');
      this.setState('initials');
      this.say('New high score! Enter your initials.', 'Neuer Highscore! Gib deine Initialen ein.');
      this.sfx.fanfare();
    } else {
      this.backToTitle('scores');
    }
  }

  drawInitials() {
    const slots = $('initials').querySelectorAll('.slot');
    slots.forEach((s, i) => {
      s.textContent = this.initials[i] ?? '';
      s.classList.toggle('cur', i === this.initials.length);
    });
  }

  backToTitle(page = 'menu') {
    this.clearField();
    this.hud.root.style.display = 'none';
    this.hud.bossui.style.display = 'none';
    this.hud.phrasebox.style.display = 'none';
    this.hud.questionbox.style.display = 'none';
    this.hideBanner();
    this.slowmo = 0;
    this.sfx.setIntensity(0);
    this.sfx.setOverdrive(false);
    this.announcer.clear();
    this.showScreen('title');
    this.setState('title');
    this.attract.returnFromGame(page);
  }

  gameOver() {
    this.hud.typebar.innerHTML = '';
    const again = this.route.continues;
    $('countdown').textContent = again ? '9' : '';
    $('gameover-hint').textContent = again ? this.tr('continueHint') : this.tr('pressEnter');
    this.showScreen('gameover');
    this.setState('gameover');
    this.say(again ? 'Game over. Continue?' : 'Game over.', again ? 'Game over. Weiterspielen?' : 'Game over.', { pitch: 0.1, rate: 0.7 });
  }

  // ---------------- attract mode ----------------
  startDemo() {
    this.demo = true;
    this.demoStart = this.time;
    this.autoT = 1;
    $('demobadge').style.display = 'block';
    this.startGame();
  }

  exitDemo() {
    this.demo = false;
    $('demobadge').style.display = 'none';
    this.backToTitle('menu');
  }

  // the ghost of Agent Verdana types on: mostly accurate, occasionally sloppy
  autoType() {
    if (['playing', 'intro', 'volley', 'junction'].includes(this.state)) {
      let z = this.target;
      if (z && (z.state === 'dying' || z.dead)) z = null;
      if (!z) {
        let bd = Infinity;
        for (const c of this.zombies) {
          if (!this.targetable(c)) continue;
          const d = c.group.position.distanceTo(this.camera.position) * (c.isSurvivor ? 0.4 : c.isSign ? Math.random() : 1);
          if (d < bd) { bd = d; z = c; }
        }
      }
      if (!z) return;
      const correct = z.word[this.target === z ? z.progress : 0];
      const ch = Math.random() < 0.04 ? 'qxjz'[Math.floor(Math.random() * 4)] : correct;
      this.typeCombat(ch);
    } else if (this.state === 'boss') {
      const ch = this.phrase[this.phraseProgress];
      if (ch) this.typeBoss(Math.random() < 0.02 ? 'q' : ch);
    } else if (this.state === 'question') {
      if (this.answerLock === -1) {
        const i = Math.floor(Math.random() * this.question.answers.length);
        this.typeAnswer(this.question.answers[i].text[0]);
      } else {
        const a = this.question.answers[this.answerLock];
        this.typeAnswer(a.text[this.answerProgress]);
      }
    }
  }

  continueGame() {
    // arcade continue: full HP, restart current fight
    this.coffees++;
    this.hp = MAX_HP;
    for (const z of this.zombies) z.dispose(this.scene);
    this.zombies = [];
    this.pending = [];
    this.target = null;
    this.grapple = null;
    this.showScreen(null);
    this.sfx.coin();
    this.say('Here we go!', 'Weiter gehts!');
    if (this.boss) {
      this.act?.reset();
      this.boss.setState('idle');
      this.nextPhrase();
      this.setState('boss');
    } else {
      this.startWave();
    }
    this.updateHUD();
  }

  // ---------------- input ----------------
  onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (this.demo) { this.exitDemo(); return; } // any key reclaims the controls
    this.sfx.ensure();

    if (this.state === 'title') { this.attract.key(e); return; }

    if (e.key === 'Escape') {
      if (this.state === 'pause') this.resume();
      else this.pause();
      return;
    }

    if (this.state === 'initials') { this.typeInitials(e); return; }

    if (e.key === 'Enter') {
      if (this.state === 'gameover') { if (this.route.continues) this.continueGame(); else this.showResults(); }
      else if (this.state === 'ending') this.showResults();
      else if (this.state === 'results') this.leaveResults();
      else if (this.state === 'tally') this.leaveTally();
      else if (['playing', 'intro', 'volley', 'boss'].includes(this.state)) this.overdrive.discharge();
      return;
    }

    if (e.key === 'Backspace') { e.preventDefault(); this.dropTarget(); return; }

    if (e.key.length !== 1 || e.repeat) return;
    const ch = e.key.toLowerCase();
    if (!TYPEABLE.test(ch)) return;
    e.preventDefault();

    if (['playing', 'intro', 'volley', 'junction'].includes(this.state)) this.typeCombat(ch);
    else if (this.state === 'boss') this.typeBoss(ch);
    else if (this.state === 'question') this.typeAnswer(ch);
  }

  typeInitials(e) {
    if (e.key === 'Backspace') {
      this.initials = this.initials.slice(0, -1);
    } else if (e.key === 'Enter') {
      const name = (this.initials + '...').slice(0, 3);
      this.attract.record(name, this.score);
      this.sfx.coin();
      this.backToTitle('scores');
      return;
    } else if (e.key.length === 1 && /[a-z0-9äöü!?.]/i.test(e.key) && this.initials.length < 3) {
      this.initials += e.key.toUpperCase();
      this.sfx.shot();
    }
    this.drawInitials();
  }

  // can it be locked on to yet?
  targetable(z) {
    return z.state !== 'dying' && !(z.state === 'rise' && z.stateT < 0.6) && z.group.visible !== false && z.label.visible;
  }

  // Is the player on the clock? Waiting for the next ghoul doesn't count
  // against their typing speed, and neither does ignoring a power-up.
  mustType() {
    if (this.state === 'boss') return true;
    if (this.state === 'junction') return !!this.target;
    if (!['playing', 'intro', 'volley'].includes(this.state)) return false;
    return !!this.target || this.zombies.some((z) => !z.isPickup && !z.isSurvivor && this.targetable(z));
  }

  typeCombat(ch) {
    if (this.grapple) { this.grapple.type(ch); this.updateHUD(); return; }
    let z = this.target;
    if (z && (z.state === 'dying' || z.dead)) { this.letGo(z); z = null; }
    if (!z) {
      // lock nearest target whose word starts with the typed letter
      let best = null, bestD = Infinity;
      for (const c of this.zombies) {
        if (!this.targetable(c)) continue;
        if (c.word[c.progress] !== ch) continue; // it may have been started already
        const d = c.group.position.distanceTo(this.camera.position);
        if (d < bestD) { bestD = d; best = c; }
      }
      if (this.leftover(ch, !best)) return;
      if (!best) { this.registerMiss(); return; }
      this.target = best;
      z = best;
      z.missed = false;
      z.recall = 1 + z.word.length * 0.22; // a ghost has to show itself
    }
    if (z.word[z.progress] === ch) {
      z.progress++;
      z.held = HOLD; // as long as you keep typing, it does not get to you
      this.keys.hit(ch);
      if (z.isSurvivor) this.countLetter(ch); // hold your fire
      else this.registerHit(z, ch);
      z.drawLabel(true);
      if (z.progress >= z.word.length) this.killZombie(z);
    } else {
      z.missed = true;
      z.recall = Math.max(z.recall ?? 0, 0.8); // a ghost lets you look again
      this.keys.miss(z.word[z.progress]);
      this.registerMiss();
      z.drawLabel(true);
    }
    this.updateHUD();
  }

  // The target is gone, and not because of you. Your fingers are still on its
  // word.
  letGo(z) {
    if (this.target !== z) return;
    this.target = null;
    const word = z.word.slice(z.progress);
    if (z.progress > 0 && word) this.rest = { word, since: this.time, until: this.time + 1.2 };
  }

  // Was this letter on its way when its word disappeared? Then it is no typo.
  // lost: there is nothing else it could be for
  leftover(ch, lost) {
    const { rest } = this;
    if (!rest || this.time > rest.until) { this.rest = null; return false; }
    if (ch !== rest.word[0]) return lost;
    if (!lost && this.time - rest.since > 0.45) return false; // enough time to look for the next one
    rest.word = rest.word.slice(1);
    return true;
  }

  // think better of it: free the lock for something more urgent
  dropTarget() {
    const z = this.target;
    if (!z || this.grapple || !['playing', 'intro', 'volley', 'junction'].includes(this.state)) return;
    this.target = null;
    z.progress = 0;
    z.drawLabel(false);
    this.breakCombo();
    this.sfx.tick();
    this.updateHUD();
  }

  typeBoss(ch) {
    if (this.phrase[this.phraseProgress] === ch) {
      this.phraseProgress++;
      this.keys.hit(ch);
      this.registerHit(this.boss, ch);
      this.drawPhrase();
      if (this.phraseProgress >= this.phrase.length) this.damageBoss();
    } else if (!this.leftover(ch, true)) {
      this.keys.miss(this.phrase[this.phraseProgress]);
      this.registerMiss();
    }
    this.updateHUD();
  }

  // overdrive: the end of the sentence goes up in sparks
  burnPhrase() {
    this.phrase = this.phrase.slice(0, -1).trimEnd();
  }

  typeAnswer(ch) {
    const Q = this.question;
    if (this.answerLock === -1) {
      const i = Q.answers.findIndex((a) => a.text[0] === ch);
      if (i === -1) { this.sfx.miss(); return; }
      this.answerLock = i;
      this.answerProgress = 1;
      this.sfx.shot();
    } else {
      const a = Q.answers[this.answerLock];
      if (a.text[this.answerProgress] === ch) {
        this.answerProgress++;
        this.sfx.shot();
      } else {
        this.sfx.miss();
      }
    }
    const a = Q.answers[this.answerLock];
    if (a && this.answerProgress >= a.text.length) {
      this.endingKey = a.ending;
      this.bossDefeated();
    }
    this.drawAnswers();
  }

  addScore(pts) {
    pts = Math.round(pts * this.dial.reward) * (this.doubled ? 2 : 1);
    this.score += pts;
    this.checkExtraLife();
    return pts;
  }

  checkExtraLife() {
    if (this.dial.merciless) return;
    while (this.score >= this.nextLife) {
      this.nextLife += EXTRA_LIFE_EVERY;
      if (this.hp < MAX_HP) {
        this.hp++;
        this.heartEls[this.hp - 1]?.classList.add('pop');
        this.shout(this.tr('extraLife'), 'good');
        this.say('Extra life!', 'Extraleben!');
      } else {
        this.score += 5000;
        this.shout('+5000', 'good', this.tr('fullHealth'));
      }
      this.sfx.extraLife();
    }
  }

  get doubled() { return this.doubleT > 0 || !!(PLACES[this.fight?.place]?.double); }

  multiplier() { return Math.min(8, 1 + Math.floor(this.combo / 10)); }

  // a letter that was right, wherever it went
  countLetter(ch) {
    this.hits++;
    this.stage.hits++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.stage.maxCombo = Math.max(this.stage.maxCombo, this.combo);
    this.addScore(10 * this.multiplier());
    this.sfx.note(ch, this.combo);
    this.overdrive.feed(this.multiplier());
    for (const [n, text, voice, kind] of COMBO_SHOUTS) {
      if (this.combo === n) { this.shout(text, kind, `${n} COMBO`); this.announcer.say(voice, { lang: 'en' }); }
    }
    if (this.combo > 100 && this.combo % 50 === 0) {
      this.shout('GODLIKE!', 'cool', `${this.combo} COMBO`);
      this.announcer.say('godlike', { lang: 'en' });
    }
  }

  registerHit(z, ch) {
    this.countLetter(ch);
    this.sfx.shot(this.combo);
    this.gun.fire();
    this.effects.shell();
    const muzzle = this.gun.muzzleWorldPos(new THREE.Vector3());
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.fx.puff(muzzle, {
      color: 0x8c9098, size: 0.1, grow: 4, ttl: 1.1, opacity: 0.22,
      vel: fwd.multiplyScalar(1.2).add(new THREE.Vector3(0, 0.35, 0)),
    });
    if (z) {
      this.effects.tracer(z);
      z.hit?.();
      this.reticle.pulse = 1;
      this.overdrive.jump(z);
      // every landed letter strips a part off a regular ghoul
      if (!z.isBoss && !z.isFloater) {
        const part = z.shed();
        if (part) this.effects.fling(part, 0.8);
      }
    }
  }

  registerMiss() {
    this.misses++;
    this.stage.misses++;
    this.breakCombo();
    this.sfx.miss();
  }

  breakCombo() {
    if (this.combo >= 10) this.shout(this.tr('comboBreaker'), 'bad');
    this.combo = 0;
  }

  shout(text, kind = '', sub = '') { this.announcer.shout(text, kind, sub); }

  // opts.blast: caught in a bloater's explosion (no shooting, just chunks)
  killZombie(z, opts = {}) {
    if (z.state === 'dying') return;
    if (this.grapple?.z === z) this.grapple.end(0);
    this.letGo(z);
    if (z.isSign) { this.leaveJunction(z.place); return; }
    if (z.isPickup) { this.collectPickup(z); return; }
    if (z.isSurvivor) { this.rescue(z); return; }
    if (z.isProjectile) { this.shootDown(z); return; }
    if (z.tough && !opts.blast && !opts.arc && this.cripple(z)) return;
    const head = z.headWorldPos(new THREE.Vector3());
    let pts = 50 + z.word.length * 15;
    if (z.kind === 'brute') pts *= 2;
    if (opts.blast) pts = 250 * opts.chain;
    pts = this.addScore(pts);
    this.kills++;
    this.sfx.kill();
    if (z.thin) { // no blood in this one
      this.fx.puff(head, { color: 0x9adcff, size: 0.7, grow: 3, ttl: 1.2, opacity: 0.4, additive: true });
      this.fx.spark(head, 24, 0xa0e8ff, 4);
    } else {
      this.effects.gore(head, 30, 1.15);
      this.effects.bloodPool(z.group.position);
    }
    this.effects.ring(head);
    this.effects.popup(`+${pts}`, head);
    if (!opts.blast && !z.missed && z.word.length >= 6) {
      const bonus = this.addScore(100);
      this.effects.popup(`PERFECT +${bonus}`, head.clone().add(new THREE.Vector3(0, 0.6, 0)), '#9dff8a', 'rgba(90,255,80,0.9)');
    }
    this.fovKick = Math.min(this.fovKick + 2.5, 8);
    if (this.post && !opts.blast) {
      this.post.punch = 1;
      // point-blank kills spatter the lens
      if (z.group.position.distanceTo(this.camera.position) < 4.5) this.post.splat('spatter');
    }
    if (opts.arc) this.fx.spark(head, 26, 0x8ad8ff, 9);
    // the last letter takes the head clean off
    const skull = z.decapitate();
    if (skull) { this.effects.fling(skull, opts.blast ? 2.2 : 1.5); this.effects.fountain(z); }
    if (z.special === 'coffee' && this.hp < MAX_HP) {
      this.hp++;
      this.sfx.heart();
      this.effects.popup('+♥', head, '#ff5a5a', 'rgba(255,60,60,0.9)');
    }
    if (z.state === 'scream') this.sfx.hush();
    z.die();
    this.countKill();
    if (z.kind === 'bloater') this.explode(z, opts.chain ?? 0);
  }

  // called over in time, or nothing left behind them
  rescue(z) {
    if (z.saved) return;
    z.called();
    this.stage.saved++;
    const pts = this.addScore(500), at = z.headWorldPos(new THREE.Vector3());
    this.effects.popup(`+${pts}`, at, '#9dff8a', 'rgba(90,255,80,0.9)');
    this.sfx.powerup();
    // they have something for you
    if (this.hp < MAX_HP && !this.dial.merciless) {
      this.hp++;
      this.sfx.heart();
      this.shout(this.tr('saved'), 'good', '+1 ♥');
    } else if (this.overdrive.give(0.5)) this.shout(this.tr('saved'), 'good', this.tr('spareBattery'));
    else this.shout(this.tr('saved'), 'good', `+${this.addScore(1000)}`);
    this.say('Thank you!', 'Danke!', { pitch: 1.4, rate: 1.15 });
    this.updateHUD();
  }

  // Too late. The wave has one ghoul more now.
  lose(z) {
    this.stage.lost++;
    this.turned++;
    this.letGo(z);
    const at = z.headWorldPos(new THREE.Vector3());
    this.effects.gore(at, 26, 0.9);
    this.effects.bloodPool(z.group.position);
    this.sfx.bite();
    this.sfx.cry(true);
    this.shout(this.tr('lost'), 'bad', this.tr('lostSub'));
    z.wl.accent = null;
    z.caught();
    z.rename(pickWord(this.fight.tier, this.wordsInUse()));
  }

  // It should have died, but it only lost a leg. It comes on with a new word.
  cripple(z) {
    z.tough = false;
    const leg = z.topple();
    if (!leg) return false;
    const at = z.headWorldPos(new THREE.Vector3());
    this.effects.fling(leg, 1.2);
    this.effects.gore(at, 14, 0.8);
    this.effects.popup(this.tr('notDead'), at, '#ff8a6a', 'rgba(255,60,30,0.9)');
    this.addScore(z.word.length * 15);
    this.sfx.kill();
    this.sfx.groan(0);
    z.rename(pickWord(0, this.wordsInUse()));
    z.missed = false;
    return true;
  }

  countKill() {
    this.killed++;
    if (this.killed >= this.waveCount() && (this.state === 'playing' || this.state === 'intro')) {
      this.slowmo = 0.9; // wave-clear finisher in bullet-time
      this.waveCleared();
    }
    this.updateHUD();
  }

  // a bloater pops: a green blast that takes its neighbours with it
  explode(z, chain) {
    const pos = z.group.position.clone();
    const c = pos.clone().setY(1.2);
    this.sfx.explosion(1);
    this.fx.spray(c, null, 50, 2, 0x7adf30);
    this.fx.puff(c, { color: 0x6aff30, size: 1.2, grow: 4, ttl: 0.9, opacity: 0.55, additive: true });
    this.fx.puff(c, { color: 0x2a4a10, size: 1.5, grow: 3, ttl: 1.8, opacity: 0.4 });
    this.fx.spark(c, 30, 0xa0ff60, 9);
    this.fx.impactLight(c, 3);
    this.effects.ring(c, 0x8aff40);
    this.effects.ring(new THREE.Vector3(pos.x, 0.1, pos.z), 0x8aff40, true);
    this.shakeT = Math.max(this.shakeT, 0.35);
    const caught = this.ghouls().filter((o) => o !== z && o.state !== 'dying' && o.group.position.distanceTo(pos) < 4.2);
    if (caught.length) {
      const n = chain + caught.length + 1;
      this.shout(`CHAIN x${n}`, 'good');
      if (n >= 3) this.announcer.say('multi kill', { lang: 'en' });
      // ripple outward, a beat apart, so a chain reads as a chain
      caught.forEach((o, i) => this.after(0.09 + i * 0.09, () => {
        if (o.state !== 'dying' && !o.dead && this.zombies.includes(o)) this.killZombie(o, { blast: true, chain: n });
      }));
    }
  }

  collectPickup(p) {
    const at = p.headWorldPos(new THREE.Vector3());
    p.die();
    this.sfx.powerup();
    this.effects.ring(at, PICKUPS[p.type].color);
    this.fx.spark(at, 24, PICKUPS[p.type].color, 6);
    this.fx.impactLight(at, 1.5);
    switch (p.type) {
      case 'medkit':
        this.hp = Math.min(MAX_HP, this.hp + 1);
        this.sfx.heart();
        this.shout('+1 ♥', 'good', this.tr('medkit'));
        break;
      case 'bomb': {
        this.shout('NAPALM!', '', this.tr('napalmSub'));
        this.announcer.say('napalm', { lang: 'en' });
        this.sfx.explosion(1.6);
        this.shakeT = 0.6;
        if (this.post) this.post.punch = 2;
        const wf = $('whiteflash'); wf.classList.remove('on'); void wf.offsetWidth; wf.classList.add('on');
        const all = this.ghouls().filter((o) => o.state !== 'dying');
        all.forEach((o, i) => this.after(0.06 + i * 0.11, () => {
          if (o.state === 'dying' || o.dead || !this.zombies.includes(o)) return;
          this.fx.spark(o.headWorldPos(new THREE.Vector3()), 20, 0xff8a20, 7);
          this.killZombie(o, { blast: true, chain: 1 });
        }));
        break;
      }
      case 'freeze':
        this.freezeT = 7;
        this.sfx.freeze();
        this.shout(this.tr('freeze'), 'cool');
        this.announcer.say('freeze', { lang: 'en' });
        break;
      case 'double':
        this.doubleT = 15;
        this.shout(this.tr('doubleScore'), 'cool');
        this.announcer.say('double score', { lang: 'en' });
        break;
    }
    this.updateHUD();
  }

  shootDown(p) {
    const at = p.headWorldPos(new THREE.Vector3());
    p.die();
    const pts = this.addScore(150);
    this.effects.popup(`+${pts}`, at);
    this.fx.spark(at, 26, 0xffc870, 8);
    this.fx.impactLight(at, 1.2);
    this.effects.ring(at);
    this.sfx.bossHit();
  }

  damageBoss() {
    this.bossHP--;
    this.phrasesDone++;
    this.sfx.bossHit();
    this.boss.setState('stagger');
    // each finished phrase costs a boss a piece: hat first, then arms, then jaw
    const part = this.boss.shed();
    if (part) this.effects.fling(part, 1.4);
    this.hud.bosshp.style.width = `${(100 * this.bossHP) / this.bossMaxHP}%`;
    const head = this.boss.headWorldPos(new THREE.Vector3());
    this.effects.gore(head, 45, 1.6);
    this.effects.bloodPool(this.boss.group.position);
    this.effects.ring(head);
    this.effects.popup(`+${this.addScore(400)}`, head);
    this.fovKick = Math.min(this.fovKick + 4.5, 9);
    this.shakeT = Math.max(this.shakeT, 0.3);
    if (this.post) this.post.punch = 1.5;
    if (this.bossHP <= 0) {
      this.slowmo = 1.2;
      this.sfx.bossRoar();
      if (this.act.transform()) return;
      if (this.bossKind === 'chancellor') {
        this.startQuestion();
      } else {
        this.bossDefeated();
      }
    } else {
      const next = this.act.next(this.phrasesDone);
      if (next === 'trick') this.startTrick();
      else if (next === 'volley') this.startVolley();
      else this.nextPhrase();
    }
  }

  damagePlayer(n = 1) {
    if (this.demo && this.hp - n <= 0) n = 0; // the demo never dies, it just looks scared
    this.hp = Math.max(0, this.hp - n);
    this.stage.damage += n;
    this.shakeT = 0.45 + n * 0.1;
    this.sfx.hurt();
    if (this.post) { this.post.hurt = 1; this.post.splat('hurt'); }
    this.hud.redflash.classList.add('on');
    setTimeout(() => this.hud.redflash.classList.remove('on'), 180);
    this.breakCombo();
    this.updateHUD();
    if (this.hp <= 0) this.gameOver();
  }

  // ---------------- spawning / effects ----------------
  spawnZombie() {
    const f = this.fight;
    const inUse = this.wordsInUse();
    // roll everything up front so that no roll depends on another's outcome
    const dice = this.dice('ghoul', this.spawned);
    const kind = weighted(f.mix, dice);
    const pace = rand(f.speed[0], f.speed[1], dice);
    const special = dice(), side = dice(), depth = dice(), luck = dice(), nth = dice(), way = dice();
    const backwards = kind === 'riot'; // nobody should have to read whole sentences that way
    const tier = f.tier + KINDS[kind].tier + this.dial.words;
    const word = pickWord(backwards ? Math.min(2, tier) : tier, inUse, dice, { backwards });
    const late = f.stage > 0 || f.area > 0;
    const coffee = kind === 'walker' && late && this.hp < MAX_HP && !this.dial.merciless && special < 0.1;
    const riser = kind === 'walker' && !coffee && late && special > 1 - (PLACES[f.place]?.rise ?? 0.3);
    const speed = pace * KINDS[kind].speed * this.speed;
    // how it takes being shot: some lose a leg on the way down, some lose
    // nothing but a leg
    const tough = !coffee && late && luck < ({ brute: 0.6, walker: 0.14 }[kind] ?? 0);
    const leg = !tough && word.length > 3 && luck > 0.6 ? 1 + Math.floor(nth * 3) : 0;
    let z;
    if (riser) {
      // it comes up out of the canal, soaked dark, or out of the ground
      const grave = f.place ? this.world?.ways.find('graves', this.baseZ - 9 - depth * 13, 9) : null;
      if (f.place) z = new Zombie(word, grave?.x ?? side * 8 - 4, grave?.z ?? this.baseZ - 9 - depth * 13, speed, { tint: 0x6a5a48, tough, leg });
      else z = new Zombie(word, 13.5 + side * 2, this.baseZ - 12 - depth * 12, speed, { tint: 0x5c6a54, tough, leg });
      z.beginRise(f.place ? { x: z.group.position.x, z: z.group.position.z } : null);
    } else {
      const [near, far] = { runner: [32, 40], crawler: [17, 24] }[kind] ?? [26, 36];
      const dist = near + depth * (far - near);
      const half = PLACES[f.place]?.half ?? 7;
      z = new Zombie(word, this.camera.position.x - half + side * 2 * half, this.baseZ - dist, speed, {
        kind, special: coffee ? 'coffee' : null, tough, leg,
      });
    }
    if (!riser && late) this.findWayIn(z, way, depth);
    this.scene.add(z.group);
    this.zombies.push(z);
    this.spawned++;
    if (kind === 'runner') this.sfx.groan(rand(-0.5, 0.5));
    if (KINDS[kind].tip && !this.met.has(kind)) { // the first of its kind gets an introduction
      this.met.add(kind);
      this.shout(KINDS[kind][this.lang][0], 'cool', KINDS[kind][this.lang][1]);
    }
  }

  // not everybody comes up the street
  findWayIn(z, roll, depth) {
    const ways = this.world?.ways;
    if (!ways || !['walker', 'runner', 'bloater', 'screamer', 'riot'].includes(z.kind)) return;
    if (this.fight.place) roll *= 0.4 / PLACES[this.fight.place].enter;
    if (roll < 0.24) {
      const door = ways.find('doors', this.baseZ - 15 - depth * 12);
      if (door) z.beginEnter(door);
    } else if (roll < 0.4 && (z.kind === 'walker' || z.kind === 'runner')) {
      const window = roll < 0.32 && ways.windows.length > 0;
      const ledge = ways.find(window ? 'windows' : 'balconies', this.baseZ - 16 - depth * 10, 8);
      if (ledge) z.beginDrop(ledge, window);
    }
  }

  // They get in each other's way: shoulders push apart, and the fast ones go
  // over the slow ones.
  jostle(dt) {
    const crowd = this.ghouls().filter((z) => !z.thin && (z.state === 'walk' || z.state === 'attack'));
    for (const a of crowd) for (const b of crowd) {
      if (a === b) continue;
      const pa = a.group.position, pb = b.group.position, dx = pb.x - pa.x, ahead = pb.z - pa.z; // the player is at +z
      const room = 0.5 * (a.scale + b.scale);
      if (Math.abs(dx) > room || Math.abs(ahead) > 2.4) continue;
      if (a.kind === 'runner' && !a.crawl && a.state === 'walk' && !b.isBoss && ahead > 0.7 && ahead < 1.9 && Math.abs(dx) < 0.55 && !(a.vaulted > this.time - 3)) {
        a.vaulted = this.time;
        a.vault(b.crawl ? 0.55 : 1.15 * b.scale);
        b.motion.push({ cx: 2.5, sx: 1.5, hx: 2 });
        continue;
      }
      if (Math.abs(ahead) < room) pa.x -= (dx < 0 || (dx === 0 && a.seed < b.seed) ? -1 : 1) * (1 - Math.abs(dx) / room) * 0.9 * dt;
    }
  }

  // Somebody is still alive, and something is right behind them: one of the
  // wave's own ghouls.
  spawnSurvivor() {
    const f = this.fight, dice = this.dice('ghoul', this.spawned), inUse = this.wordsInUse();
    const word = pickWord(Math.min(2, f.tier), inUse, dice);
    const x = this.camera.position.x - 3 + dice() * 5, far = this.baseZ - 29;
    const s = new Zombie(word, x, far, 2.5, { kind: 'survivor' });
    s.flee(-1.3 - dice() * 0.7);
    const hunter = new Zombie(pickWord(f.tier - 1, [...inUse, word], dice), x, far - 4.6, 0, { kind: 'runner' });
    hunter.prey = s;
    hunter.cruise = KINDS.runner.speed * f.speed[0] * this.speed;
    hunter.speed = hunter.pace = 2.5 + (3.1 * this.speed) / (3.6 + word.length * 0.42); // this much time to call them over
    for (const z of [s, hunter]) { this.scene.add(z.group); this.zombies.push(z); }
    this.spawned++;
    this.sfx.cry();
    this.say('Help me!', 'Hilfe!', { pitch: 1.7, rate: 1.2 });
    this.shout(this.tr('survivor'), 'good', this.tr('survivorSub'));
  }

  spawnPickup() {
    const dice = this.dice('pickup', this.pickupsLeft);
    const types = Object.keys(PICKUPS);
    let type;
    do type = types[Math.floor(dice() * types.length)]; while (type === 'medkit' && (this.hp >= MAX_HP || this.dial.merciless));
    const inUse = this.wordsInUse();
    const word = pickWord(Math.min(1, this.fight.tier), inUse, dice);
    const p = new Floater(word, 'pickup', { type, z: this.baseZ - rand(13, 19) }, Zombie.env);
    this.scene.add(p.group);
    this.zombies.push(p);
    this.sfx.waveChime();
  }

  spawnSplash(pos) {
    this.sfx.splash();
    const p = new THREE.Vector3(pos.x, -0.5, pos.z);
    this.fx.spray(p, null, 26, 1.2, 0x9fc0e8);
    this.fx.puff(p, { color: 0xb8cce0, size: 0.8, grow: 2.5, ttl: 0.8, opacity: 0.3 });
    this.effects.ring(new THREE.Vector3(pos.x, -0.55, pos.z), 0x9fc0e8, true);
  }

  breakGround(pos) {
    this.sfx.thud();
    const p = new THREE.Vector3(pos.x, 0.1, pos.z);
    this.fx.spray(p, null, 30, 0.9, 0x3a2a1c);
    this.fx.puff(p, { color: 0x4a4034, size: 0.9, grow: 2.5, ttl: 1.2, opacity: 0.35 });
  }

  // head of whatever we're shooting at, in camera space (null when nothing locked)
  aimLocal(cam) {
    let z = this.state === 'boss' ? this.boss : this.target;
    if (!z || z.isSurvivor || z.dead || z.state === 'dying') return null;
    return cam.worldToLocal(z.headWorldPos(new THREE.Vector3()));
  }

  // Some districts lose power for the middle part of the wave. Then there are
  // muzzle flashes, lightning, and eyes.
  updatePower(dt) {
    const done = this.killed / this.waveCount();
    const dark = this.state === 'playing' && !!this.fight?.blackout && done >= 0.3 && done < 0.75;
    if (dark !== this.dark) {
      this.dark = dark;
      if (dark) {
        this.sfx.powerDown();
        this.shout(this.tr('blackout'), 'bad', this.tr('blackoutSub'));
      } else this.sfx.powerUp();
      if (this.world) this.world.dark = dark;
      this.gun.dark = dark;
    }
    this.gloom += ((dark ? 1 : 0) - this.gloom) * (1 - Math.exp(-dt * 3));
  }

  // ---------------- per-frame update ----------------
  // main calls advance() with the real frame dt; bullet-time scales it here
  advance(rawDt) {
    this.slowmo = Math.max(0, this.slowmo - rawDt);
    const dt = rawDt * (this.slowmo > 0 ? 0.25 : 1);
    this.update(dt, rawDt);
    return dt;
  }

  update(dt, rawDt = dt) {
    this.stateT += dt;
    this.time += dt;

    this.updatePending(rawDt);

    if (this.state === 'title') this.attract.update(rawDt);
    if (this.demo) {
      this.autoT -= dt;
      if (this.autoT <= 0) {
        this.autoT = rand(0.1, 0.22);
        this.autoType();
      }
      // the demo only shows the opening districts, then hands back to the title
      if ((this.fightIdx >= 2 && this.state === 'advance')
        || (this.state === 'gameover' && this.stateT > 3)
        || this.time - this.demoStart > 75) this.exitDemo();
    }

    // adaptive score: intensity follows how close the horde is
    this.dangerAcc -= dt;
    if (this.dangerAcc <= 0) {
      this.dangerAcc = 0.4;
      let danger = 0;
      if (this.state === 'boss' || this.state === 'volley') danger = 3;
      else if (['playing', 'intro', 'advance'].includes(this.state)) {
        danger = 1;
        let nearest = Infinity;
        for (const z of this.ghouls()) {
          if (z.state === 'dying') continue;
          nearest = Math.min(nearest, z.group.position.distanceTo(this.camera.position));
        }
        if (nearest < 7) danger = 3;
        else if (nearest < 13) danger = 2;
      }
      this.sfx.setIntensity(danger);
    }

    this.updatePower(dt);
    this.act?.update(dt);
    if (this.mustType()) this.typeTime += rawDt;

    // power-up timers run in combat only
    if (['playing', 'intro', 'boss', 'volley'].includes(this.state)) {
      this.overdrive.update(rawDt);
      if (this.freezeT > 0) this.freezeT = Math.max(0, this.freezeT - rawDt);
      if (this.doubleT > 0) this.doubleT = Math.max(0, this.doubleT - rawDt);
    }

    // effects always tick
    this.fx.update(dt);
    this.effects.hotTracers = this.doubled;
    this.effects.update(dt);

    switch (this.state) {
      case 'intro':
        if (this.stateT > 1.8) { this.hideBanner(); this.setState('playing'); }
        this.updateZombies(dt);
        break;
      case 'playing': {
        const alive = this.ghouls().filter((z) => z.state !== 'dying').length;
        if (!this.grapple) this.spawnTimer -= dt;
        // nobody left to shoot at: send the next one in early
        if (alive === 0 && this.spawned > 0) this.spawnTimer = Math.min(this.spawnTimer, 0.35);
        if (this.spawned < this.waveCount() - this.turned && alive < this.waveSimult() && this.spawnTimer <= 0) {
          if (this.survivorsAt.includes(this.spawned)) this.spawnSurvivor(); else this.spawnZombie();
          this.spawnTimer = rand(1.0, 1.9, this.dice('pause', this.spawned)) / this.speed / Math.max(1, this.dial.crowd);
        }
        this.pickupTimer -= dt;
        if (this.pickupsLeft > 0 && this.pickupTimer <= 0) {
          this.pickupsLeft--;
          this.pickupTimer = rand(9, 16);
          this.spawnPickup();
        }
        this.updateZombies(dt);
        break;
      }
      case 'junction':
        this.updateZombies(dt);
        if (this.stateT > 2.4) this.hideBanner(); // the signs say the rest
        if (this.stateT > (this.target ? 16 : 8) && !(this.target?.held > 0)) this.leaveJunction();
        break;
      case 'advance': {
        this.baseZ = this.advanceFrom - Math.min(this.stateT / 3.2, 1) * ADVANCE_DIST;
        this.updateZombies(dt);
        // endless mode walks off the end of the street: fade out, start over
        const startOver = this.advanceFrom - ADVANCE_DIST < RAIL_END;
        // and nobody sees the scene change on the way in or out of a building
        const cut = startOver || this.fight.place || this.route.fight(this.fightIdx + 1)?.place;
        if (cut && this.stateT > 2.6) $('blackout').classList.add('on');
        if (this.stateT >= (cut ? 3.6 : 3.4)) {
          if (startOver) this.baseZ = 0;
          $('blackout').classList.remove('on');
          this.fightIdx++;
          this.startWave();
        }
        break;
      }
      case 'bossintro': {
        this.baseZ = this.advanceFrom - Math.min(this.stateT / 3.2, 1) * ADVANCE_DIST;
        this.updateZombies(dt);
        if (Math.floor(this.stateT * 2.5) !== Math.floor((this.stateT - dt) * 2.5)) this.sfx.miss(); // klaxon
        if (this.stateT >= 3.6) {
          this.fightIdx++;
          this.startBoss();
        }
        break;
      }
      case 'boss': {
        this.phraseTimer -= dt * (this.freezeT > 0 ? 0.5 : 1);
        this.hud.bosstimer.style.width = `${Math.max(0, (100 * this.phraseTimer) / this.phraseTimeMax)}%`;
        this.updateBoss(dt);
        if (this.boss) {
          if (this.phraseTimer <= 0 && this.boss.state === 'idle') {
            this.boss.setState('attack');
            this.sfx.bossRoar();
          }
          if (this.boss.state === 'attack' && this.boss.stateT > 0.55) {
            this.boss.setState('idle');
            this.damagePlayer();
            if (this.hp > 0) this.setPhraseTimer(); // go on where you were
          }
        }
        break;
      }
      case 'volley': {
        this.updateBoss(dt);
        this.updateZombies(dt);
        // safety net: if the throw event got skipped, throw anyway
        if (!this.volleyThrown && this.stateT > 1) this.spawnVolley();
        if (this.volleyThrown && this.zombies.length === 0 && this.state === 'volley') {
          this.nextPhrase();
          this.setState('boss');
        }
        break;
      }
      case 'transform':
        this.updateBoss(dt);
        break;
      case 'bossdown':
        this.updateBoss(dt);
        if (this.stateT > 2.2) this.startTally();
        break;
      case 'tally':
        this.updateBoss(dt);
        this.updateTally(rawDt);
        break;
      case 'question':
      case 'ending':
        this.updateBoss(dt);
        if (this.demo && this.state === 'ending' && this.stateT > 5) this.showResults();
        break;
      case 'results':
        if (this.demo && this.stateT > 6) this.exitDemo();
        break;
      case 'gameover': {
        this.updateZombies(dt, true); // keep shambling, no strikes
        if (!this.route.continues) {
          if (this.stateT > 5) this.showResults();
          break;
        }
        const n = Math.max(0, 9 - Math.floor(this.stateT));
        const el = $('countdown');
        if (el.textContent !== String(n)) { el.textContent = String(n); if (!this.demo) this.sfx.tick(); }
        if (this.stateT > 10 && !this.demo) this.showResults();
        break;
      }
    }

    // ambient dread: distant groans while ghouls are out, heartbeat when low
    if (this.ghouls().length && ['playing', 'intro', 'advance'].includes(this.state)) {
      this.groanT -= dt;
      if (this.groanT <= 0) {
        this.sfx.groan(rand(-0.8, 0.8));
        this.groanT = rand(2.2, 5.5);
      }
    }
    if (this.hp <= 2 && ['playing', 'intro', 'advance', 'boss', 'volley'].includes(this.state)) {
      this.beatT -= dt;
      if (this.beatT <= 0) {
        this.sfx.heartbeat();
        this.beatT = this.hp === 1 ? 0.6 : 0.85;
      }
    }

    // camera rail + idle sway + shake + kill-punch zoom
    this.shakeT = Math.max(0, this.shakeT - dt);
    const cam = this.camera;
    cam.position.z = this.baseZ;
    cam.position.x = Math.sin(this.time * 0.5) * 0.15;
    cam.position.y = 1.6 + Math.sin(this.time * 1.1) * 0.04;
    // walking bob while the rail advances
    if (!this.settings.calm && (this.state === 'advance' || this.state === 'bossintro')) {
      const walk = this.stateT < 3.2 ? 1 : 0;
      cam.position.y += Math.abs(Math.sin(this.stateT * 7)) * 0.06 * walk;
      cam.position.x += Math.sin(this.stateT * 3.5) * 0.05 * walk;
    }
    if (this.shakeT > 0 && !this.settings.calm) {
      const s = this.shakeT * 0.35;
      cam.position.x += rand(-s, s);
      cam.position.y += rand(-s, s);
    }
    // glance up at a giant while one is on the field
    let lift = 0;
    if (this.boss && ['boss', 'volley', 'transform', 'question', 'bossdown'].includes(this.state)) {
      // his face belongs below his health bar, but not at the price of the street
      const head = this.boss.headWorldPos(new THREE.Vector3());
      const angle = Math.atan2(head.y - cam.position.y, Math.max(1, cam.position.z - head.z)) - 0.14;
      lift = Math.min(2.8, Math.max(1.6, 12 * Math.tan(angle)));
    }
    this.lookLift = (this.lookLift ?? 0) + (lift - (this.lookLift ?? 0)) * (1 - Math.exp(-dt * 2));
    cam.lookAt(0, 1.7 + this.lookLift, this.baseZ - 12);
    if (this.state === 'title') {
      // attract-screen flythrough: drift up the street, drifting toward the canal
      const t = this.time;
      const z = -10 - ((t * 1.6) % 300);
      cam.position.set(2.5 + Math.sin(t * 0.09) * 3.5, 2.6 + Math.sin(t * 0.13) * 0.8, z);
      if (this.shakeT > 0 && !this.settings.calm) cam.position.y += rand(-1, 1) * this.shakeT * 0.3;
      cam.lookAt(6 + Math.sin(t * 0.07) * 6, 1.6, z - 20);
    }
    this.gun.group.visible = !this.grapple && !['title', 'results', 'initials'].includes(this.state);
    // the shoulder lamp turns to a face this close, but must not burn it out
    this.lampLevel += ((this.grapple ? 0.09 : this.dark ? 0 : 1) - this.lampLevel) * (1 - Math.exp(-dt * 10));
    if (this.lamp) {
      this.lamp.intensity = this.lampPower * this.lampLevel;
      this.lamp.angle = this.grapple ? 0.9 : 0.5;
      this.lamp.target.position.lerp(this.grapple ? LAMP_NEAR : LAMP_FAR, 1 - Math.exp(-dt * 12));
    }
    this.fovKick *= Math.exp(-dt * 7);
    cam.fov = 60 + (this.settings.calm ? 0 : this.fovKick);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    this.gun.aimAt(this.aimLocal(cam));
    this.gun.volt = this.overdrive.glow;
    if (this.post) this.post.volt = this.overdrive.glow;
    this.gun.update(dt, this.time);

    this.reticle.update(dt, this.time, this.state === 'boss' ? this.boss : this.grapple || this.target?.isSurvivor ? null : this.target, cam.position);

    // Every word on the screen, none in the way of another. What is being typed
    // comes first, then the nearest.
    const tags = [];
    for (const z of this.zombies) {
      if (!z.wl || !z.label.visible || !z.group.visible) continue;
      const d = z.group.position.distanceTo(cam.position);
      z.wl.dim(1 - this.gloom * (z === this.target ? 0 : Math.min(0.4, Math.max(0, (d - 5) / 12))));
      z.wl.scale = z.scale ?? 1;
      z.wl.d = z === this.target ? 0 : d;
      z.wl.sprite.renderOrder = -z.wl.d; // should it come to the worst, the nearest on top
      tags.push(z.wl);
    }
    placeLabels(tags.sort((a, b) => a.d - b.d), cam, dt, this.hudBoxes());
    if (this.post) this.post.words = tags.filter((wl) => wl.shown).map((wl) => wl.sprite);

    this.updateTypebar();
    this.updatePowers();
  }

  updateBoss(dt) {
    if (!this.boss) return;
    const ev = this.boss.update(dt, this.camera.position);
    if (ev === 'step') { this.sfx.stomp(); this.shakeT = Math.max(this.shakeT, 0.1); }
    if (ev === 'throw' && this.state === 'volley' && !this.volleyThrown) this.spawnVolley();
    if (this.boss.dead) { this.boss.dispose(this.scene); this.boss = null; }
  }

  updateZombies(dt, harmless = false) {
    const slow = this.freezeT > 0 ? 0.3 : 1;
    this.grapple?.update(dt);
    // only the nearest few are worth all their triangles, and a shadow
    this.ghouls().map((z) => ({ z, d: z.group.position.distanceToSquared(this.camera.position) }))
      .sort((a, b) => a.d - b.d).forEach(({ z }, i) => { z.rank = i; });
    this.jostle(dt);
    // as long as somebody screams, nobody else can be read
    const noise = this.zombies.some((z) => z.state === 'scream');
    for (const z of this.ghouls()) z.garble(noise && z.state !== 'scream' ? z.wl.jumble ?? jumble(z.word) : null);
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      const ev = z.update(dt, this.camera.position, this.grapple && this.grapple.z !== z ? 0.25 : z.state === 'grab' ? 1 : slow); // the others let it eat
      // a burning corpse sheds embers and smoke
      if (!z.isFloater && z.state === 'dying' && z.stateT > 0.4 && z.stateT < 1.5) {
        const at = z.fleshWorldPos(new THREE.Vector3());
        if (Math.random() < 0.7) this.fx.spark(at, 2, z.kind === 'bloater' ? 0x9aff40 : 0xff7a28, 1.4, -2.5, 1.1);
        if (Math.random() < 0.12) this.fx.puff(at, { color: 0x2a2624, size: 0.4, grow: 3, ttl: 1.6, opacity: 0.35 });
      }
      // a leg short, it leaves a trail
      if (z.trail > 0 && z.state !== 'dying') {
        z.trail -= dt;
        if (Math.floor(z.trail * 2.5) !== Math.floor((z.trail + dt) * 2.5)) this.fx.splat(z.group.position, rand(0.35, 0.7));
      }
      if (ev === 'scream') { this.sfx.scream(); this.shakeT = Math.max(this.shakeT, 0.3); }
      if (ev === 'wave') this.effects.ring(z.headWorldPos(new THREE.Vector3()), 0xc090ff);
      if (ev === 'catch' && z.prey) this.lose(z.prey);
      if (ev === 'safe') this.rescue(z); // whoever was behind them is not any more
      if (ev === 'bang') { this.sfx.bang(); this.world?.ways.rattle(z.way); }
      if (ev === 'burst') {
        this.sfx.burst();
        this.world?.ways.burst(z.way);
        const at = new THREE.Vector3(z.way.x + 0.3, 1.2, z.way.z);
        for (let k = 0; k < 4; k++) this.fx.puff(at.clone().setY(0.4 + k * 0.6), { color: 0x6a5c4c, size: 0.7, grow: 2.5, ttl: 1.3, opacity: 0.3, vel: new THREE.Vector3(rand(0.8, 2), 0.2, rand(-0.6, 0.6)) });
        this.fx.spray(at, new THREE.Vector3(1.2, 0, 0), 24, 0.9, 0x5a4430);
      }
      if (ev === 'smash') {
        this.sfx.glass();
        this.world?.ways.smash(z.way);
        const at = new THREE.Vector3(z.way.x + 0.2, z.way.y + 0.8, z.way.z);
        this.fx.spray(at, new THREE.Vector3(1.3, 0, 0.3), 34, 0.8, 0xa8c8e8);
        this.fx.spark(at, 14, 0xc8e0ff, 5);
      }
      if (ev === 'thud') {
        const at = z.group.position;
        this.sfx.thud();
        this.fx.puff(at.clone().setY(0.25), { color: 0x6a665e, size: 0.9, grow: 2.5, ttl: 1, opacity: 0.35 });
        this.fx.splat(at, rand(0.8, 1.2));
        if (at.distanceTo(this.camera.position) < 16) this.shakeT = Math.max(this.shakeT, 0.12);
      }
      if (ev === 'splash') { if (z.way) this.breakGround(z.group.position); else this.spawnSplash(z.group.position); }
      if (ev === 'launch') this.sfx.whoosh();
      if (ev === 'step' && z.group.position.distanceTo(this.camera.position) < 14) {
        this.sfx.stomp();
        this.shakeT = Math.max(this.shakeT, 0.12);
      }
      if (ev === 'strike') {
        const live = !harmless && ['playing', 'intro', 'advance', 'volley'].includes(this.state);
        if (z.isProjectile) {
          if (live) {
            this.damagePlayer(z.damage);
            this.fx.spark(this.camera.position.clone().add(new THREE.Vector3(0, 0, -0.8)), 20, 0xffc870, 4);
          }
        } else if (z.kind === 'bloater') {
          // it bursts all over you
          if (live) this.damagePlayer(1);
          this.killZombie(z, { blast: true, chain: 0 });
          this.post?.splat('hurt');
        } else {
          // in reach: it grabs hold, if it has the hands for it and you are free
          if (live && z.grabs && !this.grapple && this.state !== 'advance') this.grapple = new Grapple(this, z);
          else {
            if (live) this.damagePlayer(z.armless ? 1 : z.damage);
            z.knockback();
          }
        }
      }
      if (z.state === 'dying') this.letGo(z);
      if (z.dead) {
        z.dispose(this.scene);
        const j = this.zombies.indexOf(z);
        if (j !== -1) this.zombies.splice(j, 1);
      }
    }
  }

  // What the HUD takes up, for the words to keep clear of (see placeLabels).
  hudBoxes() {
    if (this.boxes && this.time < this.boxes.until) return this.boxes;
    const H = window.innerHeight, W = window.innerWidth;
    const boxes = this.boxes = { until: this.time + 0.25, top: 0.66, taken: [] };
    const rect = (id) => { const r = $(id).getBoundingClientRect?.(); return r?.width && r.height ? r : null; };
    // the score line, all the way across: words between its parts would be hard to find
    const line = ['p1', 'hi', 'battery'].map(rect).filter(Boolean);
    if (line.length) boxes.top = Math.max(0.5, 1 - (2 * (Math.max(...line.map((r) => r.bottom)) + 6)) / H);
    for (const r of ['powers', 'bossui'].map(rect).filter(Boolean)) {
      boxes.taken.push({ x: (r.left + r.right - W) / H, y: 1 - (r.top + r.bottom) / H, w: (2 * r.width) / H, h: (2 * r.height) / H });
    }
    return boxes;
  }

  // ---------------- HUD ----------------
  updateHUD() {
    if (this.post) this.post.lowHP = this.hp <= 1 ? 1 : this.hp === 2 ? 0.45 : 0;
    this.heartEls.forEach((h, i) => h.classList.toggle('empty', i >= this.hp));
    this.hud.score.textContent = num(this.lang, this.score);
    const hi = Math.max(this.score, this.hiScore ?? 0);
    $('hiscore').textContent = num(this.lang, hi);
    const m = this.multiplier();
    this.hud.combo.textContent = this.combo >= 5 ? `${this.combo} COMBO` : '';
    this.hud.combo.classList.toggle('hot', this.combo >= 50);
    this.hud.mult.textContent = m > 1 || this.doubled ? `x${m * (this.doubled ? 2 : 1)}` : '';
    this.hud.combobar.style.width = `${m >= 8 ? 100 : (this.combo % 10) * 10}%`;
  }

  updatePowers() {
    const parts = [];
    if (this.freezeT > 0) parts.push(`<div class="pw" style="color:#80e0ff">${this.tr('hudFreeze')} ${this.freezeT.toFixed(1)}</div>`);
    if (this.doubleT > 0) parts.push(`<div class="pw" style="color:#d090ff">${this.tr('hudDouble')} ${this.doubleT.toFixed(1)}</div>`);
    const html = parts.join('');
    if (html !== this.powersHTML) {
      this.powersHTML = html;
      this.hud.powers.innerHTML = html;
      this.updateHUD();
    }
  }

  updateTypebar() {
    const z = this.target;
    if (['playing', 'intro', 'volley'].includes(this.state) && z && !this.grapple && z.state !== 'dying') {
      const html = z.wl.html(z.progress);
      if (html !== this.typebarHTML) { this.typebarHTML = html; this.hud.typebar.innerHTML = html; }
    } else if (this.typebarHTML) {
      this.typebarHTML = '';
      this.hud.typebar.innerHTML = '';
    }
  }
}
