// The deal with the player: every word can be read.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { newGame, startPlaying, step, type, addGhoul } from './helpers/game.js';
import { seededRandom } from '../../src/rng.js';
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
