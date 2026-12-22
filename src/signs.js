// Enamel street signs at a junction. The name on the sign is the word to type.
import * as THREE from 'three';
import { Typeable } from './typeable.js';
import { PLACES } from './levels.js';
import { typed } from './words.js';

const W = 768, H = 320, WIDE = 3.7, HIGH = 1.54;

export class Sign extends Typeable {
  // side: -1 points left, 1 points right
  constructor(place, side, lang, at) {
    const text = PLACES[place][lang];
    super(typed(text.word));
    this.isSign = true;
    this.kind = 'sign';
    this.place = place;
    this.side = side;
    this.lines = [text.tip, text.gain];
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    this.ctx = cv.getContext('2d');
    this.map = new THREE.CanvasTexture(cv);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 8;
    this.mats.push(this.map);

    // hung on two chains from a beam you cannot see, so that it can swing
    const iron = this.mat(new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.5, metalness: 0.7 }));
    this.plate = this.mat(new THREE.MeshBasicMaterial({ map: this.map })); // lit from within: a lamp on enamel hides the text
    const board = new THREE.Mesh(new THREE.BoxGeometry(WIDE + 0.08, HIGH + 0.08, 0.05), iron);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(WIDE, HIGH), this.plate);
    face.position.z = 0.03;
    this.body.add(board, face);
    for (const s of [-1, 1]) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 6, 5), iron);
      chain.position.set(s * WIDE * 0.42, HIGH / 2 + 3, 0);
      this.body.add(chain);
    }
    this.body.traverse((o) => { o.castShadow = true; });
    for (const o of this.body.children) o.position.y -= 6; // swings from up there
    this.body.position.y = 6;
    this.group.position.copy(at);
    this.group.rotation.y = -side * 0.24;
    this.drop = 5.5; // comes down out of the dark
    this.body.position.y += this.drop;

    // targeting wants a label; the sign is its own
    this.label = new THREE.Object3D();
    this.group.add(this.label);
    this.paint(false);
  }

  paint(targeted) {
    const c = this.ctx, done = this.word.slice(0, this.progress);
    c.fillStyle = targeted ? '#0c3f8c' : '#0b2f6b';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = targeted ? '#ffc24a' : '#e8ecf4';
    c.lineWidth = 9;
    c.strokeRect(15, 15, W - 30, H - 30);
    // an arrow at the outer end
    const ax = this.side < 0 ? 78 : W - 78, d = this.side;
    c.fillStyle = '#e8ecf4';
    c.beginPath();
    c.moveTo(ax + d * 36, 104); c.lineTo(ax - d * 4, 62); c.lineTo(ax - d * 4, 90); c.lineTo(ax - d * 36, 90);
    c.lineTo(ax - d * 36, 118); c.lineTo(ax - d * 4, 118); c.lineTo(ax - d * 4, 146);
    c.fill();
    const mid = W / 2 - d * 44;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    let size = 96;
    do { size -= 4; c.font = `bold ${size}px "Courier New", monospace`; } while (c.measureText(this.word).width > W - 210 && size > 40);
    const x = mid - c.measureText(this.word).width / 2;
    c.fillText(this.word, x, 104);
    if (done) { c.fillStyle = '#ffb52e'; c.fillText(done, x, 104); }
    c.textAlign = 'center';
    c.font = 'bold 44px "Courier New", monospace';
    c.fillStyle = '#c8d4ec';
    c.fillText(this.lines[0], W / 2, 200, W - 70);
    c.fillStyle = '#9dff8a';
    c.fillText(this.lines[1], W / 2, 256, W - 70);
    this.map.needsUpdate = true;
  }

  drawLabel(targeted) { this.paint(targeted); }
  headWorldPos(out) { return this.group.getWorldPosition(out); }
  hit() { this.hitFlash = 1; this.swing = 0.05; }

  update(dt) {
    this.t += dt;
    this.stateT += dt;
    const going = this.state === 'dying';
    this.drop += ((going ? 7 : 0) - this.drop) * (1 - Math.exp(-dt * (going ? 2 : 3.4)));
    this.body.position.y = 6 + this.drop;
    this.swing = (this.swing ?? 0.09) * Math.exp(-dt * 0.7);
    this.body.rotation.x = Math.sin(this.t * 2.1) * (this.swing + 0.012);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 6);
    this.plate.color.setScalar(0.62 + this.hitFlash * 0.6);
    if (going && this.stateT > 1.4) this.dead = true;
    return null;
  }

  die() {
    if (this.state === 'dying') return;
    this.state = 'dying';
    this.stateT = 0;
  }

  dispose(scene) {
    scene.remove(this.group);
    this.body.traverse((o) => o.geometry?.dispose());
    for (const m of this.mats) m.dispose();
  }
}
