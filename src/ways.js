// Ways into the street other than walking up it: doors that burst open,
// windows, and balconies to fall off.
import * as THREE from 'three';
import { tex, rand } from './textures.js';

const SPRING = 1.5; // where the arch of a doorway starts; it is two metres wide
const BROKEN = 10;  // smashed windows to keep around

// half a doorway, hinged at x = 0. s: which way the leaf extends
function leafShape(s) {
  const pts = [[0, 0], [0.985, 0]];
  for (let i = 8; i >= 0; i--) {
    const x = (i / 8) * 0.985;
    pts.push([x, SPRING + Math.sqrt(Math.max(0, 1 - (1 - x) ** 2)) * 0.985]);
  }
  const shape = pts.map(([x, y]) => new THREE.Vector2(s * x, y));
  return new THREE.Shape(s > 0 ? shape : shape.reverse());
}

function plankTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 320;
  const c = cv.getContext('2d');
  for (let i = 0; i < 5; i++) {
    const k = rand(0.7, 1.05);
    c.fillStyle = `rgb(${96 * k | 0},${74 * k | 0},${54 * k | 0})`;
    c.fillRect(i * 25.6, 0, 25.6, 320);
    c.fillStyle = 'rgba(0,0,0,0.75)';
    c.fillRect(i * 25.6, 0, 2, 320);
    for (let n = 0; n < 26; n++) { // grain
      c.fillStyle = `rgba(0,0,0,${rand(0.05, 0.3)})`;
      c.fillRect(i * 25.6 + rand(3, 24), rand(0, 320), 1, rand(10, 90));
    }
  }
  for (const y of [70, 190, 285]) { // iron straps
    c.fillStyle = '#17181b';
    c.fillRect(0, y, 128, 13);
    c.fillStyle = '#44464c';
    for (let x = 8; x < 128; x += 20) c.fillRect(x, y + 4, 4, 4);
  }
  return tex(cv, { srgb: true });
}

// what is left of a window: black, with splinters standing in the frame
function brokenTexture() {
  const cv = document.createElement('canvas');
  cv.width = 96; cv.height = 160;
  const c = cv.getContext('2d');
  c.fillStyle = '#030406';
  c.fillRect(0, 0, 96, 160);
  const shard = (...p) => {
    c.beginPath();
    p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fillStyle = `rgba(${rand(90, 140) | 0},${rand(110, 160) | 0},${rand(140, 190) | 0},0.55)`;
    c.fill();
  };
  for (let x = 0; x < 96; x += 12) {
    shard([x, 160], [x + 12, 160], [x + rand(0, 12), 160 - rand(8, 42)]);
    shard([x, 0], [x + 12, 0], [x + rand(0, 12), rand(6, 30)]);
  }
  for (let y = 0; y < 160; y += 16) {
    shard([0, y], [0, y + 16], [rand(5, 24), y + rand(0, 16)]);
    shard([96, y], [96, y + 16], [96 - rand(5, 24), y + rand(0, 16)]);
  }
  return tex(cv, { srgb: true });
}

// the hall behind a door: a bare bulb, a floor, and nobody you want to meet
function hallTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 80;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(32, 26, 2, 32, 34, 52);
  g.addColorStop(0, '#fff0c8'); g.addColorStop(0.25, '#e8a050'); g.addColorStop(1, '#4a1c0a');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 80);
  c.fillStyle = 'rgba(20,6,2,0.55)'; // side walls and the floor, in perspective
  for (const s of [0, 64]) { c.beginPath(); c.moveTo(s, 0); c.lineTo(Math.abs(s - 14), 14); c.lineTo(Math.abs(s - 14), 62); c.lineTo(s, 80); c.fill(); }
  c.fillStyle = 'rgba(20,6,2,0.4)';
  c.beginPath(); c.moveTo(0, 80); c.lineTo(14, 62); c.lineTo(50, 62); c.lineTo(64, 80); c.fill();
  return tex(cv, { srgb: true });
}

const _c = new THREE.Color();
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();

// doors: { x, z }, windows: { x, y, z }, balconies: { x, y, z }, all in the
// row of houses on the left, which faces +x. graves: { x, z }, in the ground.
export class Ways {
  constructor(scene, { doors, windows, balconies, graves = [] }) {
    this.doors = doors.map((d, i) => ({ ...d, i, angle: 0, speed: 0, want: 0, busy: 0 }));
    this.windows = windows.map((w) => ({ ...w, busy: 0 }));
    this.balconies = balconies.map((b) => ({ ...b, busy: 0 }));
    this.graves = graves.map((g) => ({ ...g, busy: 0 }));
    this.time = 0;
    this.power = 1; // lights in the halls go out with the rest

    const wood = new THREE.MeshStandardMaterial({ map: plankTexture(), roughness: 0.82 });
    this.leaves = [1, -1].map((s) => {
      const geo = new THREE.ExtrudeGeometry(leafShape(s), { depth: 0.07, bevelEnabled: false });
      const uv = geo.attributes.uv; // was in metres
      for (let i = 0; i < uv.count; i++) uv.setXY(i, Math.abs(uv.getX(i)), uv.getY(i) / 2.5);
      const mesh = new THREE.InstancedMesh(geo, wood, Math.max(1, doors.length));
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.doors.forEach((d) => {
        const k = rand(0.55, 1);
        mesh.setColorAt(d.i, new THREE.Color(k, k * rand(0.9, 1.1), k * rand(0.85, 1.2)));
      });
      scene.add(mesh);
      return { s, mesh };
    });
    for (const d of this.doors) this.hang(d);

    if (doors.length) {
      const arch = new THREE.Shape();
      arch.moveTo(-1, 0); arch.lineTo(1, 0); arch.lineTo(1, SPRING);
      arch.absarc(0, SPRING, 1, 0, Math.PI, false);
      const geo = new THREE.ShapeGeometry(arch, 10), uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2 + 0.5, uv.getY(i) / 2.5);
      this.halls = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: hallTexture() }), doors.length);
      this.halls.frustumCulled = false;
      for (const d of this.doors) this.halls.setMatrixAt(d.i, _m.makeRotationY(Math.PI / 2).setPosition(d.x + 0.012, 0, d.z));
      scene.add(this.halls);
      for (const d of this.doors) this.shine(d);
    }

    this.broken = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1.68), new THREE.MeshStandardMaterial({ map: brokenTexture(), roughness: 0.4 }), BROKEN);
    this.broken.frustumCulled = false;
    this.broken.count = 0;
    this.smashed = 0;
    scene.add(this.broken);
  }

  hang(d) {
    for (const { s, mesh } of this.leaves) {
      _m.makeRotationY(Math.PI / 2 - s * d.angle).setPosition(d.x + 0.03, 0, d.z + s);
      mesh.setMatrixAt(d.i, _m);
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.halls) this.shine(d);
  }

  // how much light comes out of a doorway
  shine(d) {
    const k = Math.min(1, d.angle / 1.2) * (0.25 + 0.75 * this.power);
    d.light = k;
    this.halls.setColorAt(d.i, _c.setRGB(0.004 + 1.5 * k, 0.003 + 1.35 * k, 0.002 + 1.2 * k));
    this.halls.instanceColor.needsUpdate = true;
  }

  // open doors, as something the street's few real lights can stand in for
  get lit() { return this.doors.filter((d) => d.light > 0.02).map((d) => ({ pos: new THREE.Vector3(d.x + 0.7, 1.7, d.z), k: d.light * 1.5 })); }

  // The free one closest to z, if there is one nearby. Nothing else comes
  // through it for a while.
  find(kind, z, within = 6) {
    let best = null;
    for (const w of this[kind]) {
      const off = Math.abs(w.z - z);
      if (off < within && w.busy <= this.time && (!best || off < Math.abs(best.z - z))) best = w;
    }
    if (best) best.busy = this.time + (kind === 'windows' ? 60 : 12);
    return best;
  }

  // something is behind it
  rattle(d) { d.speed += 1.4; }

  burst(d) { d.want = rand(1.75, 2.3); d.speed = 9; }

  smash(w) {
    _r.makeRotationY(Math.PI / 2).setPosition(w.x + 0.03, w.y + 0.825, w.z);
    this.broken.setMatrixAt(this.smashed++ % BROKEN, _r);
    this.broken.count = Math.min(BROKEN, this.smashed);
    this.broken.instanceMatrix.needsUpdate = true;
  }

  update(dt, camZ) {
    this.time += dt;
    for (const d of this.doors) {
      if (d.want && d.z > camZ + 8) { d.want = 0; d.angle = 0; d.speed = 0; this.hang(d); continue; } // we are past it
      if (!d.speed && d.angle === d.want) continue;
      d.speed += ((d.want - d.angle) * 60 - d.speed * 7) * dt;
      d.angle += d.speed * dt;
      const shut = d.want ? 2.6 : 0.09;
      if (d.angle < 0) { d.angle = 0; d.speed *= -0.3; }
      if (d.angle > shut) { d.angle = shut; d.speed *= -0.3; } // the lock, or the wall
      if (Math.abs(d.speed) < 0.02 && Math.abs(d.want - d.angle) < 0.004) { d.angle = d.want; d.speed = 0; }
      this.hang(d);
    }
  }
}
