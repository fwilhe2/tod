// The car battery on your back. Clean streaks charge it; discharged, every
// letter that hits its target jumps on to the ghouls around it and burns the
// last letter off their words.
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const LASTS = 9, JUMPS = 2, REACH = 16;
const CELLS = 8;

export class Overdrive {
  constructor(game) {
    this.game = game;
    this.reset();
  }

  reset() {
    this.charge = 0;
    this.left = 0;
    this.glow = 0;
    this.draw();
  }

  get active() { return this.left > 0; }
  get ready() { return this.charge >= 1 && !this.active; }

  // a clean letter: worth more, the longer the streak
  feed(multiplier) {
    if (this.active || this.charge >= 1 || this.game.combo < 5) return;
    this.charge = Math.min(1, this.charge + 0.002 + 0.0012 * multiplier);
    if (this.charge >= 1) {
      this.game.sfx.charged();
      this.game.shout(this.game.tr('charged'), 'cool', this.game.tr('chargedSub'));
    }
  }

  // somebody hands you a charged one; false if there is no use for it
  give(share) {
    if (this.active || this.charge >= 1) return false;
    this.charge = Math.min(0.999, this.charge + share); // the last bit is up to you
    return true;
  }

  discharge() {
    if (!this.ready) return;
    const { game } = this;
    this.left = LASTS;
    game.sfx.setOverdrive(true);
    game.sfx.explosion(0.7);
    game.shout(game.tr('overdrive'), 'cool');
    game.announcer.say('overdrive', { lang: 'en' });
    game.shakeT = Math.max(game.shakeT, 0.4);
    if (game.post) game.post.punch = 1.5;
    this.draw();
  }

  stop() {
    this.left = 0;
    this.charge = 0;
    this.game.sfx.setOverdrive(false);
    this.draw();
  }

  update(dt) {
    if (this.active) {
      this.left -= dt;
      this.charge = Math.max(0, this.left / LASTS);
      if (this.left <= 0) this.stop();
    }
    this.glow += ((this.active ? 1 : 0) - this.glow) * (1 - Math.exp(-dt * 6));
    this.draw();
  }

  // A letter hit z. Whatever stands near it gets its share.
  jump(z) {
    if (!this.active) return;
    const { game } = this;
    const from = z.headWorldPos(new THREE.Vector3());
    game.effects.arcs.strike(game.gun.muzzleWorldPos(new THREE.Vector3()), from, { width: 0.05 });
    if (z === game.boss) { game.burnPhrase(); return; }
    const near = game.zombies
      .filter((o) => o !== z && !o.isPickup && !o.isSurvivor && !o.isSign && game.targetable(o))
      .map((o) => ({ o, d: o.group.position.distanceTo(z.group.position) }))
      .filter(({ d }) => d < REACH).sort((a, b) => a.d - b.d).slice(0, JUMPS);
    let last = from;
    for (const { o } of near) {
      const at = o.headWorldPos(new THREE.Vector3());
      game.effects.arcs.strike(last, at);
      game.fx.spark(at, 6, 0x8ad8ff, 5);
      last = at;
      this.burn(o);
    }
  }

  // one letter less to type; nothing left: gone
  burn(o) {
    o.hit?.();
    const word = o.word.slice(0, -1).trimEnd();
    if (word.length) o.shorten(word);
    else this.game.killZombie(o, { arc: true });
  }

  draw() {
    const lit = Math.ceil(this.charge * CELLS - 1e-6);
    const state = this.active ? 'live' : this.ready ? 'full' : '';
    const key = `${lit} ${state}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const el = $('battery');
    el.className = state;
    el.innerHTML = Array.from({ length: CELLS }, (_, i) => `<i class="${i < lit ? 'on' : ''}"></i>`).join('') + (this.ready ? '<b>ENTER</b>' : '');
  }
}
