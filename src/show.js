// Directs the demo, which has to be worth watching for as long as nobody
// touches a key: one long scene after another, never dull and never hopeless.
import { Typist } from './typist.js';

const LENGTH = 8; // scenes, then it is time for the logo and the high scores again
const MOST = 8;   // ghouls at a time

export class Show {
  constructor(game) {
    this.game = game;
    this.typist = new Typist(game);
    this.start();
  }

  start() {
    this.typist.reset();
    this.t = 0;       // seconds into the scene
    this.load = 22;   // seconds of typing that may be out there at a time
    this.trouble = 0; // seconds for which they have been much too close
  }

  // the curtain rises: a fresh start, and something to look forward to
  scene() {
    const { game } = this, { overdrive } = game;
    this.t = this.trouble = 0;
    this.last = false;
    game.hp = 5;
    game.survivorsAt = [7, 24];
    if (!overdrive.active) overdrive.charge = Math.max(overdrive.charge, 0.5 + Math.random() * 0.35);
    game.updateHUD();
  }

  // She can deal with so much in the time it takes them to walk up to her. It
  // is best to watch when that is just about what they need.
  get room() {
    const out = this.game.ghouls().filter((z) => z.state !== 'dying');
    const work = out.reduce((s, z) => s + 0.6 + (z.word.length - z.progress) * 0.27, 0);
    return out.length < MOST && work < this.load;
  }

  update(dt) {
    const { game } = this;
    this.typist.update(dt);
    if (game.state === 'advance' && game.fightIdx + 1 >= LENGTH) { game.exitDemo(); return; }
    if (game.state !== 'playing') return;
    this.t += dt;
    let near = 30;
    for (const z of game.ghouls()) if (z.state !== 'dying') near = Math.min(near, z.group.position.distanceTo(game.camera.position));
    const more = game.grapple ? -2 : near > 10 ? 0.5 : near > 7 ? 0.2 : near < 5 ? -0.6 : 0;
    this.load = Math.min(42, Math.max(8, this.load + more * dt));
    // help is on the way, in the nick of time
    this.trouble = Math.max(0, this.trouble + (near < 5 || game.hp < 3 ? dt : -dt));
    if (this.trouble > 9 && !game.zombies.some((z) => z.isPickup)) {
      this.trouble = 0;
      game.spawnPickup(Math.random() < 0.6 ? 'bomb' : 'freeze');
    }
    if (this.t > game.fight.scene && !this.last) { // one more, for the finale
      this.last = true;
      game.fight.count = game.spawned + 1;
    }
  }
}
