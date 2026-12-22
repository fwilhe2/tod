import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seededRandom, today } from '../../src/rng.js';
import { createRoute, endlessFight, dailyFights } from '../../src/modes.js';
import { FIGHTS } from '../../src/levels.js';

test('the campaign runs through every fight and ends', () => {
  const r = createRoute('campaign');
  assert.equal(r.start, 0);
  assert.deepEqual(FIGHTS.map((_, i) => r.fight(i)), FIGHTS);
  assert.equal(r.fight(FIGHTS.length), undefined);
  assert.equal(r.fight(createRoute('campaign', { startStage: 1 }).start).stage, 1);
});

test('endless never runs out and every lap is harder', () => {
  for (let i = 0; i < 100; i++) {
    const now = endlessFight(i), lapLater = endlessFight(i + 9);
    assert.equal(now.type, 'area');
    assert.ok(now.simult <= now.count);
    assert.ok(lapLater.count > now.count && lapLater.speed[0] > now.speed[0] && lapLater.simult >= now.simult);
  }
  assert.deepEqual(endlessFight(0).speed, FIGHTS[0].speed);
});

test('the daily route depends on nothing but the date', () => {
  assert.deepEqual(dailyFights('2026-12-22'), dailyFights('2026-12-22'));
  const routes = new Set();
  for (let d = 1; d <= 28; d++) {
    const fights = dailyFights(`2027-02-${d}`);
    assert.deepEqual(fights.map((f) => f.type), ['area', 'area', 'area', 'boss']);
    assert.notEqual(fights[3].boss, 'chancellor');
    routes.add(fights.map((f) => `${f.stage}${f.area ?? f.boss}`).join());
  }
  assert.ok(routes.size > 10, `only ${routes.size} different days in four weeks`);
});

test('seeded dice repeat, differ by seed and cover the range', () => {
  const roll = (...seed) => { const r = seededRandom(...seed); return Array.from({ length: 2000 }, r); };
  assert.deepEqual(roll('a', 1), roll('a', 1));
  assert.notDeepEqual(roll('a', 1).slice(0, 3), roll('a', 2).slice(0, 3));
  const all = roll('a', 1);
  assert.ok(all.every((v) => v >= 0 && v < 1));
  assert.ok(Math.abs(all.reduce((a, b) => a + b) / all.length - 0.5) < 0.03);
  // first rolls of neighbouring seeds are what the spawner uses
  const firsts = Array.from({ length: 2000 }, (_, i) => seededRandom('2026-12-22', 0, 'ghoul', i)());
  assert.ok(Math.abs(firsts.reduce((a, b) => a + b) / 2000 - 0.5) < 0.03);
});

test('today is the local calendar day', () => {
  assert.equal(today(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
