import * as THREE from 'three';
import { NO_REFLECT_LAYER } from './reflect.js';

const LABEL_FONT = 'bold 56px "Courier New", ui-monospace, monospace';

// Keep tags from covering each other. The nearest stay where they are, the
// others move up or down to the closest free spot.
// tags: { sprite, scale, lift } nearest first; scale is that of the parent
const HEADROOM = 0.66; // the score line is above this (0 middle, 1 top)
const _at = new THREE.Vector3();
export function spreadLabels(tags, camera, dt) {
  const placed = [], half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), ease = 1 - Math.exp(-dt * 9);
  for (const tag of tags) {
    const { sprite, scale } = tag;
    const depth = -sprite.getWorldPosition(_at).applyMatrix4(camera.matrixWorldInverse).z;
    if (depth < 0.3) continue;
    _at.applyMatrix4(camera.projectionMatrix);
    // sizes and positions in units of half the picture's height
    const per = 1 / (depth * half), w = sprite.scale.x * scale * per, h = sprite.scale.y * scale * per * 0.72; // (the pill is lower than its canvas)
    const x = _at.x * camera.aspect, top = Math.max(HEADROOM - h / 2, _at.y);
    const now = _at.y + tag.lift * per * scale; // where it is at the moment
    const inWay = placed.filter((p) => Math.abs(p.x - x) < (p.w + w) / 2);
    const free = (y) => y <= top && inWay.every((p) => Math.abs(p.y - y) >= (p.h + h) / 2);
    // moving costs, too: a tag that found its place should not hop about
    const cost = (y) => Math.abs(y - _at.y) + Math.abs(y - now) * 0.5;
    const spots = [_at.y, ...inWay.flatMap((p) => [1, -1].map((side) => p.y + side * ((p.h + h) / 2 + 0.004)))].filter(free);
    const y = spots.length ? spots.reduce((m, s) => (cost(s) < cost(m) ? s : m)) : _at.y;
    placed.push({ x, y, w, h });
    tag.lift += ((y - _at.y) / per / scale - tag.lift) * ease;
    sprite.center.y = 0.5 - tag.lift / sprite.scale.y;
  }
}

// Floating word tag: a dark glass pill with the word, typed letters burning
// amber. Shared by ghouls, power-up canisters and boss projectiles.
// accent: border colour for untargeted tags that need to stand out.
//
// Some words are harder to read than others:
//   backwards — typed from the last letter on screen to the first
//   fade — 0..1, how far the letters have gone, last ones first
//   jumble — what a scream makes of the word, as long as nobody aims at it
export class WordLabel {
  constructor(word, accent = null) {
    this.accent = accent;
    this.danger = false;
    this.backwards = false;
    this.fade = 0;
    this.jumble = null;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    // dimmed below the bloom threshold so the words stay crisp; only the
    // typed letters (drawn hotter) are allowed to glow
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.tex, transparent: true, depthTest: false, color: 0xb8b8b8,
    }));
    this.sprite.renderOrder = 10;
    this.lift = 0;  // moved up by this much to clear the others
    this.scale = 1;
    this.sprite.layers.set(NO_REFLECT_LAYER); // no mirrored words in the puddles
    this.setWord(word);
  }

  setWord(word) {
    this.word = word;
    this.ctx.font = LABEL_FONT;
    const w = Math.ceil(this.ctx.measureText(word).width) + 48;
    if (this.canvas.width !== w) {
      this.canvas.width = w;
      this.canvas.height = 96;
      // a resized canvas needs a fresh GPU texture
      this.tex.dispose();
    }
    this.baseW = w / 90;
    this.draw(0, false);
  }

  // The letters as they appear, left to right. `word` is always what has to be
  // typed, in that order.
  glyphs(progress, targeted) {
    const { word } = this, n = word.length;
    const shown = this.jumble?.length === n && !targeted && !progress ? this.jumble : word;
    const list = [...shown].map((ch, i) => ({
      ch, done: i < progress,
      // the first letter stays, or there would be nothing to aim at
      alpha: i < progress || (i === 0 && !targeted) ? 1 : Math.min(1, Math.max(0, n - i - this.fade * n)),
    }));
    return this.backwards ? list.reverse() : list;
  }

  draw(progress, targeted) {
    const c = this.ctx, cv = this.canvas;
    const W = cv.width, H = cv.height;
    c.clearRect(0, 0, W, H);
    const x0 = 4, y0 = 10, bw = W - 8, bh = 64, r = 16;
    const pill = () => { c.beginPath(); c.roundRect(x0, y0, bw, bh, r); };
    const g = c.createLinearGradient(0, y0, 0, y0 + bh);
    const hot = this.danger && !targeted;
    g.addColorStop(0, targeted ? 'rgba(28,20,8,0.92)' : hot ? 'rgba(40,6,6,0.9)' : 'rgba(12,14,20,0.78)');
    g.addColorStop(1, targeted ? 'rgba(10,6,2,0.95)' : hot ? 'rgba(18,2,2,0.92)' : 'rgba(4,5,9,0.86)');
    c.fillStyle = g;
    pill();
    c.fill();
    c.lineWidth = targeted || hot || this.accent ? 3 : 2;
    c.strokeStyle = targeted ? 'rgba(255,196,96,0.95)'
      : hot ? 'rgba(255,70,60,0.95)'
      : this.accent ?? 'rgba(160,176,200,0.35)';
    pill();
    c.stroke();
    if (targeted) {
      // pointer down to whatever it belongs to
      c.fillStyle = 'rgba(255,196,96,0.95)';
      c.beginPath();
      c.moveTo(W / 2 - 9, y0 + bh + 1); c.lineTo(W / 2 + 9, y0 + bh + 1); c.lineTo(W / 2, y0 + bh + 13);
      c.fill();
    }

    c.font = LABEL_FONT;
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const ty = y0 + bh / 2 + 3, glyphs = this.glyphs(progress, targeted);
    let x = 24;
    c.lineWidth = 6;
    c.strokeStyle = 'rgba(0,0,0,0.85)';
    c.shadowColor = 'rgba(255,170,60,1)';
    for (const { ch, done, alpha } of glyphs) {
      c.globalAlpha = alpha;
      c.shadowBlur = done ? 14 : 0;
      if (!done) c.strokeText(ch, x, ty);
      c.fillStyle = done ? '#ffd890' : targeted ? '#ffffff' : '#dfe4ea';
      c.fillText(ch, x, ty);
      x += c.measureText(ch).width;
    }
    c.globalAlpha = 1;
    c.shadowBlur = 0;
    if (this.backwards) { // which way it goes
      c.fillStyle = targeted ? '#ffd890' : 'rgba(150,190,255,0.9)';
      c.beginPath();
      c.moveTo(W - 19, y0 + bh / 2); c.lineTo(W - 9, y0 + bh / 2 - 8); c.lineTo(W - 9, y0 + bh / 2 + 8);
      c.fill();
    }
    this.tex.needsUpdate = true;
  }

  // how much light there is to read by, 0..1
  dim(k) { this.sprite.material.color.setHex(0xb8b8b8).multiplyScalar(k); }

  // the same letters for the line at the bottom of the screen
  html(progress) {
    return this.glyphs(progress, true).map(({ ch, done, alpha }) =>
      `<span class="${done ? 'done' : 'todo'}"${alpha < 1 ? ` style="opacity:${alpha.toFixed(2)}"` : ''}>${ch}</span>`).join('');
  }

  dispose() {
    this.tex.dispose();
    this.sprite.material.dispose();
  }
}
