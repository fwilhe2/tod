// Dictionary selection: language, theme, and umlaut handling. All words,
// phrases, and story text are original to this game (see ./dict).
import en from './dict/en.js';
import de from './dict/de.js';

export const LANGS = { en, de };
export const LANG_ORDER = ['en', 'de'];
export const THEME_ORDER = ['horror', 'office', 'kitchen', 'tech', 'classic', 'mixed'];
export const TIER_COUNT = 5;

// characters the keyboard handler accepts as typing
export const TYPEABLE = /^[a-zäöüß '\-]$/;

// Without a German layout, umlauts are typed the old typewriter way.
const ASCII = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
const toAscii = (s) => s.replace(/[äöüß]/g, (c) => ASCII[c]);

const cfg = { lang: 'en', theme: 'horror', umlauts: true };
let tiers = [];
let practice = {}; // letter -> 0..1, how much the player needs it

function build() {
  const L = LANGS[cfg.lang];
  const themes = cfg.theme === 'mixed'
    ? Object.values(L.themes)
    : [L.themes[cfg.theme] ?? L.themes.horror];
  const fix = cfg.lang === 'de' && !cfg.umlauts ? toAscii : (s) => s;
  tiers = Array.from({ length: TIER_COUNT }, (_, i) =>
    [...new Set(themes.flatMap((t) => t.tiers[i]).map(fix))]);
}
build();

export function configureWords({ lang, theme, umlauts }) {
  if (lang && LANGS[lang]) cfg.lang = lang;
  if (theme) cfg.theme = theme;
  if (umlauts !== undefined) cfg.umlauts = umlauts;
  build();
}

// Words with these letters come up more often (see keys.js).
export function practiseLetters(weights) { practice = weights; }

function pickFrom(words, rng) {
  const weights = words.map((w) => [...new Set(w)].reduce((n, ch) => n + 3 * (practice[ch] ?? 0), 1));
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  return words[weights.findIndex((w) => (r -= w) < 0)] ?? words.at(-1);
}

export function lang() { return LANGS[cfg.lang]; }

export function themeLabel(theme, langCode = cfg.lang) {
  if (theme === 'mixed') return langCode === 'de' ? 'ALLES' : 'MIXED';
  return LANGS[langCode].themes[theme].label;
}

// localized text with umlauts folded when they're switched off (typed text only)
export function typed(s) { return cfg.lang === 'de' && !cfg.umlauts ? toAscii(s) : s; }

export function bossText(kind) {
  const b = LANGS[cfg.lang].bosses[kind];
  return { ...b, phrases: b.phrases.map(typed), second: b.second && { ...b.second, phrases: b.second.phrases.map(typed) } };
}

export function question() {
  const q = LANGS[cfg.lang].question;
  return { prompt: q.prompt, answers: q.answers.map((a) => ({ ...a, text: typed(a.text) })) };
}

// What you shout with a corpse at your throat. Its first letter may clash with
// a word on the street: nothing else can be typed while it holds you.
export function panicWord(inUse, rng = Math.random) {
  const list = LANGS[cfg.lang].panic.map(typed).filter((w) => !inUse.includes(w));
  return list[Math.floor(rng() * list.length)];
}

export function endings() { return LANGS[cfg.lang].endings; }

export function wordCount() { return tiers.reduce((n, t) => n + t.length, 0); }

// Guarantees the returned word never shares a first letter with any word in
// use, so lock-on targeting is always unambiguous. Falls back to neighboring
// tiers if the requested pool has no safe candidates left.
//
// The first roll that fits wins, so with seeded dice the choice only depends
// on what else is on the street when a word would really clash.
//
// backwards: returns a word spelled from its end, as it has to be typed.
export function pickWord(tier, inUse, rng = Math.random, { backwards = false } = {}) {
  const spell = (w) => (backwards ? [...w].reverse().join('') : w);
  const t = Math.max(0, Math.min(tier, TIER_COUNT - 1));
  const used = new Set(inUse);
  const firsts = new Set(inUse.map((w) => w[0]));
  const tierOrder = [t, t - 1, t + 1, t - 2, t + 2, t - 3, t + 3]
    .filter((i, idx, arr) => i >= 0 && i < TIER_COUNT && arr.indexOf(i) === idx);
  for (let tries = 0; tries < 8; tries++) {
    const w = spell(pickFrom(tiers[t], rng));
    if (!used.has(w) && !firsts.has(w[0])) return w;
  }
  for (const ti of tierOrder) {
    const safe = tiers[ti].filter((w) => !used.has(spell(w)) && !firsts.has(spell(w)[0]));
    if (safe.length) return spell(pickFrom(safe, rng));
  }
  // more simultaneous targets than starting letters: give up on uniqueness
  return spell(pickFrom(tiers[t], rng));
}

// The letters of a word in disorder. The first stays where it is, and so do
// spaces.
export function jumble(word, rng = Math.random) {
  const at = [...word].map((_, i) => i).slice(1).filter((i) => word[i] !== ' ');
  if (new Set(at.map((i) => word[i])).size < 2) return word; // nothing to mix up
  const out = [...word];
  do {
    for (let i = at.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[at[i]], out[at[j]]] = [out[at[j]], out[at[i]]];
    }
  } while (out.join('') === word);
  return out.join('');
}
