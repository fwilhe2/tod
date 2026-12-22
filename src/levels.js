// Campaign layout: three stages of three districts each, every stage ending in
// a boss. The rail advances one block per fight, so the whole run is one
// continuous walk up the canal.
//
// mood: index into world.js MOODS.  mix: spawn weights per ghoul kind.
// blackout: the power fails for the middle part of the wave.
// survivors: how many come running down the street with something behind them.
// pickups: how many power-up canisters drift through the district.

export const STAGES = [
  {
    name: { en: 'THE QUAYSIDE', de: 'DER KAI' },
    areas: [
      { mood: 0, tier: 0, count: 10, simult: 2, speed: [0.65, 0.9], pickups: 1,
        mix: { walker: 1 }, sub: { en: 'THEY CAN SMELL TYPOS', de: 'SIE RIECHEN TIPPFEHLER' } },
      { mood: 1, tier: 1, survivors: 1, count: 12, simult: 2, speed: [0.7, 0.95], pickups: 1,
        mix: { walker: 0.75, runner: 0.25 }, sub: { en: 'SOME OF THEM RUN', de: 'MANCHE RENNEN' } },
      { mood: 2, tier: 1, survivors: 1, blackout: true, count: 14, simult: 3, speed: [0.75, 1.0], pickups: 2,
        mix: { walker: 0.6, runner: 0.2, crawler: 0.2 }, sub: { en: 'WATCH YOUR ANKLES', de: 'ACHTE AUF DEINE KNÖCHEL' } },
    ],
    boss: 'gondolier', bossMood: 6, bossHP: 4,
  },
  {
    name: { en: 'THE NIGHT MARKET', de: 'DER NACHTMARKT' },
    areas: [
      { mood: 3, tier: 1, survivors: 1, count: 14, simult: 3, speed: [0.8, 1.05], pickups: 2,
        mix: { walker: 0.5, runner: 0.2, crawler: 0.15, bloater: 0.15 }, sub: { en: 'BLOATERS POP. STAND BACK.', de: 'BLÄHER PLATZEN. ABSTAND!' } },
      { mood: 7, tier: 2, survivors: 1, count: 15, simult: 3, speed: [0.8, 1.1], pickups: 2,
        mix: { walker: 0.37, runner: 0.2, bloater: 0.13, brute: 0.2, screamer: 0.1 }, sub: { en: 'THE BIG ONES HIT TWICE', de: 'DIE GROSSEN SCHLAGEN DOPPELT' } },
      { mood: 4, tier: 2, survivors: 2, count: 16, simult: 3, speed: [0.85, 1.15], pickups: 2,
        mix: { walker: 0.3, runner: 0.2, crawler: 0.13, bloater: 0.07, brute: 0.05, screamer: 0.07, ghost: 0.18 }, sub: { en: 'SOME OF THEM ARE BARELY HERE', de: 'MANCHE SIND KAUM NOCH DA' } },
    ],
    boss: 'chef', bossMood: 8, bossHP: 5,
  },
  {
    name: { en: 'THE COUNTING HOUSE', de: 'DAS KONTOR' },
    areas: [
      { mood: 9, tier: 3, survivors: 1, count: 15, simult: 3, speed: [0.9, 1.2], pickups: 2,
        mix: { walker: 0.35, runner: 0.18, crawler: 0.1, bloater: 0.07, brute: 0.05, screamer: 0.05, riot: 0.2 }, sub: { en: 'THE LAW RUNS BACKWARDS', de: 'DAS GESETZ LÄUFT RÜCKWÄRTS' } },
      { mood: 2, tier: 3, survivors: 2, blackout: true, count: 16, simult: 4, speed: [0.95, 1.25], pickups: 2,
        mix: { walker: 0.25, runner: 0.25, crawler: 0.13, bloater: 0.07, brute: 0.05, screamer: 0.05, ghost: 0.12, riot: 0.08 }, sub: { en: 'LIGHTS OUT', de: 'LICHT AUS' } },
      { mood: 10, tier: 4, survivors: 2, count: 16, simult: 3, speed: [1.0, 1.3], pickups: 3,
        mix: { walker: 0.25, runner: 0.17, crawler: 0.08, bloater: 0.1, brute: 0.12, screamer: 0.08, ghost: 0.08, riot: 0.12 }, sub: { en: 'THE LAST BLOCK', de: 'DER LETZTE BLOCK' } },
    ],
    boss: 'chancellor', bossMood: 5, bossHP: 4, // and then some, see bosses.js
  },
];

// Detours. Before some districts two street signs hang in the way, and whoever
// types one fights that district in here instead: with other company (mix, as
// far as `share` goes), other ways in, and something to gain.
// word: what the sign says and you type; the first letters differ.
// rise: how many of the walkers come out of the ground, enter: how readily the
// others use doors and boxes, half: half the width they arrive in. double: all
// points count twice, charge: a full battery when you come out.
export const PLACES = {
  theatre: { mood: 11, share: 0.45, mix: { walker: 0.6, ghost: 0.25, screamer: 0.15 }, rise: 0, enter: 0.45, half: 5.5, pickups: 2,
    en: { word: 'theatre', sub: 'THEY HAVE THE BOX SEATS', tip: 'THEY DROP FROM THE BOXES', gain: 'MORE POWER-UPS' },
    de: { word: 'theater', sub: 'SIE SITZEN IN DEN LOGEN', tip: 'SIE FALLEN AUS DEN LOGEN', gain: 'MEHR POWER-UPS' } },
  crypt: { mood: 12, share: 0.45, mix: { walker: 0.75, crawler: 0.25 }, rise: 0.7, enter: 0.6, half: 5, charge: true,
    en: { word: 'crypt', sub: 'MIND THE OPEN GRAVES', tip: 'THE GRAVES ARE OPEN', gain: 'FULL OVERDRIVE' },
    de: { word: 'gruft', sub: 'VORSICHT, OFFENE GRÄBER', tip: 'DIE GRÄBER SIND OFFEN', gain: 'VOLLER OVERDRIVE' } },
  vault: { mood: 13, share: 0.5, mix: { riot: 0.4, brute: 0.3, walker: 0.3 }, rise: 0, enter: 0.7, half: 4, double: true,
    en: { word: 'bank vault', sub: 'THEY DIED RICH', tip: 'RIOT COPS AND BRUTES', gain: 'DOUBLE POINTS' },
    de: { word: 'banktresor', sub: 'SIE STARBEN REICH', tip: 'POLIZISTEN UND KOLOSSE', gain: 'DOPPELTE PUNKTE' } },
};

// the same district, but in there
export function detour(fight, place) {
  const p = PLACES[place];
  if (!p) return fight;
  const mix = Object.fromEntries(Object.entries(fight.mix).map(([k, w]) => [k, w * (1 - p.share)]));
  for (const [k, w] of Object.entries(p.mix)) mix[k] = (mix[k] ?? 0) + w * p.share;
  return { ...fight, place, mix, mood: p.mood, blackout: false, pickups: fight.pickups + (p.pickups ?? 0), sub: { en: p.en.sub, de: p.de.sub } };
}

// ghoul kinds — the attract roster and the spawner both read this
// tip: the line is also shouted when the first one turns up
export const KINDS = {
  walker: { speed: 1, tier: 0, en: ['WALKER', 'SLOW, STUPID, PERSISTENT.'], de: ['WANDLER', 'LANGSAM, DUMM, HARTNÄCKIG.'] },
  runner: { speed: 1.9, tier: -1, en: ['RUNNER', 'FAST. SHORT WORDS. NO MANNERS.'], de: ['RENNER', 'SCHNELL. KURZE WÖRTER. KEINE MANIEREN.'] },
  crawler: { speed: 0.75, tier: 0, en: ['CRAWLER', 'LOST ITS LEGS. NOT ITS APPETITE.'], de: ['KRIECHER', 'BEINE WEG. HUNGER NICHT.'] },
  bloater: { speed: 0.7, tier: 0, en: ['BLOATER', 'POPS ON DEATH. TAKES FRIENDS ALONG.'], de: ['BLÄHER', 'PLATZT IM TOD. NIMMT FREUNDE MIT.'] },
  brute: { speed: 0.6, tier: 1, en: ['BRUTE', 'LONG WORDS. HITS FOR TWO HEARTS.'], de: ['KOLOSS', 'LANGE WÖRTER. TRIFFT FÜR ZWEI HERZEN.'] },
  screamer: { speed: 0.9, tier: 0, tip: true, en: ['SCREAMER', 'SCRAMBLES WORDS. SHUT HER UP FIRST.'], de: ['SCHREIERIN', 'VERDREHT WÖRTER. ERST SIE, DANN DER REST.'] },
  ghost: { speed: 0.75, tier: -1, tip: true, en: ['GHOST', 'ITS WORD FADES. REMEMBER IT.'], de: ['GEIST', 'SEIN WORT VERBLASST. MERK ES DIR.'] },
  riot: { speed: 0.8, tier: -1, tip: true, en: ['RIOT COP', 'HIS WORD RUNS BACKWARDS.'], de: ['POLIZIST', 'SEIN WORT LÄUFT RÜCKWÄRTS.'] },
  coffee: { speed: 1, tier: 0, en: ['BARISTA', 'AMBER EYES. DROP IT FOR A HEART.'], de: ['BARISTA', 'BERNSTEINAUGEN. GIBT EIN HERZ ZURÜCK.'] },
};

export const PICKUPS = {
  medkit: { color: 0xff4a4a, css: '#ff6a6a', en: 'MEDKIT +1 HEART', de: 'MEDIKIT +1 HERZ' },
  bomb: { color: 0xffa020, css: '#ffb040', en: 'NAPALM — CLEARS THE STREET', de: 'NAPALM — RÄUMT DIE STRASSE' },
  freeze: { color: 0x60d8ff, css: '#80e0ff', en: 'FREEZE — SLOWS THE HORDE', de: 'FROST — BREMST DIE HORDE' },
  double: { color: 0xc070ff, css: '#d090ff', en: 'DOUBLE SCORE', de: 'DOPPELTE PUNKTE' },
};

// flat list of every fight on the rail, in order
export const FIGHTS = STAGES.flatMap((s, si) => [
  ...s.areas.map((a, ai) => ({ type: 'area', stage: si, area: ai, ...a })),
  { type: 'boss', stage: si, boss: s.boss, mood: s.bossMood, hp: s.bossHP },
]);
