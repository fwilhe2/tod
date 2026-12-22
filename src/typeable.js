// What everything with a word on it that is not a body has in common. The
// ghouls' targeting interface (word, progress, state, label, headWorldPos...),
// so that the lock-on code treats them all alike.
import * as THREE from 'three';
import { WordLabel } from './label.js';

export class Typeable {
  constructor(word) {
    this.word = word;
    this.isFloater = true;
    this.progress = 0;
    this.held = 0; // seconds for which it is kept at bay
    this.state = 'float';
    this.stateT = 0;
    this.dead = false;
    this.t = Math.random() * 10;
    this.damage = 1;
    this.hitFlash = 0;
    this.mats = [];
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
  }

  mat(m) { this.mats.push(m); return m; }

  // hang the word on it, y metres above its middle
  tag(accent, y) {
    this.wl = new WordLabel(this.word, accent);
    this.label = this.wl.sprite;
    this.label.position.set(0, y, 0);
    this.baseLabelW = this.wl.baseW;
    this.group.add(this.label);
  }

  drawLabel(targeted) { this.wl.draw(this.progress, targeted); }
  shorten(word) {
    this.word = word;
    this.wl.setWord(word);
    this.baseLabelW = this.wl.baseW;
    this.drawLabel(false);
  }

  // How much time passes for something that is on its way to you. Under fire it
  // slows down, and it does not arrive.
  flight(gone, dt, length, pace = 1) {
    if (this.held <= 0) return gone + dt * pace;
    this.held -= dt;
    return Math.max(gone, Math.min(gone + dt * pace * 0.3, length * 0.94));
  }

  headWorldPos(out) { return this.body.getWorldPosition(out); }
  hit() { this.hitFlash = 1; }
  shed() { return null; }
  decapitate() { return null; }
  knockback() {}

  die() {
    if (this.state === 'dying') return;
    this.state = 'dying';
    this.stateT = 0;
    this.label.visible = false;
  }

  dispose(scene) {
    scene.remove(this.group);
    this.wl.dispose();
    for (const m of this.mats) m.dispose();
  }
}
