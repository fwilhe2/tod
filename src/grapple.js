// Face to face: a ghoul that reached you holds on, and only a panic word
// typed in time gets it off before it bites.
import * as THREE from 'three';
import { panicWord } from './words.js';

const $ = (id) => document.getElementById(id);
const GRIP = [new THREE.Vector3(-0.3, -0.27, -0.34), new THREE.Vector3(0.3, -0.27, -0.34)]; // your collar, seen from inside

export class Grapple {
  constructor(game, z) {
    this.game = game;
    this.z = z;
    this.own = { word: z.word, progress: z.progress }; // it gets this one back
    this.before = game.target; // what you were typing at, to be continued
    this.word = panicWord(game.wordsInUse());
    this.limit = (1.3 + this.word.length * 0.28) / game.speed;
    this.left = this.limit;
    this.t = 0;
    this.jolt = 0;
    z.rename(this.word);
    z.label.visible = false;
    z.clutch = { face: new THREE.Vector3(), hands: GRIP.map(() => new THREE.Vector3()) };
    z.setState('grab');
    game.target = z;
    game.sfx.snarl();
    game.shakeT = Math.max(game.shakeT, 0.35);
    $('panic').classList.add('on');
    this.draw();
  }

  update(dt) {
    const { game, z } = this;
    this.t += dt;
    this.left -= dt;
    this.jolt *= Math.exp(-dt * 6);
    // it comes closer and closer, a snap at a time
    const near = 1 - Math.max(0, this.left / this.limit), snap = Math.max(0, Math.sin(this.t * 5.2)) ** 2;
    const face = z.clutch.face.set(Math.sin(this.t * 1.7) * 0.03, 0.03 + Math.sin(this.t * 2.3) * 0.015, -(0.66 - near * 0.16 - snap * 0.07 + this.jolt * 0.14));
    game.camera.localToWorld(face);
    z.clutch.hands.forEach((hand, i) => {
      hand.copy(GRIP[i]);
      if (z.kind === 'brute') hand.multiplyScalar(1.25);
      game.camera.localToWorld(hand);
    });
    z.clutch.snap = snap;
    $('panic-time').style.width = `${100 * (1 - near)}%`;
    if (this.left <= 0) this.bite();
  }

  type(ch) {
    const { game, z } = this;
    if (ch !== this.word[z.progress]) {
      if (this.t < 0.7 && this.before) return; // your fingers are still on the other word
      game.keys.miss(this.word[z.progress]);
      game.registerMiss();
      return;
    }
    z.progress++;
    game.keys.hit(ch);
    game.countLetter(ch);
    game.sfx.shove(z.progress / this.word.length);
    game.shakeT = Math.max(game.shakeT, 0.12);
    this.jolt = 1;
    this.draw();
    if (z.progress >= this.word.length) this.shove();
  }

  // off you go
  shove() {
    const { game, z } = this;
    this.end(2);
    game.sfx.kill();
    game.shout(game.tr('getOff'), 'good', `+${game.addScore(250)}`);
    game.effects.gore(z.headWorldPos(new THREE.Vector3()), 14, 0.7);
  }

  // too late
  bite() {
    const { game, z } = this;
    this.end(1.7);
    game.sfx.bite();
    game.damagePlayer(z.damage);
  }

  end(push) {
    const { game, z } = this;
    const { before, own } = this;
    game.grapple = null;
    game.target = before && !before.dead && before.state !== 'dying' ? before : null;
    $('panic').classList.remove('on');
    z.clutch = null;
    z.label.visible = true;
    z.rename(own.word);
    z.progress = own.progress;
    z.missed = false;
    z.drawLabel(game.target === z);
    z.knockback(push);
    if (push) { // that made an impression: time to type a word
      for (const o of game.ghouls()) {
        if (o === z || o.isBoss || o.state === 'dying' || o.group.position.distanceTo(game.camera.position) > 5.5) continue;
        if (o.state === 'walk' || o.state === 'attack') o.knockback(0.8);
        o.held = Math.max(o.held, 2.5);
      }
      z.held = 2.5;
    }
  }

  draw() {
    const { word } = this, n = this.z.progress;
    $('panic-word').innerHTML = `<span class="done">${word.slice(0, n)}</span><span>${word.slice(n)}</span>`;
  }
}
