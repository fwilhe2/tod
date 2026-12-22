// Game rules, played through the real Game class (see helpers/game.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, startPlaying, step, press, type, onlyGhoul, lastGhoul } from './helpers/game.js';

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
  assert.equal(g.state, 'advance');
  step(g, 8);
  assert.equal(g.fightIdx, 1);
});

test('pausing on the way to the next district does not throw the player back', () => {
  const g = newGame();
  startPlaying(g);
  lastGhoul(g, 'crypt');
  type(g, 'crypt');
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
