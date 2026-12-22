// The demo: long scenes, always different ones, played by somebody who could be
// a human being.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { PLACES } from '../../src/levels.js';
import { demoFights } from '../../src/modes.js';
import { seededRandom } from '../../src/rng.js';
import { Typist, neighbours } from '../../src/typist.js';
import { newGame, startPlaying, step, addGhoul } from './helpers/game.js';

mock.timers.enable({ apis: ['setTimeout'] });

test('neighbouring keys, on either keyboard', () => {
  assert.deepEqual(neighbours('g').sort(), ['b', 'f', 'h', 't', 'v', 'y'].sort());
  assert.deepEqual(neighbours('g', 'de').sort(), ['b', 'f', 'h', 't', 'v', 'z'].sort());
  assert.deepEqual(neighbours('q').sort(), ['a', 'w']);
  assert.deepEqual(neighbours('-'), []);
});

test('the programme shows everything there is before it repeats itself', () => {
  for (const seed of [1, 2, 3]) {
    const fight = demoFights(seededRandom('show', seed)), list = Array.from({ length: 12 }, (_, i) => fight(i));
    assert.equal(fight(3), list[3], 'and does not change its mind');
    assert.deepEqual(list.filter((f) => f.place).map((f) => f.place).sort(), Object.keys(PLACES).sort());
    assert.deepEqual(list.filter((f) => f.type === 'boss').map((f) => f.boss).sort(), ['chancellor', 'chef', 'gondolier']);
    const areas = list.filter((f) => f.type === 'area').map((f) => `${f.stage}-${f.area}`);
    assert.equal(new Set(areas).size, 9);
  }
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

test('every scene of the demo takes its time, and then comes the next', () => {
  const g = newGame({ settings: { startStage: 2, dial: 11, mode: 'daily' } });
  g.startDemo();
  assert.equal(g.dial.pace, 1, 'your settings are not for her');
  const lasted = {};
  for (let t = 0; t < 270 && g.demo; t += 1 / 15) { lasted[g.fightIdx] = (lasted[g.fightIdx] ?? 0) + 1 / 15; step(g, 1 / 15); }
  assert.ok(g.demo, 'nobody has touched a key');
  assert.ok(lasted[0] > 55 && lasted[1] > 55, JSON.stringify(lasted));
  assert.ok(g.fightIdx >= 1 && g.hp > 0);
  assert.ok(g.fightIdx >= 2 || lasted[1] < 200, 'it does move on');
});

test('after the show, the title comes back; a key brings it back at once', () => {
  const g = newGame();
  g.startDemo();
  assert.ok(document.body.classList.contains('demo'));
  g.fightIdx = 7;
  g.advanceFrom = g.baseZ;
  g.setState('advance');
  step(g, 0.1);
  assert.ok(!g.demo);
  assert.equal(g.state, 'title');
  assert.ok(!document.body.classList.contains('demo'));
  g.startDemo();
  g.onKey({ key: 'x', preventDefault() {} });
  assert.equal(g.state, 'title');
});
