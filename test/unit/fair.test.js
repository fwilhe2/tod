// The deal with the player: every word can be read, and a word that was
// started can be finished.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FIGHTS } from '../../src/levels.js';
import { newGame, startPlaying, step, type, addGhoul } from './helpers/game.js';
import { seededRandom } from '../../src/rng.js';
const { Floater } = await import('../../src/floater.js');
const { placeLabels } = await import('../../src/label.js');

mock.timers.enable({ apis: ['setTimeout'] });

const LONG = 'fresh brains today at half the price';

// a street with nobody on it, and nobody coming
function quiet(settings) {
  const g = newGame({ settings });
  startPlaying(g);
  g.spawned = g.waveCount();
  g.pickupsLeft = 0;
  for (const z of g.zombies) z.dispose(g.scene);
  g.zombies = [];
  return g;
}

function put(g, word, x, dist, more = {}) {
  const z = addGhoul(g, word);
  z.group.position.set(x, 0, g.baseZ - dist);
  z.baseLabelW = z.wl.baseW;
  return Object.assign(z, more);
}

// wait for something to happen, but not forever
function until(g, happened, limit = 15) {
  for (let t = 0; t < limit; t += 1 / 30) { if (happened()) return; step(g, 1 / 30); }
  assert.fail(`never happened: ${happened}`);
}

// where the pill with the word is on the screen: -1 .. 1 from edge to edge
function pill(g, z) {
  const { label } = z, cam = g.camera, half = Math.tan((cam.fov * Math.PI) / 360);
  const at = label.getWorldPosition(new THREE.Vector3()).applyMatrix4(cam.matrixWorldInverse), k = 1 / (-at.z * half);
  const w = label.scale.x * z.scale * k, h = label.scale.y * z.scale * k;
  const left = at.x * k - label.center.x * w, top = at.y * k + (1 - label.center.y) * h;
  return { word: z.word, left: left / cam.aspect, right: (left + w) / cam.aspect, top: top - (h * 10) / 96, bottom: top - (h * 74) / 96, high: (h * 64) / 96 };
}
const onScreen = (p) => p.left >= -1 && p.right <= 1 && p.top <= 1 && p.bottom >= -1;
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top;

test('words stay on the screen, however long, near or far to the side', () => {
  for (const aspect of [16 / 9, 4 / 3, 1]) {
    const g = quiet();
    g.camera.aspect = aspect;
    for (const [word, x, dist] of [['moan', -9, 7], ['crypt', 8, 5], [LONG, 0, 4], ['graveyard shift', -6, 12], ['howl', 14, 20]]) put(g, word, x, dist, { speed: 0 });
    step(g, 0.5);
    for (const z of g.ghouls().filter((o) => o.state === 'walk')) {
      const p = pill(g, z);
      assert.ok(onScreen(p), `${aspect.toFixed(2)}: ${JSON.stringify(p)}`);
      assert.ok(p.high > 0.05, `${z.word} is ${p.high.toFixed(3)} high`);
    }
  }
});

test('the word you are typing is in nobody\'s way, and clear of the score', () => {
  const g = quiet();
  const words = ['crypt', 'moan', 'graveyard', 'shroud', 'eyeball', 'bones', 'lantern', 'wither', 'howl', 'tomb', 'plague', 'vermin'];
  words.forEach((w, i) => put(g, w, (i % 4) - 1.5, 6 + i * 0.7, { speed: 0, slot: i % 3 }));
  step(g, 0.5);
  type(g, 'ver'); // the last one in the queue
  step(g, 0.8);
  const mine = pill(g, g.target);
  assert.equal(mine.word, 'vermin');
  assert.ok(mine.top <= 0.67, `under the score line: ${mine.top.toFixed(2)}`);
  // another may slip by underneath, but not stay
  let near = 0;
  for (let i = 0; i < 20; i++) {
    step(g, 0.1);
    const now = pill(g, g.target), others = g.ghouls().filter((z) => z !== g.target);
    assert.ok(others.every((z) => z.label.renderOrder < g.target.label.renderOrder), 'on top of all others');
    if (others.some((z) => overlap(now, pill(g, z)))) near++;
  }
  assert.ok(near < 8, `${near / 10} s with something behind it`);
});

test('no crowd is too big for its words', () => {
  const dice = seededRandom('crowd', 1);
  for (let run = 0; run < 60; run++) {
    const cam = new THREE.PerspectiveCamera(60, [16 / 9, 4 / 3, 21 / 9][run % 3], 0.1, 400);
    cam.position.set(0, 1.6, 0);
    cam.updateMatrixWorld(true);
    const tags = Array.from({ length: 3 + (run % 16) }, () => {
      const sprite = new THREE.Sprite();
      sprite.position.set((dice() - 0.5) * 12, 1.6 + dice() * 2.7, -3 - dice() * 25);
      sprite.updateMatrixWorld(true);
      return { sprite, scale: 1, baseW: (3 + Math.floor(dice() * 10)) * 0.37 + 0.53, size: 0, dx: 0, dy: 0 };
    });
    for (let i = 0; i < 40; i++) placeLabels(tags, cam, 1 / 30);
    const boxes = tags.map((t) => {
      const p = t.sprite.position.clone().applyMatrix4(cam.matrixWorldInverse), k = 1 / (-p.z * Math.tan(Math.PI / 6));
      return { x: p.x * k + t.dx, y: p.y * k + t.dy, w: (t.size * t.baseW * 90) / 96, h: (t.size * 64) / 96 };
    });
    boxes.forEach((a, i) => {
      assert.ok(Math.abs(a.x) + a.w / 2 <= cam.aspect && a.y + a.h / 2 <= 0.67, 'on the screen');
      for (const b of boxes.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) > (a.w + b.w) / 2 - 0.004 || Math.abs(a.y - b.y) > (a.h + b.h) / 2 - 0.004, `${tags.length} words, two of them in one place`);
    });
  }
});

test('words keep out of whatever the HUD shows', () => {
  const g = quiet();
  const z = put(g, 'crypt', 0, 12, { speed: 0 });
  step(g, 0.5);
  const was = pill(g, z);
  g.hudBoxes = () => ({ top: 0.7, taken: [{ x: 0, y: (was.top + was.bottom) / 2, w: 0.8, h: 0.3 }] });
  step(g, 1);
  const is = pill(g, z), box = { left: -0.4 / g.camera.aspect, right: 0.4 / g.camera.aspect, top: (was.top + was.bottom) / 2 + 0.15, bottom: (was.top + was.bottom) / 2 - 0.15 };
  assert.ok(!overlap(is, box), JSON.stringify([was, is]));
  assert.ok(onScreen(is));
});

test('as long as your letters land, it does not get to you', () => {
  for (const [kind, dist] of [['walker', 3.2], ['runner', 4], ['crawler', 3], ['brute', 4]]) {
    const g = quiet(), hp = g.hp;
    const z = put(g, LONG, 0, dist, { kind, speed: 2, crawl: kind === 'crawler' });
    for (const ch of LONG) { type(g, ch); step(g, 0.9); } // one letter in 0.9 s is not fast
    assert.equal(z.state, 'dying', kind);
    assert.equal(g.hp, hp, kind);
    assert.equal(g.misses, 0, kind);
  }
});

test('it lunges for you, but the first letter still counts', () => {
  const g = quiet(), hp = g.hp;
  const z = put(g, 'crypt', 0, 3, { speed: 1 });
  until(g, () => z.state === 'attack');
  type(g, 'c');
  step(g, 0.9);
  assert.equal(g.grapple, null);
  type(g, 'rypt');
  assert.equal(z.state, 'dying');
  assert.equal(g.hp, hp);
});

test('stop typing and it does get to you, but you can go on where you were', () => {
  const g = quiet();
  const z = put(g, 'graveyard', 0, 3.5, { speed: 1.5 });
  z.corpse.sever('elbow0'); // nothing to grab you with: it bites
  z.corpse.sever('elbow1');
  type(g, 'grave');
  const hp = g.hp;
  until(g, () => g.hp < hp);
  assert.equal(g.hp, hp - 1);
  assert.equal(g.target, z);
  assert.equal(z.progress, 5);
  type(g, 'yard');
  assert.equal(z.state, 'dying');
});

test('grabbed in the middle of a word: shake it off, then finish the word', () => {
  const g = quiet();
  const near = put(g, 'moan', 0.4, 3.4, { speed: 2 }), far = put(g, 'graveyard', -1, 12, { speed: 0.4 });
  type(g, 'grave');
  until(g, () => g.grapple);
  assert.equal(g.grapple.z, near);
  const { misses, combo } = g;
  type(g, g.grapple.word[0] === 'y' ? 'a' : 'y'); // your fingers were quicker than your eyes
  assert.equal(g.misses, misses);
  assert.equal(g.combo, combo);
  type(g, g.grapple.word);
  assert.equal(g.grapple, null);
  assert.equal(g.target, far);
  assert.equal(far.progress, 5);
  type(g, 'yard');
  assert.equal(far.state, 'dying');
});

test('what grabs you keeps the word you had started on it', () => {
  const g = quiet();
  const z = put(g, 'graveyard', 0, 3.4, { speed: 2, shedQueue: [] });
  type(g, 'gra');
  until(g, () => g.grapple);
  type(g, g.grapple.word);
  assert.equal(z.word, 'graveyard');
  assert.equal(z.progress, 3);
  type(g, 'veyard');
  assert.equal(z.state, 'dying');
});

test('a started word goes on where you left it', () => {
  const g = quiet();
  const z = put(g, 'graveyard', 0, 14), other = put(g, 'gloom', 3, 10);
  z.progress = 5; // it had you by the throat in the meantime
  type(g, 'yard');
  assert.equal(z.state, 'dying');
  assert.equal(other.progress, 0);
  assert.equal(g.misses, 0);
});

test('one grab at a time: after it, the others keep their distance for a moment', () => {
  const g = quiet();
  const crowd = ['moan', 'howl', 'tomb', 'crypt'].map((w, i) => put(g, w, i - 1.5, 3.2, { speed: 1.5, shedQueue: [] }));
  let grabs = 0, free = 0, longest = 99;
  for (let t = 0; t < 40 && crowd.some((z) => z.state !== 'dying'); t += 1 / 30) {
    if (g.grapple) { if (grabs) longest = Math.min(longest, free); free = 0; type(g, g.grapple.word); grabs++; } else free += 1 / 30;
    step(g, 1 / 30);
  }
  assert.ok(grabs > 2, `${grabs} grabs`);
  assert.ok(longest > 2.2, `only ${longest.toFixed(1)} s in between`);
});

test('something else kills what you are typing at: the letters on their way are no typos', () => {
  const g = quiet();
  const z = put(g, 'graveyard', 0, 9), other = put(g, 'crypt', 3, 12);
  type(g, 'grav');
  const { combo, misses } = g;
  g.killZombie(z, { blast: true, chain: 1 });
  type(g, 'eya');
  assert.equal(g.misses, misses);
  assert.equal(g.combo, combo);
  type(g, 'c'); // and there you are again
  assert.equal(g.target, other);
  type(g, 'rypt');
  assert.equal(other.state, 'dying');
  step(g, 2);
  type(g, 'e');
  assert.equal(g.misses, misses + 1, 'two seconds later it is one');
});

test('neither cleavers nor canisters run away with a word you have started', () => {
  const g = quiet(), hp = g.hp;
  const at = (x, y, z) => new THREE.Vector3(x, y, g.baseZ + z);
  const cleaver = new Floater('graveyard', 'projectile', { prop: 'cleaver', from: at(0, 3, -14), to: at(0, 1.5, -0.6), time: 2 });
  const can = new Floater('shrouds', 'pickup', { type: 'freeze', z: g.baseZ - 14 });
  can.stateT = can.ttl - 1;
  for (const f of [cleaver, can]) { g.scene.add(f.group); g.zombies.push(f); }
  type(g, 's');
  for (const ch of 'hrouds') { step(g, 0.8); cleaver.air = 0; type(g, ch); }
  assert.ok(g.freezeT > 0);
  g.freezeT = 0;
  for (const ch of 'graveyard') { type(g, ch); step(g, 0.8); }
  assert.equal(cleaver.state, 'dying');
  assert.equal(g.hp, hp);
});

test('the hunter waits until you have called the survivor', () => {
  const g = quiet();
  g.spawned = 0;
  g.spawnSurvivor();
  const [s, hunter] = g.zombies;
  s.wl.setWord(s.word = LONG);
  until(g, () => hunter.group.position.distanceTo(s.group.position) < 2.2);
  for (const ch of LONG.slice(0, 8)) { type(g, ch); step(g, 0.5); }
  assert.ok(s.isSurvivor, 'still running');
  assert.equal(g.stage.lost, 0);
});

test('a boss who strikes in the middle of a sentence does not take it back', () => {
  const g = newGame();
  g.startGame();
  g.fightIdx = FIGHTS.findIndex((f) => f.boss === 'chef');
  g.startBoss();
  const { phrase, hp } = g;
  type(g, phrase.slice(0, 6));
  g.phraseTimer = 0.01;
  until(g, () => g.hp < hp, 3);
  assert.equal(g.hp, hp - 1);
  step(g, 0.1);
  assert.equal(g.phrase, phrase);
  assert.equal(g.phraseProgress, 6);
  assert.ok(g.phraseTimer > 4);
  type(g, phrase.slice(6));
  assert.equal(g.bossHP, g.bossMaxHP - 1);
});

test('a ghost\'s word comes back by itself, and once started you see what is next', () => {
  const g = quiet();
  const z = addGhoul(g, 'graveyard');
  z.thin = z.thin || []; z.group.position.z = g.baseZ - 20; z.speed = 0;
  const seen = (targeted = false) => z.wl.glyphs(z.progress, targeted).filter((l) => l.alpha > 0.5).length;
  let gone = 0, longest = 0;
  for (let i = 0; i < 300; i++) { step(g, 0.1); gone = seen() < 9 ? gone + 0.1 : 0; longest = Math.max(longest, gone); }
  assert.ok(longest > 1, 'it does fade');
  assert.ok(longest < 4.5, `gone for ${longest.toFixed(1)} s`);
  until(g, () => seen() === 1);
  type(g, 'g');
  step(g, 0.1);
  assert.equal(seen(true), 9, 'started: there it is');
  step(g, 1.2);
  z.held = 0;
  step(g, 8);
  for (let n = 1; n < 9; n++) {
    assert.ok(z.wl.glyphs(z.progress, true).slice(n, n + 2).every((l) => l.alpha === 1), `the letters after "${'graveyard'.slice(0, n)}"`);
    type(g, 'graveyard'[n]);
  }
  assert.equal(z.state, 'dying');
});

test('a junction waits for whoever is reading out a sign', () => {
  const g = newGame();
  startPlaying(g);
  g.fightIdx = FIGHTS.findIndex((f) => f.boss) - 2;
  g.startJunction(['theatre', 'crypt']);
  assert.equal(g.state, 'junction');
  step(g, 3);
  const sign = g.zombies.find((z) => z.isSign);
  for (const ch of sign.word.slice(0, -1)) { type(g, ch); g.stateT = Math.max(g.stateT, 15.9); step(g, 0.8); }
  assert.equal(g.state, 'junction');
  type(g, sign.word.at(-1));
  assert.equal(g.state, 'advance');
});
