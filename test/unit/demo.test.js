// The demo is played by somebody who could be a human being.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { seededRandom } from '../../src/rng.js';
import { Typist, neighbours } from '../../src/typist.js';
import { newGame, startPlaying, addGhoul } from './helpers/game.js';

mock.timers.enable({ apis: ['setTimeout'] });

test('neighbouring keys, on either keyboard', () => {
  assert.deepEqual(neighbours('g').sort(), ['b', 'f', 'h', 't', 'v', 'y'].sort());
  assert.deepEqual(neighbours('g', 'de').sort(), ['b', 'f', 'h', 't', 'v', 'z'].sort());
  assert.deepEqual(neighbours('q').sort(), ['a', 'w']);
  assert.deepEqual(neighbours('-'), []);
});

test('the typist is quick, but human', () => {
  const g = newGame();
  startPlaying(g);
  g.pickupsLeft = 0;
  const her = new Typist(g, seededRandom('verdana', 4)), keys = [];
  const real = g.typeCombat.bind(g);
  g.typeCombat = (ch) => { const z = g.target; keys.push({ t: g.time, ch, want: z?.word[z.progress] }); real(ch); };
  for (let t = 0; t < 150; t += 1 / 60) {
    g.killed = 0; g.hp = 5; g.spawned = g.waveCount();
    while (g.ghouls().filter((z) => z.state !== 'dying').length < 3) addGhoul(g, ['graveyard', 'moan', 'shroud', 'coffin', 'plague', 'zombie', 'butcher'].find((w) => !g.wordsInUse().some((o) => o[0] === w[0]))).speed = 0.3;
    her.update(1 / 60);
    g.advance(1 / 60);
  }
  const wpm = keys.length / 5 / 2.5, wrong = keys.filter((k) => k.want && k.ch !== k.want), share = wrong.length / keys.length;
  assert.ok(wpm > 27 && wpm < 55, `${wpm.toFixed(0)} words a minute`);
  assert.ok(share > 0.02 && share < 0.11, `${(100 * share).toFixed(1)}% typos`);
  assert.ok(wrong.filter((k) => neighbours(k.want).includes(k.ch)).length > wrong.length * 0.45, 'most of them one key off');
  const gaps = keys.slice(1).map((k, i) => k.t - keys[i].t), mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const spread = Math.sqrt(gaps.reduce((n, d) => n + (d - mean) ** 2, 0) / gaps.length) / mean;
  assert.ok(spread > 0.35, `no metronome: ${spread.toFixed(2)}`);
  assert.ok(Math.min(...gaps) > 0.05, 'and no machine gun');
});
