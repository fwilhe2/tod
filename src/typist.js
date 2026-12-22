// Somebody has to play the demo: Agent Verdana, a decent typist, but a human
// one. She has to find the next word before she can type it, is quicker when the
// hands alternate and slower when one finger does all the work, hits the key
// next to the right one now and then, and may take a letter to notice.

const LAYOUT = { en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'], de: ['qwertzuiopü', 'asdfghjklöä', 'yxcvbnm'] };
const FINGER = [0, 1, 2, 3, 3, 4, 4, 5, 6, 7, 7]; // by column; 0-3 is the left hand
const COMBAT = ['playing', 'intro', 'volley', 'junction'];

function place(ch, lang) {
  const row = LAYOUT[lang].findIndex((keys) => keys.includes(ch));
  return row < 0 ? null : { row, col: LAYOUT[lang][row].indexOf(ch) };
}

// the keys around a key
export function neighbours(ch, lang = 'en') {
  const rows = LAYOUT[lang], at = place(ch, lang);
  if (!at) return ch === ' ' ? ['b', 'n', 'm'] : [];
  // every row sits about half a key further right than the one above it
  return [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, -1], [1, 0]].map(([r, c]) => rows[at.row + r]?.[at.col + c]).filter(Boolean);
}

export class Typist {
  constructor(game, rng = Math.random) {
    this.game = game;
    this.rng = rng;
    this.reset();
  }

  reset() {
    this.t = 0;
    this.on = null;     // what she is typing: { who, text, at, type }
    this.wait = 1;      // until the next key
    this.last = '';
    this.slip = 0;      // letters she goes on typing before she notices a mistake
    this.trigger = 0;   // until she thinks of the battery
  }

  rand(a, b) { return a + this.rng() * (b - a); }
  // around 1, seldom far from it
  about(spread) { return Math.exp((this.rng() + this.rng() + this.rng() - 1.5) * 2 * spread); }

  update(dt) {
    const { game } = this;
    this.t += dt;
    if (game.overdrive.ready && !game.grapple && ['playing', 'boss', 'volley'].includes(game.state)) {
      this.trigger = (this.trigger || this.rand(0.8, 3)) - dt;
      if (this.trigger <= 0) { this.trigger = 0; game.overdrive.discharge(); }
    }
    const job = this.look();
    if (!job) { this.on = null; return; }
    if (!this.on || this.on.who !== job.who || !this.on.text.startsWith(job.text)) {
      // eyes first, then fingers
      this.wait = job.panic ? this.rand(0.35, 0.6) : this.rand(0.3, 0.75) + job.text.length * 0.012;
      if (job.far > 13) this.wait += this.rand(0.2, 1.2); // no hurry
      this.slip = 0;
    }
    this.on = job;
    this.wait -= dt;
    if (this.wait <= 0) this.strike(job);
  }

  // what there is to type now
  look() {
    const { game } = this;
    if (game.grapple) return { who: game.grapple, text: game.grapple.word, at: game.grapple.z.progress, type: (ch) => game.typeCombat(ch), panic: true };
    if (COMBAT.includes(game.state)) {
      const z = game.target && !game.target.dead && game.target.state !== 'dying' ? game.target : this.choose();
      return z && { who: z, text: z.word, at: z.progress, type: (ch) => game.typeCombat(ch), far: this.far(z) };
    }
    if (game.state === 'boss') return { who: game.boss, text: game.phrase, at: game.phraseProgress, type: (ch) => game.typeBoss(ch) };
    if (game.state === 'question') {
      const { answers } = game.question;
      if (this.on?.who !== game.question) this.answer = Math.floor(this.rng() * answers.length);
      if (game.answerLock >= 0) this.answer = game.answerLock;
      return { who: game.question, text: answers[this.answer].text, at: game.answerLock >= 0 ? game.answerProgress : 0, type: (ch) => game.typeAnswer(ch) };
    }
    return null;
  }

  far(z) { return z.group.position.distanceTo(this.game.camera.position); }

  // the nearest, but people come first, and a canister is hard to resist
  choose() {
    const { game } = this, before = this.on?.who;
    const pull = (z) => this.far(z) * (z.isSurvivor ? 0.4 : z.isPickup ? 0.25 : 1) * (z === before ? 0.7 : 1);
    if (game.state === 'junction' && before?.isSign) return before;
    let best = null, least = Infinity;
    for (const z of game.zombies) {
      if (!game.targetable(z)) continue;
      const d = z.isSign ? this.rng() : pull(z);
      if (d < least) { least = d; best = z; }
    }
    return best;
  }

  // something is close enough to be nervous about
  get pressed() {
    const { game } = this;
    return !!game.grapple || game.zombies.some((z) => !z.isPickup && !z.isSurvivor && !z.isSign && z.state !== 'dying' && this.far(z) < 6);
  }

  strike(job) {
    const want = job.text[job.at], next = job.text[job.at + 1], { lang } = this.game;
    if (!want) return;
    const hard = !place(want, lang) ? 0.6 : 'qxzjyüöäv'.includes(want) ? 1.5 : 1;
    let key = want;
    if (this.slip > 0) {
      key = next ?? want; // she has not noticed yet
      this.slip--;
    } else if (this.rng() < 0.042 * hard * (this.pressed ? 1.5 : 1) * (job.at ? 1 : 0.5)) {
      const near = neighbours(want, lang);
      const swapped = next && next !== want && next !== ' ' && this.rng() < 0.25; // right letter, wrong order
      key = swapped || !near.length ? next ?? want : near[Math.floor(this.rng() * near.length)];
      if (!swapped && this.rng() < 0.3) this.slip = 1;
    }
    job.type(key);
    this.last = key;
    this.wait = key === want || this.slip > 0 ? this.interval(key, next ?? want) : this.rand(0.28, 0.6); // oh.
  }

  // from one key to the next, in seconds
  interval(from, to) {
    const { lang } = this.game, a = place(from, lang), b = place(to, lang);
    let k = 1;
    if (from === to) k = 0.85;
    else if (a && b) {
      const f = FINGER[a.col], g = FINGER[b.col];
      k = f === g ? 1.35 : (f < 4) === (g < 4) ? 1.05 : 0.88;
    }
    if ('qxzjyüöäß-\''.includes(to)) k *= 1.35;
    if (this.pressed) k *= 0.85;
    k *= 1 + 0.12 * Math.sin(this.t * 0.35) + 0.08 * Math.sin(this.t * 1.3); // nobody is a metronome
    const pause = this.rng() < 0.03 ? this.rand(0.3, 0.8) : 0; // how is that spelled again?
    return 0.17 * k * this.about(0.3) + pause;
  }
}
