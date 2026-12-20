import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, KINDS, PICKUPS, FIGHTS } from '../../src/levels.js';
import { TIER_COUNT, LANG_ORDER } from '../../src/words.js';

test('the campaign is three stages, each a run of areas then a boss', () => {
  assert.equal(FIGHTS.length, STAGES.reduce((n, s) => n + s.areas.length + 1, 0));
  for (const [si, s] of STAGES.entries()) {
    const fights = FIGHTS.filter((f) => f.stage === si);
    assert.equal(fights.at(-1).type, 'boss');
    assert.ok(fights.slice(0, -1).every((f) => f.type === 'area'));
  }
});

test('areas are well-formed', () => {
  for (const s of STAGES) {
    for (const l of LANG_ORDER) assert.ok(s.name[l], `stage name missing ${l}`);
    assert.ok(s.bossHP > 0);
    for (const a of s.areas) {
      assert.ok(a.tier >= 0 && a.tier < TIER_COUNT, `tier ${a.tier}`);
      assert.ok(a.count > 0 && a.simult > 0 && a.simult <= a.count);
      assert.ok(a.speed[0] > 0 && a.speed[0] <= a.speed[1]);
      for (const l of LANG_ORDER) assert.ok(a.sub[l], `area subtitle missing ${l}`);
      const weights = Object.entries(a.mix);
      for (const [kind] of weights) assert.ok(KINDS[kind], `unknown kind ${kind}`);
      const sum = weights.reduce((n, [, w]) => n + w, 0);
      assert.ok(Math.abs(sum - 1) < 1e-9, `mix weights sum to ${sum}`);
    }
  }
});

test('kinds and pickups are localized', () => {
  for (const table of [KINDS, PICKUPS]) {
    for (const [name, k] of Object.entries(table)) {
      for (const l of LANG_ORDER) assert.ok(k[l], `${name} missing ${l}`);
    }
  }
});
