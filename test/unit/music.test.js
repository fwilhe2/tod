import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Solo, GROUND, STEPS, barOf, pitch, onGrid } from '../../src/music.js';

test('every letter plays a note of the chord\'s own scale', () => {
  const solo = new Solo();
  for (let i = 0; i < 2000; i++) {
    const step = i % STEPS, f = solo.play('the dead type badly'[i % 19], i % 150, step);
    const semitones = 12 * Math.log2(f / GROUND[barOf(step)]);
    assert.ok(Math.abs(semitones - Math.round(semitones)) < 1e-6);
    assert.ok([0, 3, 5, 7, 10].includes(((Math.round(semitones) % 12) + 12) % 12), `${semitones} above the root`);
    assert.ok(f > 150 && f < 2700, `${f.toFixed(0)} Hz`);
    if (step % 8 === 0) assert.ok([0, 7].includes(Math.round(semitones) % 12), 'bars start on the root or the fifth');
  }
});

test('a streak climbs', () => {
  const mean = (combo) => {
    const solo = new Solo();
    let sum = 0;
    for (let i = 0; i < 400; i++) sum += Math.log2(solo.play('graveyard'[i % 9], combo, 3) / pitch(3, 0));
    return sum / 400;
  };
  assert.ok(mean(100) > mean(0) + 0.4);
});

test('notes wait for the next sixteenth, never longer', () => {
  const eighth = 0.326, next = 10;
  for (let now = 9; now < 9.999; now += 0.0137) {
    const { time, step } = onGrid(now, 5, next, eighth);
    assert.ok(time >= now - 1e-6 && time - now <= eighth / 2 + 1e-6);
    const from = next - (((5 - step) % STEPS) + STEPS) % STEPS * eighth; // when that step started
    assert.ok(time >= from - 1e-6 && time < from + eighth - 1e-6, `${time} is not in step ${step}`);
  }
});
