// Interface text. Words to type, story and endings live in ./dict instead.
// Elements in index.html name their key in a data-i18n attribute.
//
// The combo shouts, NAPALM and the boot ROM stay English in every language,
// like the announcer that reads them out.

export const STRINGS = {
  en: {
    tagline: 'A KEYBOARD HORROR RAIL SHOOTER',
    setHint: 'UP/DOWN SELECT    LEFT/RIGHT CHANGE',
    pressEnter: 'PRESS ENTER',
    insertCoin: 'INSERT COIN',
    credit: (n) => `CREDIT ${n}`,
    playerStart: '1 PLAYER START',
    wordsLoaded: (n) => `${n} WORDS LOADED`,
    demo: 'DEMO PLAY — PRESS ANY KEY',
    on: 'ON',
    off: 'OFF',

    setMode: 'MODE',
    campaign: 'CAMPAIGN',
    endless: 'ENDLESS',
    daily: 'DAILY RUN',
    wave: (n) => `WAVE ${n}`,
    setStart: 'START AT',
    setSpeed: 'GAME SPEED',
    setHorde: 'HORDE SIZE',
    setLang: 'LANGUAGE',
    setTheme: 'DICTIONARY',
    setUmlauts: 'UMLAUTS',
    setCrt: 'CRT FILTER',
    setCalm: 'EFFECTS',
    effectsFull: 'FULL',
    effectsCalm: 'REDUCED',
    setVoice: 'ANNOUNCER',
    setVolume: 'VOLUME',

    rosterTitle: 'KNOW YOUR ENEMY',
    scoresTitle: "TODAY'S BEST TYPISTS",
    howtoTitle: 'HOW TO PLAY',
    keyPause: 'PAUSE',
    keyContinue: 'CONTINUE',
    keyDrop: 'CHANGE TARGET',
    ordinal: (n) => `${n}${['ST', 'ND', 'RD'][n - 1] ?? 'TH'}`,

    hiScore: 'HI-SCORE',
    stage: (n) => `STAGE ${n}`,
    area: (s, a) => `AREA ${s}-${a}`,
    clear: 'CLEAR!',
    advancing: 'ADVANCING...',
    warning: 'WARNING!',
    incoming: 'INCOMING!',
    comboBreaker: 'COMBO BREAKER',
    extraLife: 'EXTRA LIFE!',
    fullHealth: 'FULL HEALTH BONUS',
    notDead: 'NOT DEAD YET',
    getOff: 'GET OFF ME!',
    medkit: 'MEDKIT',
    napalmSub: 'EVERYTHING BURNS',
    freeze: 'FREEZE!',
    doubleScore: 'DOUBLE SCORE',
    hudFreeze: 'FREEZE',
    hudDouble: 'x2 SCORE',

    paused: 'PAUSED',
    resumeHint: 'PRESS ESC TO RESUME',
    youDied: 'YOU DIED',
    diedText: 'The city types on without you.',
    continueHint: 'CONTINUE? INSERT COFFEE [ENTER]',

    stageClear: 'STAGE CLEAR',
    accuracy: 'ACCURACY',
    maxCombo: 'MAX COMBO',
    noDamage: 'NO DAMAGE',
    yes: 'YES!',
    bonus: 'BONUS',

    report: 'FIELD REPORT',
    score: 'SCORE',
    wpm: 'WORDS PER MINUTE',
    kills: 'GHOULS DROPPED',
    coffee: 'COFFEE CONSUMED',
    weakKeys: 'WEAKEST KEYS',
    keySpace: 'SPACE',
    cups: (n) => `${n} cup${n === 1 ? '' : 's'}`,
    newHighScore: 'NEW HIGH SCORE!',
    initialsHint: 'TYPE YOUR INITIALS — ENTER TO SIGN',
  },

  de: {
    tagline: 'EIN TASTATUR-HORROR-RAILSHOOTER',
    setHint: 'HOCH/RUNTER WÄHLEN    LINKS/RECHTS ÄNDERN',
    pressEnter: 'ENTER DRÜCKEN',
    insertCoin: 'MÜNZE EINWERFEN',
    credit: (n) => `KREDIT ${n}`,
    playerStart: 'START 1 SPIELER',
    wordsLoaded: (n) => `${n} WÖRTER GELADEN`,
    demo: 'DEMO — BELIEBIGE TASTE DRÜCKEN',
    on: 'AN',
    off: 'AUS',

    setMode: 'MODUS',
    campaign: 'KAMPAGNE',
    endless: 'ENDLOS',
    daily: 'TAGESLAUF',
    wave: (n) => `WELLE ${n}`,
    setStart: 'START BEI',
    setSpeed: 'TEMPO',
    setHorde: 'HORDENGRÖSSE',
    setLang: 'SPRACHE',
    setTheme: 'WÖRTERBUCH',
    setUmlauts: 'UMLAUTE',
    setCrt: 'CRT-FILTER',
    setCalm: 'EFFEKTE',
    effectsFull: 'VOLL',
    effectsCalm: 'REDUZIERT',
    setVoice: 'ANSAGER',
    setVolume: 'LAUTSTÄRKE',

    rosterTitle: 'KENNE DEINEN FEIND',
    scoresTitle: 'DIE BESTEN TIPPER DES TAGES',
    howtoTitle: 'SO WIRD GESPIELT',
    keyPause: 'PAUSE',
    keyContinue: 'WEITER',
    keyDrop: 'ZIEL WECHSELN',
    ordinal: (n) => `${n}.`,

    hiScore: 'HIGHSCORE',
    stage: (n) => `LEVEL ${n}`,
    area: (s, a) => `ABSCHNITT ${s}-${a}`,
    clear: 'GESCHAFFT!',
    advancing: 'WEITER...',
    warning: 'WARNUNG!',
    incoming: 'ACHTUNG!',
    comboBreaker: 'COMBO WEG',
    extraLife: 'EXTRALEBEN!',
    fullHealth: 'VOLLE GESUNDHEIT',
    notDead: 'NOCH NICHT TOT',
    getOff: 'FINGER WEG!',
    medkit: 'MEDIKIT',
    napalmSub: 'ALLES BRENNT',
    freeze: 'FROST!',
    doubleScore: 'DOPPELTE PUNKTE',
    hudFreeze: 'FROST',
    hudDouble: 'x2 PUNKTE',

    paused: 'PAUSE',
    resumeHint: 'WEITER MIT ESC',
    youDied: 'DU BIST TOT',
    diedText: 'Die Stadt tippt ohne dich weiter.',
    continueHint: 'WEITERSPIELEN? KAFFEE EINWERFEN [ENTER]',

    stageClear: 'LEVEL GESCHAFFT',
    accuracy: 'TREFFERQUOTE',
    maxCombo: 'MAX. COMBO',
    noDamage: 'OHNE TREFFER',
    yes: 'JA!',
    bonus: 'BONUS',

    report: 'EINSATZBERICHT',
    score: 'PUNKTE',
    wpm: 'WÖRTER PRO MINUTE',
    kills: 'GHULE ERLEDIGT',
    coffee: 'KAFFEEVERBRAUCH',
    weakKeys: 'SCHWÄCHSTE TASTEN',
    keySpace: 'LEER',
    cups: (n) => `${n} Tasse${n === 1 ? '' : 'n'}`,
    newHighScore: 'NEUER HIGHSCORE!',
    initialsHint: 'INITIALEN TIPPEN — ENTER ZUM SIGNIEREN',
  },
};

const LOCALE = { en: 'en-US', de: 'de-DE' };

export function tr(lang, key, ...args) {
  const s = STRINGS[lang][key];
  return typeof s === 'function' ? s(...args) : s;
}

export function num(lang, n, decimals = 0) {
  return n.toLocaleString(LOCALE[lang], { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function translatePage(lang) {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = tr(lang, el.dataset.i18n);
}
