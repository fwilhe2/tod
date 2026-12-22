import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoute, endlessFight } from '../../src/modes.js';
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
