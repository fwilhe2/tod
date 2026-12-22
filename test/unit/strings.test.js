import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, num } from '../../src/strings.js';
import { LANG_ORDER } from '../../src/words.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('every language has the same interface strings', () => {
  assert.deepEqual(Object.keys(STRINGS).sort(), [...LANG_ORDER].sort());
  const kinds = (l) => Object.fromEntries(Object.entries(STRINGS[l]).map(([k, v]) => [k, typeof v]));
  for (const l of LANG_ORDER) {
    assert.deepEqual(kinds(l), kinds('en'));
    for (const [k, v] of Object.entries(STRINGS[l])) assert.ok(v, `${l}.${k} is empty`);
  }
});

test('every string the page or the code asks for exists, and none is unused', () => {
  const used = new Set([...read('index.html').matchAll(/data-i18n="(\w+)"/g)].map((m) => m[1]));
  for (const file of ['src/game.js', 'src/attract.js', 'src/grapple.js', 'src/overdrive.js', 'src/bosses.js']) {
    for (const m of read(file).matchAll(/\btr\((?:lang, )?'(\w+)'/g)) used.add(m[1]);
    for (const m of read(file).matchAll(/label: '(\w+)'/g)) used.add(m[1]);
  }
  assert.deepEqual([...used].sort(), Object.keys(STRINGS.en).sort());
});

test('numbers follow the language', () => {
  assert.equal(num('en', 1234567), '1,234,567');
  assert.equal(num('de', 1234567), '1.234.567');
  assert.equal(num('de', 97.25, 1), '97,3');
});
