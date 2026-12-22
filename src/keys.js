// Which keys does the player trip over? A typo is booked on the letter that
// was wanted, not the one that was hit.

const MIN_TRIES = 5; // fewer than this says nothing about a key
const FADE = 0.6;    // how much of the past survives each run

export class KeyStats {
  constructor() {
    this.keys = new Map(); // letter -> { hits, misses }
    this.stuck = false;
  }

  entry(ch) {
    if (!this.keys.has(ch)) this.keys.set(ch, { hits: 0, misses: 0 });
    return this.keys.get(ch);
  }

  hit(ch) {
    this.entry(ch).hits++;
    this.stuck = false;
  }

  // Fingers run on after a typo, so only the first miss on a letter counts.
  miss(ch) {
    if (this.stuck) return;
    this.entry(ch).misses++;
    this.stuck = true;
  }

  // Older runs fade, so a key that has been mastered stops coming up.
  static merge(old, recent) {
    const sum = new KeyStats();
    for (const [stats, weight] of [[old, FADE], [recent, 1]]) {
      for (const [ch, k] of stats.keys) {
        const e = sum.entry(ch);
        e.hits += k.hits * weight;
        e.misses += k.misses * weight;
      }
    }
    return sum;
  }

  // the n worst keys, worst first: [{ ch, accuracy }]
  weakest(n) {
    return [...this.keys]
      .map(([ch, { hits, misses }]) => ({ ch, tries: hits + misses, accuracy: hits / (hits + misses) }))
      .filter((k) => k.tries >= MIN_TRIES && k.accuracy < 1)
      .sort((a, b) => a.accuracy - b.accuracy || b.tries - a.tries)
      .slice(0, n)
      .map(({ ch, accuracy }) => ({ ch, accuracy }));
  }
}

// { letter: 0..1 } for the word picker, 1 being the worst key
export function practiceWeights(stats) {
  const worst = stats.weakest(5).filter((k) => k.ch !== ' ');
  const top = worst.length ? 1 - worst[0].accuracy : 1;
  return Object.fromEntries(worst.map((k) => [k.ch, (1 - k.accuracy) / top]));
}

export function loadKeys() {
  const stats = new KeyStats();
  try {
    for (const [ch, [hits, misses]] of Object.entries(JSON.parse(localStorage.getItem('tod-keys') || '{}'))) {
      if (hits >= 0 && misses >= 0) stats.keys.set(ch, { hits, misses });
    }
  } catch { /* start over */ }
  return stats;
}

export function saveKeys(stats) {
  const round = (n) => Math.round(n * 10) / 10;
  const data = Object.fromEntries([...stats.keys].map(([ch, k]) => [ch, [round(k.hits), round(k.misses)]]));
  try { localStorage.setItem('tod-keys', JSON.stringify(data)); } catch { /* private mode */ }
}
