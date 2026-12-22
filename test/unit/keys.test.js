import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KeyStats, practiceWeights } from '../../src/keys.js';

function play(stats, ch, hits, misses) {
  for (let i = 0; i < misses; i++) { stats.miss(ch); stats.hit(ch); }
  for (let i = misses; i < hits; i++) stats.hit(ch);
}

test('the worst keys come first and clean or rare ones are left out', () => {
  const s = new KeyStats();
  play(s, 'a', 20, 0);
  play(s, 'q', 6, 4);
  play(s, 'z', 9, 1);
  play(s, 'x', 1, 1);
  assert.deepEqual(s.weakest(5), [{ ch: 'q', accuracy: 0.6 }, { ch: 'z', accuracy: 0.9 }]);
  assert.equal(s.weakest(1).length, 1);
});

test('a burst of typos on one letter counts once', () => {
  const s = new KeyStats();
  for (let i = 0; i < 8; i++) s.miss('q');
  assert.equal(s.keys.get('q').misses, 1);
  s.hit('q');
  s.miss('q');
  assert.equal(s.keys.get('q').misses, 2);
});

test('a mastered key fades out over a few clean runs', () => {
  let s = new KeyStats();
  play(s, 'q', 6, 4);
  const start = practiceWeights(s).q;
  assert.equal(start, 1);
  for (let run = 0; run < 6; run++) {
    const clean = new KeyStats();
    play(clean, 'q', 20, 0);
    play(clean, 'z', 8, 2);
    s = KeyStats.merge(s, clean);
  }
  assert.equal(practiceWeights(s).z, 1);
  assert.ok((practiceWeights(s).q ?? 0) < 0.2, `q still weighs ${practiceWeights(s).q}`);
});
