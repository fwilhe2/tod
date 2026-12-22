// Word-list integrity: every string a player has to type must be typeable,
// and both languages must offer the same themes, tiers and bosses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS, LANG_ORDER, THEME_ORDER, TIER_COUNT, TYPEABLE } from '../../src/words.js';
import { STAGES } from '../../src/levels.js';

const typeable = (s) => s.length > 0 && s === s.trim() && !s.includes('  ') && [...s].every((c) => TYPEABLE.test(c));

test('every language in LANG_ORDER exists', () => {
  assert.deepEqual(Object.keys(LANGS).sort(), [...LANG_ORDER].sort());
});

for (const code of LANG_ORDER) {
  const L = LANGS[code];

  test(`${code}: has every theme with ${TIER_COUNT} non-empty tiers of typeable words`, () => {
    for (const theme of THEME_ORDER.filter((t) => t !== 'mixed')) {
      const t = L.themes[theme];
      assert.ok(t, `missing theme ${theme}`);
      assert.ok(t.label, `theme ${theme} has no label`);
      assert.equal(t.tiers.length, TIER_COUNT, `theme ${theme} tier count`);
      t.tiers.forEach((tier, i) => {
        assert.ok(tier.length >= 10, `theme ${theme} tier ${i} is too small (${tier.length})`);
        for (const w of tier) assert.ok(typeable(w), `untypeable word in ${theme}/${i}: ${JSON.stringify(w)}`);
      });
    }
  });

  test(`${code}: every boss has typeable phrases`, () => {
    for (const { boss } of STAGES) {
      const b = L.bosses[boss];
      assert.ok(b?.name && b?.title, `boss ${boss} missing name/title`);
      assert.ok(b.phrases.length > 0);
      for (const p of [...b.phrases, ...(b.second?.phrases ?? [])]) assert.ok(typeable(p), `untypeable phrase for ${boss}: ${JSON.stringify(p)}`);
    }
  });

  test(`${code}: there is something short to shout at a ghoul`, () => {
    assert.ok(L.panic.length >= 8);
    for (const p of L.panic) assert.ok(typeable(p) && p.length <= 12, `panic word ${JSON.stringify(p)}`);
  });

  test(`${code}: final question has typeable answers with distinct first letters and known endings`, () => {
    const { answers } = L.question;
    assert.ok(L.question.prompt);
    for (const a of answers) {
      assert.ok(typeable(a.text), `untypeable answer ${JSON.stringify(a.text)}`);
      assert.ok(L.endings[a.ending]?.title && L.endings[a.ending]?.text, `missing ending ${a.ending}`);
    }
    assert.equal(new Set(answers.map((a) => a.text[0])).size, answers.length, 'answers must not share a first letter');
  });
}
