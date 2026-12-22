import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { dialAt, NORMAL, ELEVEN } from '../../src/dial.js';
import { PICKUPS } from '../../src/levels.js';
import { newGame, startPlaying, step, press, onlyGhoul, type } from './helpers/game.js';

mock.timers.enable({ apis: ['setTimeout'] });

test('the dial goes to eleven, and every notch is harder and pays more', () => {
  assert.equal(ELEVEN, 11);
  for (let n = 2; n <= ELEVEN; n++) {
    for (const key of ['pace', 'crowd', 'count', 'words', 'reward']) assert.ok(dialAt(n)[key] >= dialAt(n - 1)[key], `${key} at ${n}`);
    assert.ok(dialAt(n).pace > dialAt(n - 1).pace && dialAt(n).reward > dialAt(n - 1).reward);
  }
  assert.deepEqual(dialAt(NORMAL), { pace: 1, crowd: 1, count: 1, words: 0, reward: 1 });
});

test('eleven is a sea of them, and has no mercy', () => {
  const normal = newGame(), eleven = newGame({ settings: { dial: 11 } });
  for (const g of [normal, eleven]) startPlaying(g);
  assert.ok(eleven.waveSimult() >= normal.waveSimult() * 3);
  assert.ok(eleven.waveCount() >= normal.waveCount() * 2);
  for (const g of [normal, eleven]) type(g, onlyGhoul(g, 'crypt').word);
  assert.ok(eleven.score > normal.score * 2.5);
  // hurt, but nobody brings a medkit
  eleven.hp = 2;
  for (let i = 0; i < 60; i++) eleven.spawnPickup();
  const types = new Set(eleven.zombies.filter((z) => z.isPickup).map((z) => z.type));
  assert.ok(!types.has('medkit') && types.size === Object.keys(PICKUPS).length - 1);
  eleven.addScore(100000);
  assert.equal(eleven.hp, 2);
  // and coffee is off
  eleven.damagePlayer(2);
  assert.equal(eleven.state, 'gameover');
  press(eleven, 'Enter');
  assert.equal(eleven.state, 'results');
});

test('the daily run is not for turning up', () => {
  const g = newGame({ settings: { mode: 'daily', dial: 11 } });
  g.startGame();
  assert.equal(g.speed, 1);
  assert.equal(g.waveCount(), g.fight.count);
  step(g, 0.1);
});
