// The agent's sidearm: a service pistol that nobody ever built, the kind you
// know from every shooter, one hand around it. All sizes are millimetres:
// x to the right, v up from where the slide meets the frame, u forward from
// the back of the slide.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sculpt, surface, openness, lumps } from './sculpt.js';

export const MM = 0.002; // things right in front of your nose are twice as big
export const BORE = 13;  // height of the barrel's axis
export const MUZZLE = 193;
const TILE = 48;         // one repeat of the surface textures

// ---------------- geometry ----------------

// Skin over cross sections: [{ u, p: [[x, v, du], ...] }], from the back to
// the front, points clockwise as seen by the player
function loft(sections) {
  const at = ({ u, p }, i) => { const [x, v, du = 0] = p[i % p.length]; return [x, v, -(u + du)]; };
  const position = [], n = sections[0].p.length;
  for (let s = 0; s + 1 < sections.length; s++) for (let i = 0; i < n; i++) {
    const a = at(sections[s], i), b = at(sections[s], i + 1), c = at(sections[s + 1], i + 1), d = at(sections[s + 1], i);
    position.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  for (const [s, front] of [[sections[0], false], [sections.at(-1), true]]) {
    for (const t of THREE.ShapeUtils.triangulateShape(s.p.map(([x, v]) => new THREE.Vector2(x, v)), [])) {
      const [a, b, c] = t.map((i) => at(s, i));
      const ccw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
      position.push(...a, ...(ccw === front ? [...c, ...b] : [...b, ...c]));
    }
  }
  return plain(position);
}

function plain(position) {
  const keep = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < position.length; i += 9) { // where two points of a section coincide there is nothing to draw
    a.fromArray(position, i); b.fromArray(position, i + 3); c.fromArray(position, i + 6);
    if (b.sub(a).cross(c.sub(a)).length() > 1e-6) keep.push(...position.slice(i, i + 9));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  g.computeVertexNormals();
  return g;
}

// a plate: an outline of [u, v] points with bevelled edges, `width` across, centred on x
function plate(points, width, { x = 0, bevel = 0.8, round = 1, holes = [] } = {}) {
  const shape = new THREE.Shape(points.map(([u, v]) => new THREE.Vector2(u, v)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v))));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: round, curveSegments: 1,
  });
  return g.rotateY(Math.PI / 2).translate(x - width / 2 + bevel, 0, 0);
}

const box = (w, h, l, x, v, u) => new THREE.BoxGeometry(w, h, l).translate(x, v, -u).toNonIndexed();
// a rod along x or, with `ahead`, along the barrel
function rod(r, l, x, v, u, { ahead = false, sides = 14, open = false, front = r } = {}) {
  const g = new THREE.CylinderGeometry(r, front, l, sides, 1, open).toNonIndexed();
  return (ahead ? g.rotateX(Math.PI / 2) : g.rotateZ(Math.PI / 2)).translate(x, v, -u);
}

// Colours every corner, and lays the textures on from the side that faces
// them. Narrow slanted strips are edges, and edges are worn to bare metal.
function finish(g, base, { edge = base, wear = 1, shade = null } = {}) {
  const p = g.attributes.position, count = p.count;
  const uv = new Float32Array(count * 2), color = new Float32Array(count * 3);
  const from = new THREE.Color(base), to = new THREE.Color(edge), c = new THREE.Color();
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], n = new THREE.Vector3(), s = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < count; i += 3) {
    v.forEach((o, k) => o.fromBufferAttribute(p, i + k));
    n.crossVectors(s.subVectors(v[1], v[0]), t.subVectors(v[2], v[0]));
    const long = Math.max(s.length(), t.length(), v[1].distanceTo(v[2])), narrow = n.length() / long;
    n.normalize();
    const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    const worn = typeof wear === 'function' ? wear((v[0].x + v[1].x + v[2].x) / 3, (v[0].y + v[1].y + v[2].y) / 3, -(v[0].z + v[1].z + v[2].z) / 3) : wear;
    const strip = narrow < 1.9 && Math.max(ax, ay, az) < 0.97 ? worn : 0;
    for (let k = 0; k < 3; k++) {
      const o = v[k], j = i + k;
      uv[j * 2] = (ax > ay && ax > az ? o.z : ay > az ? o.z : o.x) / TILE;
      uv[j * 2 + 1] = (ay > ax && ay > az ? o.x : o.y) / TILE;
      const rub = strip * Math.min(1, Math.max(0, 0.55 + 0.75 * lumps(o.x * 0.2, o.y * 0.2, o.z * 0.09)));
      c.copy(from).lerp(to, rub);
      if (shade) c.multiplyScalar(shade(o.x, o.y, -o.z, n));
      c.toArray(color, j * 3);
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}

// ---------------- the slide ----------------

const SLIDE = 187, PORT = [88, 127], GROOVES = [[8, 9], [146, 6]]; // first groove, how many
const PITCH = 3.5, GROOVE = 1.9, LEAN = 0.24;

function slideSection({ dent = 0, port = false, nose = 0 } = {}) {
  const w = 1 - 0.09 * nose, top = 24.2 - 2.4 * nose, low = 1.2 * nose, side = 13.4 * w - dent;
  const half = [[12.6 * w - dent, low], [side, 1 + low], [side, 14.2], [12.5 * w, 15.8], [9.1 * w, top - 0.9], [7.9 * w, top]];
  const left = half.map(([x, v]) => [-x, v]), right = half.map(([x, v]) => [x, v]).reverse();
  if (port) { right[0] = [4, 11.5]; right[1] = [9, 11.5]; right[2] = [12.8, 11.5]; right[3] = [13.4, 11]; }
  const p = [...left, [-3, top], [-3, port ? 11.5 : top], ...right];
  return p;
}

// serrations are cut at an angle
const leaning = (p) => p.map(([x, v]) => [x, v, v < 15 ? (v - 7) * LEAN : 0]);

function slideGeometry() {
  const cuts = [];
  for (const [first, many] of GROOVES) for (let i = 0; i < many; i++) cuts.push(first + i * PITCH);
  const s = [], straight = (u, o) => s.push({ u, p: slideSection(o) });
  straight(0, { nose: 0.35 });
  straight(1.2);
  let u = 4;
  while (u < 176) {
    const cut = cuts.find((c) => c >= u - 1e-6 && c < u + 7);
    if (cut !== undefined) {
      for (const [d, dent] of [[0, 0], [0.35, 1.2], [GROOVE - 0.35, 1.2], [GROOVE, 0]]) s.push({ u: cut + d, p: leaning(slideSection({ dent })) });
      cuts.splice(cuts.indexOf(cut), 1);
      u = cut + GROOVE + 0.1;
    } else {
      const wall = PORT.find((w) => w > u - 1e-6 && w <= u + 7);
      if (wall) {
        const opens = wall === PORT[0];
        straight(wall, { port: !opens });
        straight(wall + 0.01, { port: opens });
        u = wall + 7;
      } else {
        straight(u, { port: u > PORT[0] && u < PORT[1] });
        u += 7;
      }
    }
  }
  straight(177); straight(184, { nose: 0.45 }); straight(SLIDE, { nose: 1 });
  return loft(s);
}

const inGroove = (u, v) => GROOVES.some(([first, many]) => {
  const at = u - (v - 7) * LEAN - first;
  return at > -0.3 && at < many * PITCH && ((at % PITCH) + PITCH) % PITCH < GROOVE + 0.2;
});

// ---------------- textures ----------------

function canvas(w, h, paint, { color = false, repeat = true } = {}) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  paint(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// how rough the steel is: brushed along the barrel, scratched, and touched
const handled = () => canvas(256, 256, (c, w, h) => {
  c.fillStyle = 'rgb(255,190,255)';
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 700; i++) {
    c.fillStyle = `rgba(255,${Math.random() < 0.5 ? 140 : 235},255,${0.04 + Math.random() * 0.1})`;
    c.fillRect(Math.random() * w - 40, Math.random() * h, 30 + Math.random() * 120, 1);
  }
  for (let i = 0; i < 9; i++) { // fingers
    const x = Math.random() * w, y = Math.random() * h, r = 14 + Math.random() * 26, g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  c.lineWidth = 0.7;
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * w, y = Math.random() * h, l = 6 + Math.random() * 22;
    c.strokeStyle = `rgba(255,70,255,${0.3 + Math.random() * 0.4})`;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + l, y + (Math.random() - 0.5) * l * 0.7); c.stroke();
  }
});

// polymer, leather: a fine irregular grain
const grain = () => canvas(256, 256, (c, w, h) => {
  c.fillStyle = 'rgb(128,128,255)';
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = 0.8 + Math.random() * 0.9;
    c.fillStyle = 'rgba(88,88,245,0.55)';
    c.beginPath(); c.arc(x - r * 0.35, y - r * 0.35, r, 0, 7); c.fill();
    c.fillStyle = 'rgba(168,168,245,0.55)';
    c.beginPath(); c.arc(x + r * 0.35, y + r * 0.35, r, 0, 7); c.fill();
  }
});

const engraving = () => canvas(512, 96, (c) => {
  c.fillStyle = 'rgba(190,196,206,0.75)';
  c.font = 'bold 30px Arial, Helvetica, sans-serif';
  c.textBaseline = 'middle';
  c.fillText('BUREAU OF ERGONOMIC', 70, 26, 436);
  c.fillText('DEFENSE', 70, 66, 130);
  c.font = '24px Arial, Helvetica, sans-serif';
  c.fillText('MOD. 101   CAL. 12 pt', 222, 67, 280); // the size of a letter
  c.strokeStyle = 'rgba(190,196,206,0.75)'; // the crest: a key
  c.lineWidth = 4;
  c.strokeRect(8, 20, 48, 48);
  c.lineWidth = 2.5;
  c.strokeRect(16, 25, 32, 31);
  c.font = 'bold 24px Arial, Helvetica, sans-serif';
  c.fillText('B', 24, 42);
}, { color: true, repeat: false });

// a kill counter with seven-segment digits, the way such guns have them
const SEGMENTS = [0b1110111, 0b0100100, 0b1011101, 0b1101101, 0b0101110, 0b1101011, 0b1111011, 0b0100101, 0b1111111, 0b1101111];
const BARS = [[3, 0, 14, 4], [0, 3, 4, 15], [16, 3, 4, 15], [3, 17, 14, 4], [0, 20, 4, 15], [16, 20, 4, 15], [3, 34, 14, 4]];
const DIGITS = 5;

function drawCount(c, n) {
  c.fillStyle = '#0a0502';
  c.fillRect(0, 0, 160, 56);
  const text = String(Math.min(n, 99999)).padStart(DIGITS, '0');
  for (let i = 0; i < DIGITS; i++) BARS.forEach(([x, y, w, h], b) => {
    c.fillStyle = SEGMENTS[text[i]] & (1 << b) ? '#ffa030' : '#241003';
    c.fillRect(11 + i * 29 + x, 9 + y, w, h);
  });
}

// ---------------- the hand ----------------

// where the grip is at height v
const front = (v) => 57 + (v + 36) * 0.27, back = (v) => 3 + (v + 22) * 0.24;
const at = (x, v, u) => [x, v, -u];

const GLOVE = 0x2a2824, PAD = 0x121214, SLEEVE = 0x2c3240;
const ELBOW = [74, -205, -265], WRIST = [21, -84, -52];

function handGeometry() {
  const hand = new Sculpt(), pads = new Sculpt();
  const K = { index: [26, -28, 24], middle: [32, -46, 22], ring: [31, -65, 15], little: [27, -83, 8] }; // knuckles
  // the palm behind the grip, and four bones on their way to the knuckles
  hand.ball(at(15, -58, -14), [18, 32, 20], 10);
  hand.cone(at(...WRIST), at(17, -72, -34), 23, 22, 10);
  for (const [name, r] of [['index', 11], ['middle', 11.5], ['ring', 11], ['little', 10]]) {
    const k = K[name];
    hand.cone(at(18 + k[0] * 0.15, -72 + (k[1] + 60) * 0.25, -36), at(...k), 14, r, 9);
  }
  // ball of the thumb, the web under the beavertail, and the thumb along the frame
  hand.cone(at(6, -72, -32), at(-9, -34, -10), 17, 13, 10);
  hand.cone(at(-10, -25, -7), at(18, -28, -4), 10, 11, 9);
  hand.cone(at(-11, -30, -8), at(-21, -18, 21), 12.5, 10.5, 7);
  hand.cone(at(-21, -18, 21), at(-23, -13.5, 45), 10.4, 9, 3);
  hand.ball(at(-22.6, -13, 49), [8.4, 8.6, 11], 3);
  // three fingers around the grip
  for (const [name, r, v] of [['middle', 10.3, -50], ['ring', 10, -69.5], ['little', 8.8, -87.5]]) {
    const f = front(v);
    hand.cone(at(...K[name]), at(21, v, f + 7), r + 0.8, r, 5);
    hand.cone(at(21, v, f + 7), at(-15, v + 1, f + 9), r, r - 0.4, 2.5);
    hand.cone(at(-15, v + 1, f + 9), at(-24, v + 2, f - 13), r - 0.3, r - 1.4, 2.5);
  }
  // and one on the trigger
  hand.cone(at(...K.index), at(24, -24.5, 60), 11, 9.4, 5);
  hand.cone(at(24, -24.5, 60), at(16.5, -25, 83), 9.4, 8.4, 2.5);
  hand.cone(at(16.5, -25, 83), at(-3, -25.5, 91), 8.4, 7.2, 2.5);
  // moulded guards over the knuckles and the back of the hand
  for (const [name, r] of [['index', 9], ['middle', 9.6], ['ring', 9.2], ['little', 8.2]]) {
    const [x, v, u] = K[name];
    pads.ball(at(x + 6.5, v + 1, u + 2), [6, r, 11], 2.5);
    pads.cone(at(x + 4, v - 1, u - 12), at(x + 0.5, v - 5, u - 27), 6.4, 5, 2);
  }
  pads.cone(at(29, -23, 38), at(28.5, -21.5, 50), 6, 5.4, 2);
  pads.ball(at(-25.5, -11, 28), [6.4, 6.6, 9], 2);
  // folds where it bends, and a closed strap around the wrist
  const wrist = new THREE.Vector3(...at(...WRIST)), axis = new THREE.Vector3(...at(...ELBOW)).sub(wrist).normalize();
  const along = (x, y, z) => (x - wrist.x) * axis.x + (y - wrist.y) * axis.y + (z - wrist.z) * axis.z;
  hand.cone(wrist.toArray(), wrist.clone().addScaledVector(axis, 34).toArray(), 23, 27, 8);
  const strap = (x, y, z) => { const a = along(x, y, z); return a > 5 && a < 19; };
  hand.warp((x, y, z, d) => {
    if (d > 6) return d;
    const a = along(x, y, z);
    const belt = a > 3 && a < 21 ? 1.7 * Math.min(1, Math.min(a - 3, 21 - a) / 1.6) : 0;
    return d - belt + 0.55 * lumps(x * 0.11, y * 0.11, z * 0.11) + 0.3 * lumps(x * 0.3, y * 0.3, z * 0.3);
  });
  const field = (x, y, z) => { const d = hand.at(x, y, z), p = pads.at(x, y, z); return Math.min(d, p); };
  // leather where it holds something, the rest is knitted
  const glove = new THREE.Color(GLOVE), pad = new THREE.Color(PAD);
  const panel = (x, y, z) => -z > 30 && (x < -8 || -z > 72) || (x < -14 && -z > 8 && y < -24);
  const colour = (x, y, z) => (strap(x, y, z) || panel(x, y, z) || pads.at(x, y, z) < hand.at(x, y, z) ? pad : glove);
  return sculpted(field, { min: [-38, -140, -108], max: [62, 4, 92] }, 2.5, colour, 12);
}

function sleeveGeometry() {
  const arm = new Sculpt(), a = new THREE.Vector3(...at(...WRIST)), b = new THREE.Vector3(...at(...ELBOW));
  const axis = b.clone().sub(a).normalize(), cuff = a.clone().addScaledVector(axis, 22);
  arm.cone(cuff.toArray(), b.toArray(), 31, 50, 1);
  arm.warp((x, y, z, d) => {
    const t = (x - cuff.x) * axis.x + (y - cuff.y) * axis.y + (z - cuff.z) * axis.z;
    const hem = t < 13 ? 1.6 : 0;
    const folds = 4.2 * lumps(x * 0.022 + 7, y * 0.022, z * 0.03 + t * 0.02) + 1.5 * lumps(x * 0.06, y * 0.06, t * 0.09);
    return Math.max(d - hem + folds * Math.min(1, Math.max(0, (t - 10) / 30)), -t); // cut off straight
  });
  const cloth = new THREE.Color(SLEEVE);
  return sculpted((x, y, z) => arm.at(x, y, z), { min: [-20, -260, 60], max: [130, -60, 270] }, 6, () => cloth, 22);
}

function sculpted(field, bounds, cell, colorAt, reach) {
  const m = surface(field, bounds, cell), n = m.position.length / 3;
  const color = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = m.position.slice(i * 3, i * 3 + 3), nn = m.normal.slice(i * 3, i * 3 + 3), c = colorAt(...p);
    const k = 0.18 + 0.82 * openness(field, ...p, ...nn, reach) ** 1.3;
    color[i * 3] = c.r * k; color[i * 3 + 1] = c.g * k; color[i * 3 + 2] = c.b * k;
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.normal, 3));
  g.setIndex(m.index);
  g = finish(g.toNonIndexed(), 0xffffff); // for the texture coordinates
  const corner = new Float32Array(m.index.length * 3);
  m.index.forEach((v, i) => { for (let k = 0; k < 3; k++) corner[i * 3 + k] = color[v * 3 + k]; });
  g.setAttribute('color', new THREE.BufferAttribute(corner, 3));
  return g;
}

// ---------------- the whole thing ----------------

const STEEL = 0x24262b, BARE = 0x9a9a98, FRAME = 0x141517;

// The muzzle flash is a hand's breadth away from all this and would make it so
// bright that the bloom floods the screen.
export function shaded(mat, most = 1.3) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight = min(outgoingLight, vec3(${most.toFixed(1)}));\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `shaded-${most}`;
  return mat;
}

export function buildPistol() {
  const steel = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.88, roughness: 0.52, roughnessMap: handled(), envMapIntensity: 1.3 });
  const polymer = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.58, normalMap: grain(), normalScale: new THREE.Vector2(0.4, 0.4) });
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.74, normalMap: polymer.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 0.5 });
  const cell = new THREE.MeshStandardMaterial({ color: 0x3a2008, emissive: 0xffa030, emissiveIntensity: 2, roughness: 0.1, transparent: true, opacity: 0.9 });
  const tritium = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6dff7a).multiplyScalar(0.55) });

  const metals = [steel, polymer, cloth].map((m) => shaded(m));
  shaded(cell, 2.6);

  const group = new THREE.Group();
  group.scale.setScalar(MM);
  const mesh = (parts, mat, parent = group) => {
    const m = new THREE.Mesh(parts.length > 1 ? mergeGeometries(parts.map(bare)) : parts[0], mat);
    parent.add(m);
    return m;
  };
  const metal = (g, base = STEEL, more = {}) => finish(g, base, { edge: BARE, ...more });
  const plastic = (g, base = FRAME, more = {}) => finish(g, base, { edge: 0x34363a, wear: 0.7, ...more });

  // ---- slide, with sights, extractor and the open ejection port
  const slide = new THREE.Group();
  group.add(slide);
  const sight = (pts, from, to) => { // a cross section, drawn out along the barrel
    const s = new THREE.Shape(pts.map(([x, v]) => new THREE.Vector2(x, v)));
    const g = new THREE.ExtrudeGeometry(s, { depth: to - from - 0.8, bevelEnabled: true, bevelSize: 0.4, bevelThickness: 0.4, bevelOffset: -0.4, bevelSegments: 1 });
    return g.translate(0, 0, -to + 0.4);
  };
  mesh([ // (the top is matt: no glare)
    metal(slideGeometry(), STEEL, {
      wear: (x, v, u) => (inGroove(u, v) && v < 14.5 && v > 1.2 ? 0.12 : 1),
      shade: (x, v, u, n) => (n.y > 0.9 && v > 21 ? 0.45 : inGroove(u, v) && Math.abs(x) < 13 && Math.abs(x) > 8 && v < 15 ? 0.3
        : u > PORT[0] - 0.1 && u < PORT[1] + 0.1 && v < 12 && x > -3.1 && v > 10 ? 0.25 : 1),
    }),
    metal(sight([[-10.5, 23.6], [-9, 31.4], [-2.2, 31.4], [-2.2, 27.4], [2.2, 27.4], [2.2, 31.4], [9, 31.4], [10.5, 23.6]], 6, 17), 0x101114),
    metal(plate([[164, 23.6], [177, 23.6], [176, 30.6], [172.5, 30.8]], 3.8, { bevel: 0.4 }), 0x101114),
    metal(plate([[60, 11.6], [87.6, 11.6], [87.6, 14.4], [60, 14.4]], 1.6, { x: 13.2, bevel: 0.4 }), 0x3a3c42),          // extractor
    metal(rod(4.2, 1, 0, 9, 0, { ahead: true }), 0x0c0c0e),                                                             // firing pin plate
    metal(rod(8.8, 1.2, 0, BORE, SLIDE, { ahead: true, sides: 24 }), 0x050506),                                         // where the barrel comes out
    metal(rod(3.4, 2.4, 0, 3.9, SLIDE, { ahead: true, sides: 12 }), 0x55575c),                                          // guide rod
    metal(plate([[45, 1.4], [87, 1.4], [87, 15], [45, 15]], 3.4, { x: -13.9, bevel: 0.7 }), 0x0d0d10, { edge: 0x4a4c50 }), // housing of the counter
  ], steel, slide);
  const dot = (x, v, u, r = 1.05) => new THREE.CircleGeometry(r, 12).toNonIndexed().translate(x, v, -u);
  mesh([dot(-5.7, 29, 5.9), dot(5.7, 29, 5.9), dot(0, 28.6, 163.7, 1.15)], tritium, slide);
  const side = (w, h, u, v, x, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.rotation.y = -Math.PI / 2;
    m.position.set(x, v, -u);
    slide.add(m);
    return m;
  };
  const text = engraving();
  side(50, 9.4, 116, 7.6, -13.46, new THREE.MeshStandardMaterial({ map: text, transparent: true, metalness: 0.6, roughness: 0.5, depthWrite: false }));
  const count = canvas(160, 56, (c) => drawCount(c, 0), { color: true, repeat: false });
  side(37, 11.2, 66, 8.2, -15.66, new THREE.MeshBasicMaterial({ map: count }));

  // ---- barrel, steel bits on the frame
  const guardHole = [[104, -17], [104, -33.5], [101, -36.5], [67, -36.5], [61.5, -31], [62, -17]];
  mesh([
    metal(rod(7.4, 34, 0, BORE, MUZZLE - 17, { ahead: true, sides: 24 }), 0x4a4c50),
    metal(new THREE.TorusGeometry(6.2, 1.3, 8, 24).toNonIndexed().translate(0, BORE, -MUZZLE), 0x6c6e72),
    metal(rod(5, 0.6, 0, BORE, MUZZLE, { ahead: true, sides: 20 }), 0x010101),
    metal(plate([[84, 10], [126, 10], [126, 21.4], [124, 23.2], [84, 23.2]], 13.6, { x: 4, bevel: 1 }), 0x5a5c61),        // chamber, seen through the port
    metal(plate([[58, -3.4], [84, -2.2], [91, -3.6], [91, -7.4], [76, -7], [58, -6.6]], 2.6, { x: -14.6, bevel: 0.6 }), 0x2c2e33), // slide stop
    metal(plate([[12, -3], [25, -2.4], [33, -5.4], [32, -8.4], [22, -8], [12, -8.4]], 3.4, { x: -15, bevel: 0.7 }), 0x2c2e33),     // safety
    metal(rod(3.4, 31, 0, -5.4, 16), 0x33353a),
    metal(rod(1.9, 28.4, 0, -11, 72), 0x55575c), metal(rod(1.9, 28.4, 0, -13, 44), 0x55575c), metal(rod(2.6, 28.6, 0, -4.4, 88), 0x44464b),
    metal(rod(4, 32, 0, -29, 57), 0x1c1d20),                                                                              // magazine release
    metal(plate([[98, -3], [109, -3], [109, -7], [98, -7]], 30, { bevel: 0.6 }), 0x2c2e33),                               // takedown lever
  ], steel);

  // ---- frame: dust cover with a rail, square trigger guard, grip, magazine
  const v0 = -0.4;
  mesh([
    plastic(plate([[-13, -5.5], [-10, -2.4], [1, v0], [177, v0], [177, -10], [173, -14.6], [112, -14.6], [104, -17.5], [60, -17.5], [50, -30], [2, -30], [-2, -16], [-11, -9.5]], 27.4, { bevel: 1.6, round: 2 })),
    plastic(plate([[118, -14], [172, -14], [170, -17], [118, -17]], 17, { bevel: 0.5 })),
    ...[121, 131, 141, 151, 161, 169].map((u) => plastic(box(23.5, 3, 5, 0, -16.6, u))),
    plastic(plate([[55, -15], [112.5, -15], [111, -33], [112.5, -39.5], [107, -42.5], [66, -42.5], [54, -38]], 14, { bevel: 2, round: 2, holes: [guardHole] })),
    plastic(plate([[4, -14], [60, -14], [59, -34], [front(-60) + 1, -60], [front(-112), -112], [back(-108) - 3, -108], [back(-70) - 3, -70], [back(-46) - 2, -46], [2, -26]], 31.5, { bevel: 6, round: 4 })),
    plastic(plate([[front(-112) + 5, -110.5], [front(-118) + 6, -118], [back(-114) - 4, -114.5], [back(-108) - 4, -107.5]], 28, { bevel: 1.4, round: 2 }), 0x0e0f11),
    // ---- the battery pack on the rail, and its cable back to the car
    plastic(plate([[112, -18], [168, -18], [171, -22], [171, -32], [165, -36], [118, -36], [112, -31]], 25, { bevel: 2, round: 2 }), 0x1b1c1f),
    plastic(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-17, -12, 108], [-22, -22, 98], [-25, -52, 82], [-33, -90, 40], [-20, -170, -60], [40, -260, -190]].map((p) => new THREE.Vector3(...at(...p)))), 40, 3, 8).toNonIndexed(), 0x0b0b0d),
  ], polymer);
  mesh([metal(rod(7.4, 5, -17, -12, 112, { ahead: true, sides: 18 }), 0x55575c), metal(rod(7.4, 5, -17, -12, 163, { ahead: true, sides: 18 }), 0x55575c),
    ...[125, 137.5, 150].map((u) => metal(new THREE.TorusGeometry(6.3, 0.5, 6, 18).toNonIndexed().translate(-17, -12, -u), 0x77797d))], steel);
  mesh([bare(rod(5.8, 48, -17, -12, 137.5, { ahead: true, sides: 18 }))], cell);

  // ---- what moves when you shoot
  const hinge = (geo, v, u) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, v, -u);
    pivot.add(new THREE.Mesh(geo.translate(0, -v, u), steel));
    group.add(pivot);
    return pivot;
  };
  const hammer = hinge(metal(plate([[-1, -4], [4, -4], [4, 8], [1, 15], [-4, 20], [-9, 20.5], [-9.5, 17.5], [-5, 13], [-3, 4]], 6.4, { bevel: 0.8 }), 0x3c3e44), -2, 1);
  const trigger = hinge(metal(plate([[74, -13], [83, -13], [83.5, -20], [81.5, -27], [83.5, -33], [81, -34.5], [77.5, -28], [77.5, -20]], 7, { bevel: 1 }), 0x1c1d21), -12, 79);

  mesh([handGeometry(), sleeveGeometry()], cloth);

  let shown = 0;
  return {
    group, slide, hammer, trigger, cell, counter: count,
    metals,
    show(n) { // the number on the counter
      if (n === shown) return;
      shown = n;
      drawCount(count.image.getContext('2d'), n);
      count.needsUpdate = true;
    },
  };
}

// only what all parts have in common, so that they can be one mesh
function bare(g) {
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
  g.clearGroups();
  return g;
}
