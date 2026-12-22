// The difficulty dial. One to ten are sensible.
//
// pace: how fast everything comes at you.  crowd: how many at a time.
// count: how many in all.  words: tiers longer (or shorter).  reward: score.
const step = (pace, crowd, count, words, reward) => ({ pace, crowd, count, words, reward });

const DIAL = [
  step(0.6, 0.6, 0.7, -1, 0.5),
  step(0.7, 0.7, 0.8, -1, 0.6),
  step(0.8, 0.8, 0.9, 0, 0.75),
  step(0.9, 0.9, 1, 0, 0.9),
  step(1, 1, 1, 0, 1),            // 5: what the game was made for
  step(1.07, 1.15, 1.1, 0, 1.15),
  step(1.15, 1.35, 1.2, 0, 1.3),
  step(1.22, 1.5, 1.3, 1, 1.5),
  step(1.3, 1.7, 1.4, 1, 1.75),
  step(1.4, 2, 1.5, 1, 2),
  // eleven: a sea of them, long words, a storm that never ends, and nobody
  // hands out medkits, extra lives or coffee
  { ...step(1.55, 3.4, 2, 2, 3), merciless: true },
];

export const NORMAL = 5, ELEVEN = DIAL.length;
export const dialAt = (n) => DIAL[n - 1] ?? DIAL[NORMAL - 1];
