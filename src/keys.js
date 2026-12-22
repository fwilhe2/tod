// Which keys does the player trip over? A typo is booked on the letter that
// was wanted, not the one that was hit.

const MIN_TRIES = 5; // fewer than this says nothing about a key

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
