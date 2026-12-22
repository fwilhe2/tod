import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS, jumble, configureWords, practiseLetters, pickWord, wordCount, typed, bossText, question, themeLabel, TIER_COUNT } from '../../src/words.js';

afterEach(() => {
  configureWords({ lang: 'en', theme: 'horror', umlauts: true });
  practiseLetters({});
});

test('pickWord avoids first letters already in use', () => {
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const inUse = [];
    for (let i = 0; i < 6; i++) {
      const w = pickWord(tier, inUse);
      assert.ok(!inUse.some((u) => u[0] === w[0]), `tier ${tier}: ${w} clashes with ${inUse}`);
      inUse.push(w);
    }
  }
});

test('pickWord clamps out-of-range tiers', () => {
  assert.equal(typeof pickWord(-3, []), 'string');
  assert.equal(typeof pickWord(99, []), 'string');
});

test('pickWord still returns a word when every first letter is taken', () => {
  const inUse = [...'abcdefghijklmnopqrstuvwxyzäöü'].map((c) => c + 'x');
  assert.equal(typeof pickWord(0, inUse), 'string');
});

test('every language/theme combination builds a word pool', () => {
  for (const lang of ['en', 'de']) {
    for (const theme of ['horror', 'office', 'kitchen', 'tech', 'classic', 'mixed']) {
      configureWords({ lang, theme });
      assert.ok(wordCount() > 100, `${lang}/${theme} has only ${wordCount()} words`);
      assert.ok(themeLabel(theme, lang));
    }
  }
});

test('German without umlauts folds them to ASCII everywhere the player types', () => {
  configureWords({ lang: 'de', theme: 'mixed', umlauts: false });
  assert.equal(typed('übel ächzen öde ruß'), 'uebel aechzen oede russ');
  const words = [];
  for (let i = 0; i < 500; i++) words.push(pickWord(i % TIER_COUNT, []));
  for (const w of words) assert.doesNotMatch(w, /[äöüß]/);
  for (const kind of ['gondolier', 'chef', 'chancellor']) {
    for (const p of bossText(kind).phrases) assert.doesNotMatch(p, /[äöüß]/);
  }
  for (const a of question().answers) assert.doesNotMatch(a.text, /[äöüß]/);
});

test('English is unaffected by the umlaut switch', () => {
  configureWords({ lang: 'en', umlauts: false });
  assert.equal(typed('über'), 'über');
});

test('words with letters to practise come up more often, but not only those', () => {
  const share = () => {
    let n = 0;
    for (let i = 0; i < 4000; i++) if (pickWord(1, []).includes('m')) n++;
    return n / 4000;
  };
  const usual = share();
  practiseLetters({ m: 1 });
  const practising = share();
  assert.ok(practising > usual * 1.8, `${usual} -> ${practising}`);
  assert.ok(practising < 0.9);
});

test('words picked backwards are real words, and clash with nobody either', () => {
  configureWords({ lang: 'en', theme: 'horror' });
  const inUse = [];
  for (let i = 0; i < 12; i++) {
    const w = pickWord(1, inUse, Math.random, { backwards: true });
    assert.ok(LANGS.en.themes.horror.tiers.flat().includes([...w].reverse().join('')), w);
    assert.ok(!inUse.some((u) => u[0] === w[0]), `${w} against ${inUse}`);
    inUse.push(w);
  }
});

test('a jumbled word keeps its letters, its first one in place', () => {
  for (const w of ['crypt', 'eyeball', 'soggy loafers', 'ab']) for (let i = 0; i < 20; i++) {
    const j = jumble(w);
    assert.equal(j[0], w[0]);
    assert.deepEqual([...j].sort(), [...w].sort());
    assert.equal(j.indexOf(' '), w.indexOf(' '));
    if (w.length > 2) assert.notEqual(j, w);
  }
});
