// Indoor sets for the detours: a theatre, a crypt, a bank vault. Each one is a
// hall along the rail, built when you walk in and thrown away when you leave.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tex, rand, normalCanvas, cobbleMaps } from './textures.js';
import { Ways } from './ways.js';

const BEHIND = 6, LONG = 50; // metres of hall behind you, and in all
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const rod = (r, h, n = 8, r2 = r) => new THREE.CylinderGeometry(r, r2, h, n);

function paint(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'));
  return cv;
}

// dark is deep: a normal map from the painting itself
function relief(cv, strength) {
  const { data } = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height), h = new Float32Array(cv.width * cv.height);
  for (let i = 0; i < h.length; i++) h[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 765;
  return normalCanvas(h, cv.width, cv.height, strength);
}

const speckle = (c, w, h, n, alpha) => {
  for (let i = 0; i < n; i++) {
    c.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,240,220'},${Math.random() * alpha})`;
    c.fillRect(Math.random() * w, Math.random() * h, rand(1, 4), rand(1, 4));
  }
};

class Hall {
  constructor(z, half, high) {
    this.z = z;
    this.half = half;
    this.high = high;
    this.group = new THREE.Group();
    this.parts = new Map();   // material -> geometries
    this.trash = [];
    this.lamps = [];          // { pos, k }, like the lamps in the street
    this.glows = [];          // materials that flicker
  }

  // a texture that covers w x h metres
  map(cv, w, h, opts = {}) {
    const t = tex(cv, opts);
    t.repeat.set(1 / w, 1 / h);
    this.trash.push(t);
    return t;
  }

  mat(params, Kind = THREE.MeshStandardMaterial) {
    const m = new Kind(params);
    this.trash.push(m);
    return m;
  }

  glow(color, k, flicker = 0) {
    const m = this.mat({ color: new THREE.Color(color).multiplyScalar(k) }, THREE.MeshBasicMaterial);
    this.glows.push({ m, base: m.color.clone(), flicker, seed: rand(0, 9) });
    return m;
  }

  // z counts from where you stand, into the hall
  put(mat, geo, x, y, z, { rx = 0, ry = 0, rz = 0, s = 1 } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, this.z - z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s)));
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
  }

  // a flat piece with its texture coordinates in metres
  sheet(mat, w, h, x, y, z, turn = {}) {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
    this.put(mat, g, x, y, z, turn);
  }

  // floor, ceiling and four walls; ceiling and walls are optional
  shell({ floor, wall, ceiling, wallHigh = this.high }) {
    const mid = LONG / 2 - BEHIND, ground = new THREE.PlaneGeometry(this.half * 2, LONG), uv = ground.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * this.half * 2, uv.getY(i) * LONG);
    this.floor = new THREE.Mesh(ground, floor);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(0, 0, this.z - mid);
    this.floor.receiveShadow = true;
    this.group.add(this.floor);
    if (wall) {
      for (const s of [-1, 1]) this.sheet(wall, LONG, wallHigh, s * this.half, wallHigh / 2, mid, { ry: (-s * Math.PI) / 2 });
      this.sheet(wall, this.half * 2, this.high, 0, this.high / 2, LONG - BEHIND);
      this.sheet(wall, this.half * 2, this.high, 0, this.high / 2, -BEHIND, { ry: Math.PI });
    }
    if (ceiling) this.sheet(ceiling, this.half * 2, LONG, 0, this.high, mid, { rx: Math.PI / 2 });
  }

  lamp(x, y, z, k, flicker = 0) { this.lamps.push({ pos: new THREE.Vector3(x, y, this.z - z), base: k, k, flicker, seed: rand(0, 9) }); }

  // doors, boxes and graves, given in metres from where you stand
  entrances({ doors = [], balconies = [], graves = [] }) {
    const at = (list) => list.map((o) => ({ ...o, z: this.z - o.z }));
    this.ways = new Ways(this.group, { doors: at(doors), windows: [], balconies: at(balconies), graves: at(graves) });
  }

  finish(casts = []) {
    for (const [mat, geos] of this.parts) {
      const mesh = new THREE.Mesh(geos.length > 1 ? mergeGeometries(geos) : geos[0], mat);
      mesh.castShadow = casts.includes(mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    return this;
  }

  update(t, dt, camZ, calm) {
    this.ways.update(dt, camZ);
    const flick = (seed, f) => 1 - (calm ? 0 : f) * (0.5 + 0.3 * Math.sin(t * 11 + seed) + 0.2 * Math.sin(t * 23.7 + seed * 3));
    for (const g of this.glows) if (g.flicker) g.m.color.copy(g.base).multiplyScalar(flick(g.seed, g.flicker));
    for (const l of this.lamps) if (l.flicker) l.k = l.base * flick(l.seed, l.flicker);
  }

  dispose() {
    this.group.traverse((o) => { o.geometry?.dispose(); if (o.isMesh && o.isInstancedMesh) { o.material.map?.dispose(); o.material.dispose(); o.dispose(); } });
    for (const o of this.trash) o.dispose();
  }
}

// ---------------------------------------------------------------------------
function damask() {
  return paint(256, 256, (c) => {
    c.fillStyle = '#4c0c14';
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = c.fillStyle = '#7a1c22';
    c.lineWidth = 5;
    for (const [x, y] of [[64, 64], [192, 192], [64, 320], [320, 64], [192, -64], [-64, 192]]) {
      c.beginPath(); c.moveTo(x, y - 58); // a leaf with two scrolls
      c.bezierCurveTo(x + 40, y - 20, x + 34, y + 20, x, y + 50);
      c.bezierCurveTo(x - 34, y + 20, x - 40, y - 20, x, y - 58);
      c.stroke();
      c.beginPath(); c.ellipse(x, y, 10, 26, 0, 0, 7); c.fill();
      for (const s of [-1, 1]) { c.beginPath(); c.arc(x + s * 44, y + 30, 14, s < 0 ? -1 : 0.5, s < 0 ? 4 : 5.2); c.stroke(); }
    }
    speckle(c, 256, 256, 700, 0.08);
  });
}

function boards() {
  return paint(256, 256, (c) => {
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) {
      const k = rand(0.65, 1.1), y = ((i * 97) % 256) + j * 128;
      c.fillStyle = `rgb(${66 * k | 0},${36 * k | 0},${20 * k | 0})`;
      c.fillRect(i * 32, y, 32, 128); c.fillRect(i * 32, y - 256, 32, 128);
      c.fillStyle = 'rgba(0,0,0,0.6)';
      c.fillRect(i * 32, 0, 1.5, 256); c.fillRect(i * 32, y, 32, 1.5);
    }
    speckle(c, 256, 256, 900, 0.1);
  });
}

// what they were playing when it happened
function backdrop() {
  return paint(768, 384, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 260);
    sky.addColorStop(0, '#101c3c'); sky.addColorStop(1, '#3c4c74');
    c.fillStyle = sky; c.fillRect(0, 0, 768, 384);
    c.fillStyle = '#f0e8c8'; c.beginPath(); c.arc(390, 96, 46, 0, 7); c.fill();
    for (let x = -10; x < 768; x += 46) {
      const h = 70 + ((x * 7919) % 90 + 90) % 90 + Math.abs(x - 384) * 0.2;
      c.fillStyle = '#0c1226'; c.fillRect(x, 262 - h, 48, h);
      c.fillStyle = '#d8a048';
      for (let y = 262 - h + 14; y < 246; y += 24) for (const dx of [10, 28]) if (Math.random() < 0.4) c.fillRect(x + dx, y, 8, 12);
    }
    c.fillStyle = '#16264a'; c.fillRect(0, 260, 768, 124);
    c.fillStyle = 'rgba(240,232,200,0.5)';
    for (let y = 266; y < 384; y += 9) c.fillRect(390 - rand(10, 50), y, rand(20, 90), 3);
    c.fillStyle = '#05070e'; // a gondola, and somebody in it
    c.beginPath(); c.moveTo(180, 318); c.quadraticCurveTo(290, 352, 420, 312); c.quadraticCurveTo(300, 374, 180, 318); c.fill();
    c.fillRect(276, 270, 12, 62); c.beginPath(); c.arc(282, 262, 9, 0, 7); c.fill();
    c.strokeStyle = '#05070e'; c.lineWidth = 4; c.beginPath(); c.moveTo(262, 356); c.lineTo(306, 250); c.stroke();
  });
}

// cloth in folds, w wide and h high, hanging from its upper edge
function curtain(w, h, depth = 0.16, swag = 0) {
  const n = Math.ceil(w * 14), g = new THREE.PlaneGeometry(w, h, n, swag ? 6 : 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), fold = Math.sin(x * 9.5) * 0.6 + Math.sin(x * 15.7 + 1) * 0.4, low = 0.5 - p.getY(i) / h;
    p.setZ(i, fold * depth * (0.5 + 0.5 * low));
    if (swag) p.setY(i, p.getY(i) - low * swag * Math.abs(Math.cos((x / w) * Math.PI * Math.round(w / 3))));
  }
  g.computeVertexNormals();
  return g;
}

function theatre(z, mirrored) {
  const h = new Hall(z, 10, 9);
  const gold = h.mat({ color: 0xb08434, roughness: 0.38, metalness: 0.75 });
  const velvet = h.mat({ color: 0x8a1018, roughness: 0.95, side: THREE.DoubleSide });
  const wood = h.mat({ color: 0x2c1710, roughness: 0.6 });
  const dark = h.mat({ color: 0x1a0608, roughness: 1 });
  const paper = h.mat({ map: h.map(damask(), 2.2, 2.2, { srgb: true }), roughness: 0.85 });
  h.shell({ floor: mirrored({ map: h.map(boards(), 2, 2, { srgb: true }), roughness: 0.4 }, 0.16, 0.004), wall: paper, ceiling: dark });
  // the aisle
  const carpet = h.mat({ color: 0x741018, roughness: 1 });
  h.sheet(carpet, 3.2, LONG - 20, 0, 0.012, 9, { rx: -Math.PI / 2 });
  for (const s of [-1, 1]) h.sheet(gold, 0.09, LONG - 20, s * 1.5, 0.016, 9, { rx: -Math.PI / 2 });

  // stalls; whoever sat here has got up
  for (let row = -4; row < 21; row += 1.15) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const x = s * (7.1 + i * 0.66);
    h.put(velvet, box(0.56, 0.62, 0.1), x, 0.82, row, { rx: 0.12 });
    h.put(velvet, box(0.54, 0.13, 0.46), x, 0.46, row + 0.26);
    h.put(wood, box(0.07, 0.62, 0.52), x - 0.32, 0.36, row + 0.2);
  }

  const balconies = [], doors = [];
  for (let i = 0; i < 5; i++) {
    const at = 3 + i * 4.8;
    for (const s of [-1, 1]) {
      const w = (off) => s * (10 - off);
      h.put(gold, box(0.24, 9, 0.42), w(0.1), 4.5, at - 2.4); // pilaster
      h.put(gold, box(0.4, 0.3, 0.62), w(0.16), 6.9, at - 2.4);
      h.sheet(dark, 2.7, 2.5, w(0.02), 4.5, at, { ry: (-s * Math.PI) / 2 });
      h.put(wood, box(0.9, 0.14, 3.3), w(0.45), 3.17, at);
      h.put(velvet, box(0.08, 0.82, 3.3), w(0.86), 3.68, at);
      h.put(gold, box(0.16, 0.08, 3.4), w(0.86), 4.12, at);
      h.put(gold, box(0.14, 0.1, 3.4), w(0.88), 3.24, at);
      for (const e of [-1, 1]) h.put(velvet, curtain(0.6, 2.5, 0.1), w(0.12), 4.5, at + e * 1.15, { ry: (-s * Math.PI) / 2 });
      h.put(h.sconce ??= h.glow(0xffc070, 2.6, 0.12), rod(0.07, 0.2, 6, 0.04), w(0.32), 2.5, at - 2.4);
    }
    balconies.push({ x: -10, y: 3.24, z: at });
    if (i % 2 === 1) doors.push({ x: -9.97, z: at });
    h.lamp(i % 2 ? 9 : -9, 2.9, at - 2.4, 0.75, 0.15);
  }

  // proscenium, curtain, and the play
  h.put(gold, box(0.7, 7, 0.6), -7, 3.5, 24); h.put(gold, box(0.7, 7, 0.6), 7, 3.5, 24);
  h.put(gold, box(14.7, 0.7, 0.6), 0, 7.2, 24);
  h.put(gold, new THREE.SphereGeometry(0.75, 14, 10), 0, 7.6, 23.8);
  for (const s of [-1, 1]) {
    h.sheet(paper, 3, 9, s * 8.6, 4.5, 24);
    h.put(velvet, curtain(2.6, 7), s * 5.5, 3.5, 24.4);
  }
  h.sheet(velvet, 20, 1.6, 0, 8.3, 24.1);
  h.put(velvet, curtain(13.4, 1.7, 0.14, 0.9), 0, 6.4, 23.9);
  const play = h.map(backdrop(), 1, 1, { srgb: true });
  play.repeat.set(1, 1);
  h.put(h.mat({ map: play, emissiveMap: play, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 1 }), new THREE.PlaneGeometry(17, 8.4), 0, 4.1, LONG - BEHIND - 0.6);
  const foot = h.glow(0xffd890, 2.4, 0.08);
  for (let x = -6; x <= 6; x += 1.2) h.put(foot, new THREE.SphereGeometry(0.08, 8, 6), x, 0.08, 23.4);
  h.lamp(-3.6, 1, 23, 1.1, 0.1); h.lamp(3.6, 1, 23, 1.1, 0.1); h.lamp(0, 5.5, 31, 1.6);

  // the chandelier
  const candle = h.glow(0xffd8a0, 3.4, 0.15);
  h.put(gold, rod(0.03, 2.4), 0, 7.8, 13);
  for (const [r, y, n] of [[1.5, 6.4, 14], [0.9, 6.9, 9]]) {
    h.put(gold, new THREE.TorusGeometry(r, 0.05, 6, 28), 0, y, 13, { rx: Math.PI / 2 });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      h.put(candle, rod(0.035, 0.2, 6, 0.05), Math.cos(a) * r, y + 0.14, 13 + Math.sin(a) * r);
    }
  }
  for (let i = 0; i < 4; i++) h.put(gold, rod(0.02, 1.7), 0, 6.7, 13, { rz: 1.05, ry: (i * Math.PI) / 4 });
  h.lamp(0, 5.9, 13, 1.7, 0.12);

  h.entrances({ balconies, doors });
  return h.finish([gold, velvet]);
}

// ---------------------------------------------------------------------------
function ashlar() {
  return paint(512, 512, (c) => {
    c.fillStyle = '#12110f'; c.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 8; r++) for (let i = -1; i < 5; i++) {
      const k = rand(0.6, 1.05), x = i * 128 + (r % 2) * 64;
      c.fillStyle = `rgb(${86 * k | 0},${82 * k | 0},${72 * k | 0})`;
      c.fillRect(x + 3, r * 64 + 3, 122, 58);
      if (i === -1) c.fillRect(x + 3 + 640, r * 64 + 3, 122, 58);
    }
    speckle(c, 512, 512, 5000, 0.16);
    for (let i = 0; i < 26; i++) { // wet streaks
      const x = rand(0, 512), g = c.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, 'rgba(20,34,22,0)'); g.addColorStop(0.5, 'rgba(20,34,22,0.4)'); g.addColorStop(1, 'rgba(20,34,22,0)');
      c.fillStyle = g; c.fillRect(x, 0, rand(5, 26), 512);
    }
  });
}

function skull(c, x, y, r, k) {
  const bone = (l) => `rgb(${200 * k * l | 0},${184 * k * l | 0},${146 * k * l | 0})`;
  const g = c.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r * 1.2);
  g.addColorStop(0, bone(1)); g.addColorStop(1, bone(0.4));
  c.fillStyle = g;
  c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.fillRect(x - r * 0.55, y + r * 0.5, r * 1.1, r * 0.7);
  c.fillStyle = '#0a0806';
  for (const s of [-1, 1]) { c.beginPath(); c.ellipse(x + s * r * 0.42, y + r * 0.12, r * 0.27, r * 0.3, 0, 0, 7); c.fill(); }
  c.beginPath(); c.moveTo(x, y + r * 0.35); c.lineTo(x - r * 0.14, y + r * 0.62); c.lineTo(x + r * 0.14, y + r * 0.62); c.fill();
  for (let i = -2; i <= 2; i++) c.fillRect(x + i * r * 0.2 - 1, y + r * 0.82, 1.6, r * 0.36);
}

// 3 x 2.8 m of wall, with everybody still in it
function niches() {
  const cv = ashlar(), c = cv.getContext('2d');
  for (let r = 0; r < 3; r++) for (let i = 0; i < 2; i++) {
    const x = i * 256 + 16, y = r * 168 + 14, w = 224, h = 134;
    c.fillStyle = '#6a6456'; c.beginPath(); c.roundRect(x - 7, y - 7, w + 14, h + 14, 30); c.fill();
    c.fillStyle = '#060504'; c.beginPath(); c.roundRect(x, y, w, h, 24); c.fill();
    c.save(); c.clip();
    const full = Math.random();
    if (full < 0.6) { // stacked
      for (let row = 0; row < 3; row++) for (let n = 0; n < 7; n++) skull(c, x + 14 + n * 34 + (row % 2) * 16, y + h - 20 - row * 32, 17, rand(0.55, 0.95) - row * 0.12);
    } else if (full < 0.85) { // laid out
      c.fillStyle = '#4a4232'; c.beginPath(); c.ellipse(x + 130, y + h - 22, 96, 20, 0, 0, 7); c.fill();
      skull(c, x + 34, y + h - 30, 19, 0.85);
      c.strokeStyle = '#2a2418'; c.lineWidth = 3;
      for (let k = 0; k < 9; k++) { c.beginPath(); c.moveTo(x + 66 + k * 16, y + h - 40); c.lineTo(x + 60 + k * 16, y + h - 4); c.stroke(); }
    } // and some have left
    c.restore();
  }
  return cv;
}

function crypt(z, mirrored) {
  const h = new Hall(z, 9, 6.4), SPRINGS = 2.8;
  const stones = ashlar(), wall = niches(), ground = cobbleMaps(256);
  const stone = h.mat({ map: h.map(stones, 3, 3, { srgb: true }), normalMap: h.map(relief(stones, 2.4), 3, 3), roughness: 0.8, side: THREE.DoubleSide });
  const plain = h.mat({ color: 0x5c574c, roughness: 0.85 });
  const loculi = h.mat({ map: h.map(wall, 3, SPRINGS, { srgb: true }), normalMap: h.map(relief(wall, 2), 3, SPRINGS), roughness: 0.75 });
  h.shell({ floor: mirrored({ map: h.map(ground.albedo, 3.2, 3.2, { srgb: true }), normalMap: h.map(ground.normal, 3.2, 3.2), normalScale: new THREE.Vector2(0.6, 0.6), color: 0xb0b8a8, roughness: 0.6 }, 0.3, 0.006) });
  const mid = LONG / 2 - BEHIND;
  for (const s of [-1, 1]) h.sheet(loculi, LONG, SPRINGS, s * 9, SPRINGS / 2, mid, { ry: (-s * Math.PI) / 2 });
  for (const end of [-BEHIND, LONG - BEHIND]) h.sheet(stone, 18, 6.6, 0, 3.3, end, end < 0 ? { ry: Math.PI } : {});
  // a barrel vault on ribs
  const arc = (n) => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI; return [Math.cos(a) * 9, SPRINGS + Math.sin(a) * (6.4 - SPRINGS)]; });
  const vault = new THREE.PlaneGeometry(1, 1, 18, 1), p = vault.attributes.position, uv = vault.attributes.uv, line = arc(18);
  for (let i = 0; i < p.count; i++) {
    const [x, y] = line[i % 19], far = i >= 19;
    p.setXYZ(i, x, y, far ? -LONG / 2 : LONG / 2);
    uv.setXY(i, (i % 19) * 1.3, far ? LONG : 0);
  }
  vault.computeVertexNormals();
  h.put(stone, vault, 0, 0, mid);
  for (let at = -3; at < LONG - BEHIND; at += 6) {
    h.put(plain, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc(12).map(([x, y]) => new THREE.Vector3(x * 0.975, y - 0.08, 0))), 24, 0.26, 7), 0, 0, at);
    for (const s of [-1, 1]) {
      h.put(plain, rod(0.3, SPRINGS, 10), s * 8.75, SPRINGS / 2, at);
      h.put(plain, box(0.85, 0.25, 0.85), s * 8.75, SPRINGS, at);
      h.put(plain, box(0.9, 0.35, 0.9), s * 8.75, 0.17, at);
    }
  }
  // graves in the floor, their lids pushed aside
  const earth = h.mat({ color: 0x120c08, roughness: 1 });
  const graves = [[-4.4, 9], [2.6, 10.5], [-1.4, 13.5], [4.9, 14.5], [-5, 17], [1.4, 18.5], [-2.2, 22], [4.2, 22.5]].map(([x, at], i) => {
    const turn = rand(-0.12, 0.12);
    h.sheet(earth, 1.1, 2.2, x, 0.02, at, { rx: -Math.PI / 2, rz: turn });
    for (const s of [-1, 1]) {
      h.put(plain, box(0.16, 0.14, 2.4), x + s * 0.6, 0.07, at, { ry: turn });
      h.put(plain, box(1.36, 0.14, 0.16), x, 0.07, at + s * 1.15, { ry: turn });
    }
    h.put(stone, box(1.15, 0.13, 2.2), x + (i % 2 ? 1.25 : -1.25), 0.16, at + rand(-0.3, 0.3), { ry: rand(-0.5, 0.5), rz: i % 2 ? -0.09 : 0.09 });
    for (let k = 0; k < 9; k++) h.put(earth, new THREE.IcosahedronGeometry(rand(0.05, 0.13), 0), x + rand(-0.9, 0.9), 0.05, at + rand(-1.4, 1.4));
    return { x, z: at };
  });
  // candles for them, along the walls
  const wax = h.mat({ color: 0xc8b890, roughness: 0.6 }), flame = h.glow(0xffb050, 3.6, 0.3);
  for (let i = 0; i < 8; i++) {
    const s = i % 2 ? 1 : -1, at = 1 + i * 4.4;
    for (let k = 0; k < 7; k++) {
      const x = s * rand(7.5, 8.3), dz = at + rand(-0.6, 0.6), tall = rand(0.1, 0.42);
      h.put(wax, rod(rand(0.03, 0.05), tall, 7), x, tall / 2, dz);
      h.put(flame, new THREE.ConeGeometry(0.022, 0.1, 6), x, tall + 0.06, dz);
    }
    h.lamp(s * 7.6, 0.9, at, 0.8, 0.35);
  }
  h.entrances({ graves, doors: [{ x: -8.97, z: 12 }, { x: -8.97, z: 24 }] });
  return h.finish([plain]);
}

// ---------------------------------------------------------------------------
// 3 x 2.4 m of safe deposit boxes
function boxes() {
  return paint(512, 410, (c) => {
    c.fillStyle = '#08090b'; c.fillRect(0, 0, 512, 410);
    for (let r = 0; r < 10; r++) for (let i = 0; i < 8; i++) {
      const x = i * 64 + 2, y = r * 41 + 2, k = rand(0.75, 1.05), open = Math.random() < 0.05;
      const g = c.createLinearGradient(x, y, x + 60, y + 37);
      g.addColorStop(0, `rgb(${128 * k | 0},${126 * k | 0},${120 * k | 0})`); g.addColorStop(1, `rgb(${70 * k | 0},${70 * k | 0},${70 * k | 0})`);
      c.fillStyle = open ? '#030303' : g;
      c.fillRect(x, y, 60, 37);
      if (open) { c.fillStyle = '#c89a38'; c.fillRect(x + 8, y + 27, rand(20, 44), 7); continue; }
      c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 1.5; c.strokeRect(x + 4, y + 4, 52, 29);
      c.fillStyle = '#b8913c'; c.fillRect(x + 9, y + 9, 17, 9); // number plate
      for (const dx of [36, 48]) { c.fillStyle = '#b8913c'; c.beginPath(); c.arc(x + dx, y + 19, 4.4, 0, 7); c.fill(); c.fillStyle = '#000'; c.fillRect(x + dx - 0.8, y + 16.5, 1.6, 5); }
    }
  });
}

function marble() {
  return paint(512, 512, (c) => {
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const light = (i + j) % 2 === 0;
      c.fillStyle = light ? '#8c857a' : '#15161a';
      c.fillRect(i * 256, j * 256, 256, 256);
      c.save(); c.beginPath(); c.rect(i * 256, j * 256, 256, 256); c.clip();
      for (let n = 0; n < 14; n++) {
        c.strokeStyle = light ? `rgba(50,44,40,${rand(0.05, 0.3)})` : `rgba(200,196,180,${rand(0.04, 0.22)})`;
        c.lineWidth = rand(0.6, 3);
        let x = i * 256 + rand(0, 256), y = j * 256 - 10;
        c.beginPath(); c.moveTo(x, y);
        while (y < j * 256 + 270) { x += rand(-26, 30); y += rand(14, 46); c.lineTo(x, y); }
        c.stroke();
      }
      c.restore();
    }
    c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 2.5;
    c.strokeRect(0, 0, 256, 256); c.strokeRect(256, 256, 256, 256); c.strokeRect(0, 0, 512, 512);
  });
}

function vault(z, mirrored, env) {
  const h = new Hall(z, 10, 8), steel = h.mat({ color: 0x8a8e94, roughness: 0.34, metalness: 0.85, envMap: env });
  const gold = h.mat({ color: 0xe0a83c, roughness: 0.28, metalness: 0.95, envMap: env, envMapIntensity: 1.5, emissive: 0x2a1802 });
  const iron = h.mat({ color: 0x24262a, roughness: 0.55, metalness: 0.7, envMap: env });
  const lockers = boxes(), pale = h.mat({ color: 0x6e675c, roughness: 0.5 });
  const safe = h.mat({ map: h.map(lockers, 3, 2.4, { srgb: true }), normalMap: h.map(relief(lockers, 1.6), 3, 2.4), roughness: 0.42, metalness: 0.6, envMap: env });
  h.shell({ floor: mirrored({ map: h.map(marble(), 3.4, 3.4, { srgb: true }), roughness: 0.24 }, 0.42, 0.0016), wall: safe, ceiling: iron });

  // the round door, and the wall it was in
  const AT = 25, R = 5, MID = 2.5, foot = Math.sqrt(R * R - MID * MID), from = Math.atan2(-MID, foot);
  const face = new THREE.Shape();
  face.moveTo(10, 0); face.lineTo(10, 8); face.lineTo(-10, 8); face.lineTo(-10, 0); face.lineTo(-foot, 0);
  face.absarc(0, MID, R, Math.PI - from, from, true);
  face.closePath();
  h.put(iron, new THREE.ExtrudeGeometry(face, { depth: 0.9, bevelEnabled: false, curveSegments: 40 }), 0, 0, AT);
  h.put(steel, new THREE.TorusGeometry(R, 0.2, 10, 60, Math.PI - 2 * from), 0, MID, AT - 0.92, { rz: from });
  for (let i = 0; i <= 22; i++) { // rivets
    const a = from + (i / 22) * (Math.PI - 2 * from);
    h.put(steel, rod(0.12, 0.12, 8), Math.cos(a) * (R + 0.55), MID + Math.sin(a) * (R + 0.55), AT - 0.95, { rx: Math.PI / 2 });
  }
  const leaf = [], hang = (mat, geo, x, y, dz, turn) => leaf.push([mat, geo, x, y, dz, turn]);
  hang(steel, rod(R * 0.62, 0.55, 48), 0, 0, 0, { rx: Math.PI / 2 });
  hang(iron, rod(R * 0.54, 0.62, 48), 0, 0, 0, { rx: Math.PI / 2 });
  hang(steel, new THREE.TorusGeometry(0.75, 0.07, 8, 28), 0, 0, 0.55, {});
  for (let i = 0; i < 4; i++) hang(steel, rod(0.045, 1.7, 8), 0, 0, 0.55, { rz: (i * Math.PI) / 4 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; hang(steel, rod(0.13, 0.7, 10), Math.cos(a) * R * 0.64, Math.sin(a) * R * 0.64, 0, { rz: a + Math.PI / 2 }); }
  const swing = new THREE.Matrix4().makeRotationY(-0.95);
  for (const [mat, geo, x, y, dz, turn] of leaf) { // it stands open, against the right wall
    const g = geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(turn.rx ?? 0, 0, turn.rz ?? 0)).setPosition(x, y, dz)).applyMatrix4(swing);
    h.put(mat, g, 7.6, 3.15, AT - 3.4);
  }

  // what it was all about
  const bar = () => { const g = box(0.3, 0.1, 0.14), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * 0.84); p.setZ(i, p.getZ(i) * 0.7); } g.computeVertexNormals(); return g; };
  for (const [x, at] of [[-8.3, 5.4], [8.4, 7], [-8.2, 16.4], [8.3, 14.6], [-8.4, 21.6]]) {
    h.put(iron, box(1.7, 0.14, 1.3), x, 0.2, at);
    for (let y = 0; y < 6; y++) for (let i = 0; i < 5 - (y >> 1); i++) for (let k = 0; k < 7 - y; k++) h.put(gold, bar(), x + (i - (4 - (y >> 1)) / 2) * 0.32 + rand(-0.01, 0.01), 0.32 + y * 0.105, at + (k - (6 - y) / 2) * 0.165);
  }
  for (const [x, at, s] of [[-7.4, 9.5, 1.1], [7.2, 11, 0.9], [8.6, 18, 1.2], [-6.6, 23, 0.8]]) { // spilled
    h.put(gold, new THREE.SphereGeometry(s, 18, 6, 0, Math.PI * 2, 0, 0.9), x, -s * 0.6, at);
    for (let i = 0; i < 46; i++) { const a = rand(0, 7), r = s * rand(0.2, 1.5); h.put(gold, rod(0.065, 0.014, 9), x + Math.cos(a) * r, Math.max(0.02, s * 0.36 - r * 0.32) + 0.01, at + Math.sin(a) * r, { rx: rand(-0.4, 0.4), rz: rand(-0.4, 0.4) }); }
  }
  // columns, and strip lights that have seen better nights
  const tube = h.glow(0xfff0d0, 2.2, 0.1);
  for (let i = 0; i < 5; i++) {
    const at = 1 + i * 5.6;
    for (const s of [-1, 1]) {
      h.put(pale, box(0.7, 8, 0.7), s * 9.7, 4, at);
      h.put(gold, box(0.8, 0.12, 0.8), s * 9.7, 0.5, at); h.put(gold, box(0.8, 0.12, 0.8), s * 9.7, 6.6, at);
    }
    if (at < 24) { h.put(tube, box(3.4, 0.06, 0.22), 0, 7.9, at + 2.8); h.lamp(0, 6.6, at + 2.8, 1.25, 0.08); }
  }
  h.alarm = h.glow(0xff2010, 3);
  h.put(h.alarm, new THREE.SphereGeometry(0.2, 12, 8), 0, 7.72, AT - 1.05);
  h.lamp(0, 5, AT + 5, 1.2);
  h.entrances({ doors: [{ x: -9.97, z: 12 }, { x: -9.97, z: 19 }] });
  h.finish([steel, gold]);
  const { update } = h;
  h.update = function (t, dt, camZ, calm) { // round and round
    update.call(this, t, dt, camZ, calm);
    const g = this.glows.find(({ m }) => m === this.alarm);
    g.m.color.copy(g.base).multiplyScalar(calm ? 0.6 : 0.25 + 0.75 * Math.max(0, Math.sin(t * 3.2)) ** 2);
  };
  return h;
}

const SETS = { theatre, crypt, vault };
// mirrored(params, amount, blur): makes the material for a shiny floor
export function buildPlace(place, z, mirrored, env) { return SETS[place](z, mirrored, env); }
