// Game rules, played through the real Game class (see helpers/game.js).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { FIGHTS } from '../../src/levels.js';
import { loadScores } from '../../src/attract.js';
import { createRoute } from '../../src/modes.js';
import { bossText, endings } from '../../src/words.js';
const { Zombie } = await import('../../src/zombie.js');
const { Ways } = await import('../../src/ways.js');
import { $, emit, newGame, startPlaying, step, stepUntil, press, type, onlyGhoul, addGhoul, lastGhoul } from './helpers/game.js';

// the game may only use browser timers for cosmetics, never for rules
mock.timers.enable({ apis: ['setTimeout'] });

test('typing a word drops its ghoul and scores', () => {
  const g = newGame();
  startPlaying(g);
  const z = onlyGhoul(g, 'crypt');
  type(g, 'cry');
  assert.equal(g.target, z);
  type(g, 'pt');
  assert.equal(z.state, 'dying');
  assert.equal(g.kills, 1);
  assert.equal(g.hits, 5);
  assert.ok(g.score > 0);
});

test('a typo breaks the combo but keeps the lock', () => {
  const g = newGame();
  startPlaying(g);
  const z = onlyGhoul(g, 'crypt');
  type(g, 'crx');
  assert.equal(g.combo, 0);
  assert.equal(g.misses, 1);
  assert.equal(g.target, z);
  assert.equal(z.progress, 2);
});

test('clearing the last ghoul moves on to the next district', () => {
  const g = newGame();
  startPlaying(g);
  lastGhoul(g, 'crypt');
  type(g, 'crypt');
  assert.equal(g.state, 'junction');
  assert.equal(stepUntil(g, 'advance'), 'advance', 'nobody has to turn off');
  step(g, 5);
  assert.equal(g.fightIdx, 1);
  assert.equal(g.fight.place, undefined);
});

test('typing a street sign turns off the street, and the next district lies in there', () => {
  const g = newGame(), entered = [];
  g.world = { setMood() {}, enter: (place) => entered.push(place), dark: false };
  startPlaying(g);
  lastGhoul(g, 'crypt');
  type(g, 'crypt');
  const signs = g.zombies.filter((z) => z.isSign);
  assert.equal(signs.length, 2);
  assert.notEqual(signs[0].word[0], signs[1].word[0]);
  type(g, signs[1].word.slice(0, 2));
  press(g, 'Backspace'); // second thoughts
  type(g, signs[0].word);
  assert.equal(g.state, 'advance');
  stepUntil(g, 'playing');
  assert.equal(g.fightIdx, 1);
  assert.equal(g.fight.place, signs[0].place);
  assert.equal(entered.at(-1), signs[0].place);
  assert.equal($('blackout').classList.contains('on'), false);
  g.killed = g.waveCount() - 1;
  g.countKill();
  stepUntil(g, 'intro');
  assert.equal(entered.at(-1), null, 'back on the street');
  g.fightIdx = 1; // coffee takes you back in there
  g.continueGame();
  assert.equal(entered.at(-1), signs[0].place);
});

test('every place keeps the promise on its sign', () => {
  const into = (place) => {
    const g = newGame();
    startPlaying(g);
    g.route.choose(1, place);
    g.fightIdx = 1;
    g.startWave();
    return g;
  };
  const vault = into('vault');
  assert.equal(vault.addScore(100), 200);
  assert.equal(into('theatre').addScore(100), 100);
  assert.ok(into('theatre').pickupsLeft > FIGHTS[1].pickups);
  const crypt = into('crypt');
  crypt.world = { setMood() {}, enter() {}, ways: { windows: [], find: (kind) => (kind === 'graves' ? { x: 2, z: crypt.baseZ - 9 } : null) } };
  crypt.setState('playing');
  let risen = 0;
  for (let i = 0; i < 40; i++) {
    crypt.spawnZombie();
    const z = crypt.zombies.at(-1);
    if (z.state === 'rise') { risen++; assert.equal(z.group.position.x, 2); }
    z.dispose(crypt.scene);
    crypt.zombies = [];
  }
  assert.ok(risen > 8, `${risen} of 40 out of a grave`);
  crypt.killed = crypt.waveCount() - 1;
  crypt.countKill();
  assert.ok(crypt.overdrive.charge > 0.99);
});

test('pausing on the way to the next district does not throw the player back', () => {
  const g = newGame();
  startPlaying(g);
  lastGhoul(g, 'crypt');
  type(g, 'crypt');
  g.leaveJunction();
  step(g, 3);
  assert.equal(g.state, 'advance');
  const { baseZ, stateT } = g;
  assert.ok(baseZ < -1);
  press(g, 'Escape');
  assert.equal(g.state, 'pause');
  press(g, 'Escape');
  assert.equal(g.state, 'advance');
  assert.equal(g.stateT, stateT);
  step(g, 1 / 30);
  assert.ok(g.baseZ <= baseZ, `rail jumped from ${baseZ} to ${g.baseZ}`);
});

test('a chain of kills waits while the game is paused', () => {
  const g = newGame();
  startPlaying(g);
  lastGhoul(g, 'crypt');
  g.collectPickup({ type: 'bomb', headWorldPos: (v) => v.set(0, 1, -5), die() {} });
  press(g, 'Escape');
  mock.timers.tick(5000);
  assert.equal(g.kills, 0, 'napalm burned through the pause screen');
  press(g, 'Escape');
  step(g, 1);
  assert.equal(g.kills, 1);
  assert.equal(g.state, 'junction', 'the wave never ended');
});

test('a bloater takes its neighbours along', () => {
  const g = newGame();
  startPlaying(g);
  const bloater = onlyGhoul(g, 'gut');
  bloater.kind = 'bloater';
  addGhoul(g, 'moan');
  type(g, 'gut');
  assert.equal(g.kills, 1);
  step(g, 0.5);
  assert.equal(g.kills, 2);
});

test('a tough one loses a leg, gets a new word and dies of that', () => {
  const g = newGame();
  startPlaying(g);
  const z = onlyGhoul(g, 'crypt');
  Object.assign(z, { tough: true, leg: 0 });
  type(g, 'crypt');
  assert.equal(g.kills, 0);
  assert.equal(z.state, 'trip');
  assert.notEqual(z.word, 'crypt');
  assert.equal(z.progress, 0);
  step(g, 1.2);
  assert.ok(z.crawl);
  type(g, z.word);
  assert.equal(z.state, 'dying');
  assert.equal(g.kills, 1);
});

// let the only ghoul on the street walk up and take hold
function getGrabbed(g, word = 'crypt') {
  g.pickupsLeft = 0;
  g.spawned = g.waveCount(); // nobody else is coming
  const z = onlyGhoul(g, word);
  z.group.position.z = g.baseZ - 4;
  for (let i = 0; i < 300 && !g.grapple; i++) step(g, 1 / 30);
  assert.equal(z.state, 'grab');
  return z;
}

test('typing the panic word in time gets a ghoul off you unharmed', () => {
  const g = newGame();
  startPlaying(g);
  const z = getGrabbed(g), hp = g.hp;
  assert.notEqual(z.word, 'crypt');
  press(g, 'Backspace');
  assert.equal(g.target, z, 'there is no letting go of this one');
  type(g, z.word);
  assert.equal(g.grapple, null);
  assert.equal(z.state, 'knock');
  assert.equal(z.word, 'crypt');
  assert.equal(z.progress, 0);
  assert.equal(g.hp, hp);
  assert.equal(g.kills, 0);
  step(g, 1);
  assert.ok(g.camera.position.z - z.group.position.z > 4, 'it was pushed well away');
  assert.ok(Math.abs(z.group.position.y) < 0.05, 'and stands on the street');
});

test('a panic word typed too late costs a heart', () => {
  const g = newGame();
  startPlaying(g);
  const z = getGrabbed(g), hp = g.hp;
  // its face is right in front of yours by then
  step(g, 1);
  const face = z.headWorldPos(g.camera.position.clone());
  assert.ok(face.distanceTo(g.camera.position) < 1.1, `${face.distanceTo(g.camera.position).toFixed(2)} m away`);
  step(g, 4);
  assert.equal(g.grapple, null);
  assert.equal(g.hp, hp - 1);
  assert.equal(z.word, 'crypt');
});

test('no hands, no hold: it bites at once', () => {
  const g = newGame();
  startPlaying(g);
  g.spawned = g.waveCount();
  const z = onlyGhoul(g, 'crypt'), hp = g.hp;
  z.corpse.sever('elbow0');
  z.corpse.sever('elbow1');
  z.group.position.z = g.baseZ - 4;
  for (let i = 0; i < 400 && g.hp === hp; i++) step(g, 1 / 30);
  assert.equal(g.hp, hp - 1);
  assert.equal(g.grapple, null);
});

// an overdrive in full swing, with two ghouls out
function discharged(g, words = ['crypt', 'moan']) {
  startPlaying(g);
  g.spawned = g.waveCount();
  g.pickupsLeft = 0;
  const [a, b] = [onlyGhoul(g, words[0]), addGhoul(g, words[1])];
  b.group.position.x = 3;
  g.overdrive.charge = 1;
  press(g, 'Enter');
  assert.ok(g.overdrive.active);
  return [a, b];
}

test('a long streak charges the battery, Enter discharges it', () => {
  const g = newGame();
  startPlaying(g);
  press(g, 'Enter');
  assert.ok(!g.overdrive.active, 'not without a charge');
  let letters = 0;
  while (!g.overdrive.ready && letters < 500) { type(g, onlyGhoul(g, 'graveyards').word); g.killed = 0; g.hp = 5; letters += 10; step(g, 0.1); g.state = 'playing'; }
  assert.ok(letters >= 60 && letters <= 200, `${letters} letters`);
  press(g, 'Enter');
  assert.ok(g.overdrive.active);
  step(g, 10);
  assert.ok(!g.overdrive.active && g.overdrive.charge === 0);
});

test('in overdrive every hit burns a letter off the neighbours', () => {
  const g = newGame();
  const [a, b] = discharged(g);
  type(g, 'c');
  assert.equal(b.word, 'moa');
  assert.equal(a.word, 'crypt', 'the target keeps its word');
  type(g, 'ryp');
  assert.equal(b.state, 'dying');
  assert.equal(g.kills, 1);
  type(g, 't');
  assert.equal(g.kills, 2);
});

test('in overdrive a boss loses his words from both ends', () => {
  const g = newGame();
  g.startGame();
  g.fightIdx = 3;
  g.startBoss();
  g.overdrive.charge = 1;
  press(g, 'Enter');
  const phrase = g.phrase, hp = g.bossHP;
  let typed = 0;
  while (g.bossHP === hp && typed < 100) { type(g, g.phrase[g.phraseProgress]); typed++; }
  assert.equal(g.bossHP, hp - 1);
  assert.ok(typed <= phrase.length / 2 + 2, `${typed} letters for ${phrase.length}`);
});

test('the power fails for the middle of the wave, and comes back', () => {
  const g = newGame({ settings: { mode: 'endless' } });
  g.world = { setMood() {}, enter() {}, dark: false };
  g.startGame();
  g.fightIdx = 2;
  g.startWave();
  stepUntil(g, 'playing');
  const lit = [];
  for (let k = 0; k < g.waveCount(); k++) {
    g.hp = 5;
    g.killed = k;
    step(g, 0.1);
    lit.push(!g.world.dark);
  }
  assert.ok(lit[0] && lit.at(-1));
  assert.ok(lit.filter((on) => !on).length >= 4);
  assert.equal(lit.join().split('true,false').length, 2, 'once, not on and off');
});

// put one of a certain kind on the street
function send(g, kind, word, x = 0, d = 20) {
  const z = new Zombie(word, x, g.baseZ - d, 0.8, { kind });
  g.scene.add(z.group);
  g.zombies.push(z);
  return z;
}
const shownOn = (z, targeted = false) => z.wl.glyphs(z.progress, targeted).map((l) => l.ch).join('');

test('a screamer scrambles everyone else\'s word until she is silenced', () => {
  const g = newGame();
  startPlaying(g);
  g.spawned = g.waveCount();
  const other = onlyGhoul(g, 'graveyard');
  const her = send(g, 'screamer', 'shroud', 2, 15.5);
  assert.equal(shownOn(other), 'graveyard');
  for (let i = 0; i < 200 && her.state !== 'scream'; i++) step(g, 1 / 30);
  step(g, 0.2);
  assert.notEqual(shownOn(other), 'graveyard');
  assert.equal(shownOn(other)[0], 'g');
  assert.equal(shownOn(her), 'shroud');
  type(g, 'gr');
  assert.equal(shownOn(other, true), 'graveyard', 'aimed at, it can be read');
  press(g, 'Backspace');
  type(g, 'shroud');
  step(g, 0.1);
  assert.equal(shownOn(other), 'graveyard');
});

test('a ghost\'s word fades, comes back for a typo, and can be typed blind', () => {
  const g = newGame();
  startPlaying(g);
  g.spawned = g.waveCount();
  onlyGhoul(g, 'x').dead = true;
  const z = send(g, 'ghost', 'moan', 0, 22);
  const seen = () => z.wl.glyphs(z.progress, false).filter((l) => l.alpha > 0.5).length;
  step(g, 0.5);
  assert.equal(seen(), 4);
  step(g, 5);
  assert.equal(seen(), 1, 'only the first letter is left');
  type(g, 'mx');
  step(g, 0.1);
  assert.equal(seen(), 4);
  step(g, 2);
  type(g, 'oan');
  assert.equal(z.state, 'dying');
});

test('a riot cop\'s word is typed from right to left', () => {
  const g = newGame();
  startPlaying(g);
  g.spawned = g.waveCount();
  onlyGhoul(g, 'x').dead = true;
  const z = send(g, 'riot', 'tpyrc');
  assert.equal(shownOn(z), 'crypt');
  type(g, 'tpy');
  assert.deepEqual(z.wl.glyphs(z.progress, true).map((l) => l.done), [false, false, true, true, true]);
  assert.equal(z.shield, null, 'two hits and the shield is gone');
  type(g, 'rc');
  assert.equal(z.state, 'dying');
});

test('they come through doors, windows and off balconies, and all can be shot', () => {
  const g = newGame();
  const spots = [-10, -20, -30].map((z) => ({ x: -12.4, y: 3.14, z }));
  const ways = new Ways(g.scene, { doors: spots, windows: spots, balconies: spots });
  g.world = { setMood() {}, enter() {}, ways };
  startPlaying(g);
  g.spawned = g.waveCount();
  onlyGhoul(g, 'x').dead = true;
  for (const [roll, word, state] of [[0.1, 'door', 'enter'], [0.3, 'window', 'drop'], [0.38, 'balcony', 'drop'], [0.9, 'street', 'walk']]) {
    const z = send(g, 'walker', word);
    g.findWayIn(z, roll, 0.5);
    assert.equal(z.state, state, word);
    for (let t = 0; t < 90 && !z.label.visible; t++) {
      assert.ok(!g.targetable(z), 'not before it can be seen');
      step(g, 1 / 30);
      ways.update(1 / 30, g.baseZ);
    }
    type(g, word);
    assert.equal(z.state, 'dying', word);
    step(g, 0.5);
  }
  assert.ok(ways.doors.some((d) => d.angle > 1.5), 'the door stays open');
  ways.update(1 / 30, g.baseZ - 60);
  assert.ok(ways.doors.every((d) => d.angle === 0), 'and is shut again when nobody looks');
  // every way is used once in a while, not twice in a row
  const first = ways.find('balconies', -10), second = ways.find('balconies', -10, 25);
  assert.ok(first && second && first !== second);
});

// somebody alive, with something behind them
function rescueMission() {
  const g = newGame({ settings: { mode: 'endless' } });
  g.startGame();
  g.fightIdx = 1;
  g.startWave();
  stepUntil(g, 'playing');
  onlyGhoul(g, 'x').dead = true;
  g.spawned = g.waveCount() - 2;
  g.killed = g.waveCount() - 2;
  g.pickupsLeft = 0;
  g.spawnSurvivor();
  g.spawned = g.waveCount(); // nobody else
  const [survivor, hunter] = g.zombies.slice(-2);
  return { g, survivor, hunter };
}

test('a survivor who is called in time gets away and gives you something', () => {
  const { g, survivor, hunter } = rescueMission();
  let shots = 0;
  g.gun.fire = () => { shots++; };
  g.hp = 3;
  step(g, 0.5);
  const killed = g.killed;
  type(g, survivor.word);
  assert.equal(shots, 0, 'nobody shoots at them');
  assert.equal(g.hp, 4);
  assert.equal(g.stage.saved, 1);
  assert.equal(g.killed, killed);
  step(g, 0.2);
  assert.equal(hunter.prey, null);
  step(g, 8);
  assert.ok(!g.zombies.includes(survivor), 'gone past you');
  assert.equal(g.stage.saved, 1, 'and counted once');
});

test('a survivor nobody calls becomes one more ghoul', () => {
  const { g, survivor, hunter } = rescueMission();
  const count = g.waveCount();
  for (let t = 0; t < 12 * 30 && survivor.isSurvivor; t++) step(g, 1 / 30);
  assert.ok(!survivor.isSurvivor);
  assert.equal(g.stage.lost, 1);
  assert.equal(g.waveCount(), count + 1);
  assert.ok(!g.targetable(survivor), 'still on the ground');
  g.killZombie(hunter);
  g.killed = g.waveCount() - 1;
  step(g, 5);
  assert.equal(g.state, 'playing', 'the wave is not over yet');
  assert.ok(g.targetable(survivor));
  g.hp = 5;
  type(g, survivor.word);
  assert.equal(g.state, 'advance');
});

test('with the hunter dead, a survivor makes it on their own, whatever explodes', () => {
  const { g, survivor, hunter } = rescueMission();
  step(g, 1);
  g.killZombie(hunter);
  g.explode(hunter, 0);
  g.killed = 0;
  step(g, 14);
  assert.equal(g.stage.saved, 1);
  assert.ok(!g.zombies.includes(survivor));
});

test('a runner goes over whoever is in its way', () => {
  const g = newGame();
  startPlaying(g);
  g.spawned = g.waveCount();
  onlyGhoul(g, 'x').dead = true;
  send(g, 'walker', 'slow', 0, 16);
  const z = send(g, 'runner', 'fast', 0, 18);
  z.speed = 2;
  let high = 0;
  for (let t = 0; t < 180; t++) { step(g, 1 / 30); high = Math.max(high, z.group.position.y); }
  assert.ok(high > 0.8, `only ${high.toFixed(2)} m up`);
  assert.ok(z.group.position.z > g.zombies.find((o) => o.word === 'slow').group.position.z);
});

test('in a crowd, every word can still be read', () => {
  const g = newGame();
  startPlaying(g);
  g.spawned = g.waveCount();
  onlyGhoul(g, 'x').dead = true;
  ['graveyard', 'crypt', 'moan', 'shroud', 'eyeball', 'bones', 'lantern', 'wither'].forEach((w, i) => send(g, 'walker', w, (i % 4) - 1.5, 11 + i * 0.8));
  const half = Math.tan(Math.PI / 6);
  const box = (z) => {
    const p = z.label.getWorldPosition(g.camera.position.clone());
    p.y += z.wl.lift * z.scale;
    p.applyMatrix4(g.camera.matrixWorldInverse);
    const k = 1 / (-p.z * half);
    return { word: z.word, x: p.x * k, y: p.y * k, w: z.label.scale.x * z.scale * k, h: z.label.scale.y * z.scale * k * 0.66 };
  };
  step(g, 0.6);
  const covered = {}; // tags may pass each other, but not stay there
  for (let i = 0; i < 20; i++) {
    step(g, 0.1);
    const boxes = g.zombies.map(box);
    boxes.forEach((a, k) => boxes.slice(k + 1).forEach((b) => {
      if (Math.abs(a.x - b.x) < (a.w + b.w) * 0.45 && Math.abs(a.y - b.y) < (a.h + b.h) * 0.45) covered[`${a.word}/${b.word}`] = (covered[`${a.word}/${b.word}`] ?? 0) + 1;
    }));
  }
  for (const [pair, n] of Object.entries(covered)) assert.ok(n <= 7, `${pair} for ${n / 10} s`);
});

test('delayed kills do not leak into the next run', () => {
  const g = newGame();
  startPlaying(g);
  onlyGhoul(g, 'crypt');
  g.collectPickup({ type: 'bomb', headWorldPos: (v) => v.set(0, 1, -5), die() {} });
  g.backToTitle();
  assert.deepEqual(g.pending, []);
});

// put the player in front of a boss with one phrase left to type
function lastPhrase(g, kind) {
  g.startGame();
  g.fightIdx = FIGHTS.findIndex((f) => f.boss === kind);
  g.startBoss();
  g.bossHP = 1;
  type(g, g.phrase);
}

test('a stage boss pays a bounty and the stage tally', () => {
  const g = newGame();
  lastPhrase(g, 'gondolier');
  assert.equal(stepUntil(g, 'tally'), 'tally');
  const before = g.score;
  assert.equal(stepUntil(g, 'advance'), 'advance');
  assert.ok(g.score >= before + 35000, 'accuracy and no-damage bonus');
});

test('the Chancellor pays the same bounty and tally, then the ending rolls', () => {
  const g = newGame();
  lastPhrase(g, 'chancellor');
  assert.equal(g.state, 'transform', 'there is more in him');
  stepUntil(g, 'boss');
  assert.equal(g.boss.boss, 'horror');
  assert.ok(bossText('chancellor').second.phrases.includes(g.phrase));
  g.bossHP = 1;
  type(g, g.phrase);
  assert.equal(g.state, 'question');
  const asked = g.score;
  const { text, ending } = g.question.answers[0];
  type(g, text);
  assert.ok(g.score >= asked + 5000, 'bounty');
  const before = g.score;
  assert.equal(stepUntil(g, 'tally'), 'tally');
  assert.equal(stepUntil(g, 'ending'), 'ending');
  assert.ok(g.score >= before + 35000, 'accuracy and no-damage bonus');
  assert.equal($('endingtitle').textContent, endings()[ending].title);
  press(g, 'Enter');
  assert.equal(g.state, 'results');
});

// finish one phrase and see what the boss does about it
function trick(kind) {
  const g = newGame();
  g.startGame();
  g.fightIdx = FIGHTS.findIndex((f) => f.boss === kind);
  g.startBoss();
  step(g, 6);
  if (kind === 'chancellor') { g.bossHP = 1; type(g, g.phrase); stepUntil(g, 'boss'); g.phrasesDone = 0; }
  type(g, g.phrase);
  assert.equal(g.state, 'volley');
  g.hp = 5;
  return g;
}

test('the Gondolier rams you, unless the bow breaks first', () => {
  const g = trick('gondolier'), [ram] = g.zombies, first = ram.word;
  const bow = () => g.act.bow(g.camera.position.clone()).z;
  const start = bow();
  step(g, 2.5);
  assert.ok(bow() > start + 1, 'he is coming');
  assert.ok(Math.abs(g.boss.group.position.z - g.act.at.z) < 0.6, 'and stands on his boat');
  type(g, first);
  assert.ok(ram.word !== first && ram.state !== 'dying', 'there is a second word');
  type(g, ram.word);
  assert.equal(stepUntil(g, 'boss'), 'boss');
  assert.equal(g.hp, 5);
  const h = trick('gondolier');
  assert.equal(stepUntil(h, 'boss'), 'boss');
  assert.equal(h.hp, 3, 'a boat hurts more than a fish');
});

test('the Chef sends fire along the ground, to be typed out', () => {
  const g = trick('chef');
  assert.equal(g.zombies.length, 3);
  step(g, 2);
  assert.ok(g.zombies.every((z) => g.targetable(z) && z.group.position.y < 0.5));
  const words = g.zombies.map((z) => z.word);
  type(g, words[0]);
  type(g, words[1]);
  step(g, 1);
  assert.equal(stepUntil(g, 'boss'), 'boss');
  assert.equal(g.hp, 4, 'one got through');
  assert.ok(g.act.heat > 0.2);
});

test('what is left of the Chancellor comes closer with every second, and has help', () => {
  const g = trick('chancellor');
  assert.ok(g.zombies.length >= 2 && g.zombies.every((z) => z.crawl));
  for (const z of [...g.zombies]) type(g, z.word);
  assert.equal(stepUntil(g, 'boss'), 'boss');
  step(g, 1);
  const far = -g.boss.group.position.z;
  for (let i = 0; i < 10; i++) { g.phraseTimer = 1; step(g, 0.4); }
  assert.ok(-g.boss.group.position.z < far - 2, 'closer');
  g.phraseTimer = 0.01;
  step(g, 0.8);
  assert.equal(g.hp, 4);
  step(g, 3);
  assert.ok(-g.boss.group.position.z > far - 2, 'and back again');
});

test('nothing of a boss stays behind', () => {
  const g = newGame(), before = g.scene.children.length;
  for (const kind of ['gondolier', 'chef', 'chancellor']) {
    g.startGame();
    g.fightIdx = FIGHTS.findIndex((f) => f.boss === kind) - 1;
    g.waveCleared();
    stepUntil(g, 'boss');
    assert.ok(g.act);
    g.backToTitle();
    assert.equal(g.act, null);
    assert.equal(g.scene.children.length, before, kind);
  }
});

test('Backspace lets go of a target at the price of the combo', () => {
  const g = newGame();
  startPlaying(g);
  const far = onlyGhoul(g, 'crypt');
  const near = addGhoul(g, 'moan');
  type(g, 'cry');
  press(g, 'Backspace');
  assert.equal(g.target, null);
  assert.equal(far.progress, 0);
  assert.equal(g.combo, 0);
  assert.equal(g.misses, 0, 'changing your mind is not a typo');
  type(g, 'moan');
  assert.equal(near.state, 'dying');
  type(g, 'crypt');
  assert.equal(far.state, 'dying');
});

test('Backspace without a target changes nothing', () => {
  const g = newGame();
  startPlaying(g);
  onlyGhoul(g, 'moan');
  type(g, 'moan');
  press(g, 'Backspace');
  assert.equal(g.combo, 4);
});

test('the WPM clock only runs while there is something to type', () => {
  const g = newGame();
  startPlaying(g);
  onlyGhoul(g, 'crypt');
  g.spawned = g.waveCount(); // nobody else is coming
  const t0 = g.typeTime;
  step(g, 1);
  assert.ok(Math.abs(g.typeTime - t0 - 1) < 0.05, 'runs with a ghoul on the street');
  type(g, 'crypt');
  const t1 = g.typeTime;
  step(g, 1);
  assert.equal(g.typeTime, t1, 'stands still on an empty street');
});

test('an empty street does not stay empty for long', () => {
  const g = newGame();
  startPlaying(g);
  onlyGhoul(g, 'crypt');
  g.spawnTimer = 1.9;
  type(g, 'crypt');
  step(g, 0.5);
  assert.ok(g.ghouls().some((z) => z.state !== 'dying'));
});

test('losing focus pauses a fight, and only a fight', () => {
  const g = newGame();
  emit('blur');
  assert.equal(g.state, 'title');
  startPlaying(g);
  emit('blur');
  assert.equal(g.state, 'pause');
  emit('blur');
  press(g, 'Escape');
  assert.equal(g.state, 'playing');
});

test('the demo carries on when nobody is looking', () => {
  const g = newGame();
  g.startDemo();
  emit('blur');
  assert.notEqual(g.state, 'pause');
});

test('the volume setting stays between silent and full', () => {
  const g = newGame({ settings: { volume: 0.2 } });
  const heard = [];
  g.sfx = { setVolume: (v) => heard.push(v), tick() {} };
  g.attract.sel = g.attract.visibleRows().findIndex((r) => r.key === 'volume');
  for (let i = 0; i < 4; i++) g.attract.adjust(-1);
  assert.equal(heard.at(-1), 0);
  for (let i = 0; i < 12; i++) g.attract.adjust(1);
  assert.equal(heard.at(-1), 1);
  assert.equal(g.announcer.volume, 1);
  assert.equal(newGame({ settings: { volume: 'loud' } }).settings.volume, 1);
});

test('reduced effects hold the camera still and reach every flashing part', () => {
  const camera = (calm) => {
    const g = newGame({ settings: { calm } });
    g.post = { splat() {} };
    g.world = { setMood() {}, enter() {} };
    g.applyEffects();
    startPlaying(g);
    for (const part of [g.post, g.world, g.gun, g.fx]) assert.equal(part.calm, calm);
    g.shakeT = 1;
    g.fovKick = 8;
    const y = [];
    for (let i = 0; i < 10; i++) { step(g, 1 / 30); y.push(g.camera.position.y); }
    return { fov: g.camera.fov, jump: Math.max(...y.slice(1).map((v, i) => Math.abs(v - y[i]))) };
  };
  const full = camera(false), calm = camera(true);
  assert.ok(full.fov > 60 && full.jump > 0.01);
  assert.equal(calm.fov, 60);
  assert.ok(calm.jump < 0.01, `camera still jumps by ${calm.jump}`);
});

test('the field report names the keys that went wrong', () => {
  const g = newGame();
  startPlaying(g);
  for (let i = 0; i < 6; i++) {
    onlyGhoul(g, 'maze');
    type(g, 'maxxze');
    g.spawned = 0;
    g.killed = 0;
  }
  g.showResults();
  assert.equal($('r-keys').textContent, 'Z 50%');
});

test('weak keys are remembered for the next run, but not from the demo', () => {
  const g = newGame();
  startPlaying(g);
  g.keys.hit('q');
  g.keys.miss('q');
  g.showResults();
  assert.deepEqual(JSON.parse(localStorage.getItem('tod-keys')), { q: [1, 1] });
  g.demo = true;
  g.showResults();
  assert.deepEqual(JSON.parse(localStorage.getItem('tod-keys')), { q: [1, 1] });
});

test('a run can start at a later stage; the demo always starts at the first', () => {
  const g = newGame({ settings: { startStage: 2 } });
  g.startGame();
  assert.equal(g.fight.stage, 2);
  assert.equal(g.fight.area, 0);
  g.startDemo();
  assert.equal(g.fightIdx, 0);
  assert.equal(newGame({ settings: { startStage: 7 } }).settings.startStage, 0);
});

// skip to the end of the current wave
function clearWave(g) {
  stepUntil(g, 'playing');
  lastGhoul(g, 'crypt');
  type(g, 'crypt');
}

test('endless goes on past the end of the street', () => {
  const g = newGame({ settings: { mode: 'endless' } });
  g.startGame();
  let farthest = 0;
  for (let wave = 0; wave < 30; wave++) {
    assert.equal(g.fightIdx, wave);
    clearWave(g);
    assert.equal(g.state, wave % 3 === 0 ? 'junction' : 'advance');
    stepUntil(g, 'intro');
    farthest = Math.min(farthest, g.baseZ);
  }
  assert.ok(farthest < -250 && farthest >= -340, `walked to ${farthest}`);
  assert.equal($('blackout').classList.contains('on'), false);
});

test('endless has no continues and its own score table', () => {
  const g = newGame({ settings: { mode: 'endless' } });
  startPlaying(g);
  g.score = 999999;
  g.damagePlayer(5);
  assert.equal(g.state, 'gameover');
  press(g, 'Enter');
  assert.equal(g.state, 'results');
  press(g, 'Enter');
  assert.equal(g.state, 'initials');
  type(g, 'abc');
  press(g, 'Enter');
  assert.deepEqual(loadScores('endless')[0], { name: 'ABC', score: 999999 });
  assert.equal(loadScores('campaign')[0].score, 250000);
});

test('the campaign still sells coffee', () => {
  const g = newGame();
  startPlaying(g);
  g.damagePlayer(5);
  press(g, 'Enter');
  assert.equal(g.coffees, 1);
  assert.equal(g.state, 'intro');
});

test('the daily run sends the same ghouls to slow and fast typists', () => {
  // kill each ghoul after a while and note who came; weak keys and speed
  // settings must not matter either
  const day = '2026-12-22';
  const run = (patience, settings, keys) => {
    const g = newGame({ settings: { mode: 'daily', ...settings } });
    localStorage.setItem('tod-keys', JSON.stringify(keys));
    g.startGame();
    g.day = day;
    g.route = createRoute('daily', { day });
    g.startWave();
    const came = [];
    const spawn = g.spawnZombie.bind(g);
    g.spawnZombie = () => { spawn(); const z = g.zombies.at(-1); came.push(`${z.kind} ${z.word}`); };
    for (let i = 0; i < 400 && g.fightIdx === 0 && g.state !== 'advance'; i++) {
      step(g, patience);
      const z = g.ghouls().find((o) => o.state !== 'dying' && o.state !== 'rise');
      if (z) g.killZombie(z);
      g.hp = 5;
    }
    return came;
  };
  const fast = run(0.2, {}, {}), slow = run(1.5, { speed: 2, horde: 2, theme: 'tech' }, { e: [1, 20] });
  assert.equal(fast.length, slow.length);
  // a word may differ where it would have clashed with one still on the street
  const same = fast.filter((z, i) => z === slow[i]).length;
  assert.ok(same / fast.length > 0.6, `${same} of ${fast.length} alike: ${fast} / ${slow}`);
  assert.deepEqual(fast.map((z) => z.split(' ')[0]), slow.map((z) => z.split(' ')[0]));
});

test('the daily run ends with the tally and the report, and its scores last a day', () => {
  const g = newGame({ settings: { mode: 'daily' } });
  g.startGame();
  for (let i = 0; i < 3; i++) { clearWave(g); stepUntil(g, ['intro', 'boss']); }
  assert.equal(g.state, 'boss');
  g.bossHP = 1;
  type(g, g.phrase);
  assert.equal(stepUntil(g, 'results'), 'results');
  g.score = 999999;
  press(g, 'Enter');
  type(g, 'abc');
  press(g, 'Enter');
  assert.equal(loadScores('daily', g.day)[0].name, 'ABC');
  assert.notEqual(loadScores('daily', '1999-01-01')[0].name, 'ABC');
});
