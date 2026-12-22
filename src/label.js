import * as THREE from 'three';
import { WORD_LAYER } from './reflect.js';

const LABEL_FONT = 'bold 56px "Courier New", ui-monospace, monospace';
const SHARP = 2; // canvas pixels per unit

// Where the words go. Every one of them is on the screen in full, at a size
// that can be read, and none covers another or the HUD. First come, first
// served: the first tag gets the best place, over the head it belongs to.
//
// tags: { sprite, scale, baseW }; scale is that of the parent
// top, bottom: words stay between these heights (0 middle, 1 top)
// taken: { x, y, w, h } where something else is, x and y being the middle
//
// All sizes are in halves of the picture's height.
const TALL = 0.168;  // a tag further away than FAR
const FAR = 11, CLOSE = 4;
const WIDEST = 0.6;  // no more than this much of the width of the picture
const EDGE = 0.03, GAP = 0.016;
const PILL = 64 / 96, ABOVE = 6 / 96; // the pill is lower than its canvas, and not in the middle of it
const _at = new THREE.Vector3();
const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

export function placeLabels(tags, camera, dt, { top = 0.66, bottom = -0.16, taken = [] } = {}) {
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), wide = camera.aspect, ease = 1 - Math.exp(-dt * 9);
  const crowd = clamp(1 - (tags.length - 8) * 0.04, 0.72, 1);
  const placed = [...taken];
  for (const tag of tags) {
    const { sprite, scale } = tag;
    const depth = -sprite.getWorldPosition(_at).applyMatrix4(camera.matrixWorldInverse).z;
    tag.shown = depth > 0.3; // not behind you
    if (!tag.shown) continue;
    const per = 1 / (depth * half), x = _at.x * per, y = _at.y * per;

    const ratio = (tag.baseW * 90) / 96, near = clamp((FAR - depth) / (FAR - CLOSE), 0, 1);
    const size = Math.min(TALL * (1 + 0.45 * near) * crowd, (WIDEST * 2 * wide) / ratio);
    tag.size += (size - tag.size) * (tag.size ? ease : 1);
    const w = tag.size * ratio + GAP, h = tag.size * PILL + GAP;
    const inX = (v) => clamp(v, w / 2 + EDGE - wide, wide - EDGE - w / 2), inY = (v) => clamp(v, bottom + h / 2, top - h / 2);

    // where it wants to be, and where it is at the moment: moving costs, too, or
    // tags would hop about
    const x0 = inX(x), y0 = inY(y), x1 = inX(x + tag.dx), y1 = inY(y + tag.dy);
    const cost = ([a, b]) => Math.abs(a - x0) * 1.2 + Math.abs(b - y0) + 0.5 * Math.hypot(a - x1, b - y1);
    const free = ([a, b]) => placed.every((p) => Math.abs(p.x - a) >= (p.w + w) / 2 - 1e-6 || Math.abs(p.y - b) >= (p.h + h) / 2 - 1e-6);
    const xs = placed.flatMap((p) => [p.x - (p.w + w) / 2, p.x + (p.w + w) / 2]).map(inX), ys = placed.flatMap((p) => [p.y - (p.h + h) / 2, p.y + (p.h + h) / 2]).map(inY);
    let spots = [[x0, y0], ...xs.map((a) => [a, y0]), ...ys.map((b) => [x0, b])].filter(free);
    if (!spots.length) spots = xs.flatMap((a) => ys.map((b) => [a, b])).filter(free);
    const spot = spots.length ? spots.reduce((m, s) => (cost(s) < cost(m) ? s : m)) : [x0, y0];
    placed.push({ x: spot[0], y: spot[1], w, h });

    const go = tag.placed ? ease : 1;
    tag.placed = true;
    tag.dx = inX(x + tag.dx + (spot[0] - x - tag.dx) * go) - x;
    tag.dy = inY(y + tag.dy + (spot[1] - y - tag.dy) * go) - y;
    sprite.scale.set((w - GAP) / per / scale, tag.size / per / scale, 1);
    sprite.center.set(0.5 - tag.dx / (w - GAP), 0.5 - (tag.dy / tag.size - ABOVE));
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
    // drawn on top of the finished picture (see post.js): no fog, no bloom and
    // no blood on the lens between you and the word
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.tex, transparent: true, depthTest: false, fog: false, toneMapped: false,
    }));
    this.sprite.layers.set(WORD_LAYER);
    this.sprite.frustumCulled = false;
    this.scale = 1;
    this.size = 0;         // how high it is on the screen
    this.dx = this.dy = 0; // how far from its owner's head
    this.setWord(word);
  }

  setWord(word) {
    this.word = word;
    this.ctx.font = LABEL_FONT;
    const w = Math.ceil(this.ctx.measureText(word).width) + 48;
    if (this.width !== w) {
      this.width = w;
      this.canvas.width = w * SHARP;
      this.canvas.height = 96 * SHARP;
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
      // the first letter stays, or there would be nothing to aim at; and once you
      // have started, so do the next few
      alpha: i < progress + (targeted ? 3 : 1) ? 1 : Math.min(1, Math.max(0, n - i - this.fade * n)),
    }));
    return this.backwards ? list.reverse() : list;
  }

  draw(progress, targeted) {
    const c = this.ctx, W = this.width;
    c.setTransform(SHARP, 0, 0, SHARP, 0, 0);
    c.clearRect(0, 0, W, 96);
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
  dim(k) { this.sprite.material.color.setScalar(k); }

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
