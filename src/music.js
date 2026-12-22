// The tune behind the shooting: which chord is up, and which note a typed
// letter plays over it. No audio in here, only arithmetic.

export const STEPS = 32; // eighth notes in the loop, four bars
export const GROUND = [41.2, 41.2, 49.0, 38.9]; // one per bar: E E G Eb — uneasy ground
export const barOf = (step) => Math.floor(step / 8) % 4;

const SCALE = [0, 3, 5, 7, 10]; // minor pentatonic: hard to hit a wrong note
const LEAPS = [1, -1, 2, -2, 1, 3, -1, -3];

// degree 0 is the chord's root, 5 the octave above
export const pitch = (step, degree) => {
  const octave = Math.floor(degree / 5);
  return GROUND[barOf(step)] * 4 * 2 ** ((SCALE[degree - octave * 5] + 12 * octave) / 12);
};

// Turns typing into a melody. Every letter has its own leap, so a word always
// has the same contour; the longer the streak, the higher it climbs.
export class Solo {
  constructor() { this.degree = 5; }

  play(ch, combo, step) {
    const low = combo > 40 ? 5 : 2, high = low + 6 + Math.min(7, Math.floor(combo / 12));
    let d = this.degree + LEAPS[(ch.codePointAt(0) * 7) % LEAPS.length];
    if (d > high) d = high - 2;
    if (d < low) d = low + 2;
    // land on the root or the fifth when the bar does
    if (step % 8 === 0) d += [0, -1, 1, 0, 1][d % 5];
    this.degree = d;
    return pitch(step, d);
  }
}

// The first sixteenth at or after `now`, on the grid whose step `step` (an
// eighth note long) starts at `next`; and the step it belongs to.
export function onGrid(now, step, next, eighth) {
  const half = eighth / 2, back = Math.floor((next - now) / half + 1e-6);
  return { time: next - back * half, step: (((step - Math.ceil(back / 2)) % STEPS) + STEPS) % STEPS };
}
