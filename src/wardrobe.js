// What the dead were buried in: shirts, trousers, shoes and hair, cut to fit
// the bodies in anatomy.js and skinned to the same bones. Garments are open
// shells. Each vertex knows how far it is from the hem, and the cloth shader
// frays, shortens and tears them, so no two ghouls wear quite the same rags.
import * as THREE from 'three';
import { Sculpt, surface, lumps } from './sculpt.js';
import { ARM_OUT, BONE_ID, Skin, boneCapsules, nearestBones, crease, shade, mix3, lerp, smooth, headScale } from './anatomy.js';

const FRAY = 0.12; // the shader never eats further into a whole garment than this
const TRUNK = new Set(['body', 'spine', 'chest', 'hip0', 'hip1'].map((n) => BONE_ID[n]));
const armBones = new Set([0, 1].flatMap((i) => [`shoulder${i}`, `elbow${i}`, `hand${i}`, `fingers${i}`].map((n) => BONE_ID[n])));

// mesh a garment; cut(p, bones) returns { hem, zone: [trunk, left, right], color? }
function sew(J, field, box, cell, cut) {
  const byBone = nearestBones(boneCapsules(J));
  const cloth = surface(field, box, cell), cuts = [];
  for (let i = 0; i < cloth.position.length; i += 3) {
    const p = cloth.position.slice(i, i + 3);
    cuts.push(cut(p, byBone(p)));
  }
  // drop what can never be seen
  const kept = [], index = [], renamed = new Map();
  for (let t = 0; t < cloth.index.length; t += 3) {
    const tri = cloth.index.slice(t, t + 3);
    if (tri.every((v) => cuts[v].hem < 0)) continue;
    for (const v of tri) {
      if (!renamed.has(v)) { renamed.set(v, kept.length); kept.push(v); }
      index.push(renamed.get(v));
    }
  }
  const take = (list) => kept.flatMap((v) => list.slice(v * 3, v * 3 + 3));
  const skin = new Skin({ hem: 1, zone: 3 });
  let i = 0;
  skin.add({ position: take(cloth.position), normal: take(cloth.normal), index }, {
    bones: byBone,
    paint: (p, n) => {
      const c = cuts[kept[i++]];
      return { hem: c.hem, zone: c.zone, color: shade(c.color ?? [1, 1, 1], lerp(0.4, 1, crease(field, p, n, 0.1))) };
    },
  });
  return skin.geometry();
}

// how far a point is along the arm of its side
function alongArm(J, [x, y]) {
  return (Math.abs(x) - J.shoulder1[0]) * Math.sin(ARM_OUT) - (y - J.shoulder1[1]) * Math.cos(ARM_OUT);
}

export function shirtField(b, J, body) {
  const s = new Sculpt(), y = (v) => v + J.up;
  const { shoulder1: shoulder, elbow1: elbow, hand1: wrist } = J, A = b.arms;
  // hangs from chest and shoulder blades, bridging the hollow waist
  s.ball([0, y(1.31), -0.008], [0.182 * b.chest, 0.2, 0.128 * b.chest], 0);
  s.ball([0, y(1.0), 0], [0.186 * Math.max(b.hips, b.waist * 0.95), 0.3, 0.142 * b.hips], 0.1);
  s.cone([0.05, y(1.462), -0.02], shoulder, 0.05, 0.062 * A, 0.05); // yoke
  s.cone(shoulder, elbow, 0.066 * A, 0.064 * A, 0.04);
  s.cone(elbow, mix3(elbow, wrist, 0.8), 0.062 * A, 0.058 * lerp(1, A, 0.7), 0.03);
  const collarY = y(1.51);
  return (x, yy, z) => {
    const ax = Math.abs(x), skin = body(x, yy, z);
    let d = Math.min(s.at(ax, yy, z), skin - 0.013);
    if (Math.abs(d) < 0.05) {
      const t = alongArm(J, [x, yy]), sleeve = smooth(0.02, 0.1, t) * smooth(shoulder[0] - 0.02, shoulder[0] + 0.04, ax + (shoulder[1] - yy) * 0.1);
      const sag = smooth(1.42, 1.0, yy - J.up);
      // folds: hanging down the trunk, bunched up around the elbow
      d -= (1 - sleeve) * (0.005 + 0.018 * sag) * lumps(x * 19 + 3, yy * 4 + x * 5, z * 19);
      d -= (1 - sleeve) * 0.008 * lumps(x * 8, yy * 24 + z * 14 + x * 9, z * 9 + 7);
      d -= sleeve * 0.013 * lumps(t * 27 + (x > 0 ? 9 : 0), z * 16, yy * 6);
      d = Math.min(d, skin - 0.006); // no fold reaches below the skin
      // collar: a band standing off the neck
      const r = Math.hypot(x, z + 0.022) - 0.071 * lerp(1, b.neck, 0.85), h = yy - collarY + z * 0.4;
      d = Math.max(d, -Math.max(r, -h - 0.012)); // the neck stays bare
      d = Math.min(d, Math.max(Math.abs(r - h * 0.5) - 0.0065, Math.abs(h) - 0.026, 0.012 - ax - (z < 0 ? 1 : 0)));
    }
    return d;
  };
}

// kind: 'shirt' | 'vest' (hi-vis over a shirt)
export function buildShirt(b, J, body, { kind = 'shirt', length = 0, coarse = 1 } = {}) {
  const field = shirtField(b, J, body), y = (v) => v + J.up;
  const wide = J.hand1[0] + 0.05, front = 0.2 + (b.belly ? b.belly + b.bellyOut : 0);
  const sleeve = J.upperArm + J.forearm * 0.86, hemY = y(0.9 - length);
  return sew(J, field, { min: [-wide, hemY - 0.1, -0.23], max: [wide, y(1.59), front] }, 0.0245 * coarse, (p, bones) => {
    const total = bones.reduce((sum, [, w]) => sum + w, 0);
    const arm = smooth(0.25, 0.75, bones.reduce((sum, [id, w]) => sum + (armBones.has(id) ? w : 0), 0) / total);
    const neck = y(1.55) - p[1] - p[2] * 0.4 + FRAY; // the collar is finished: it does not fray
    const trunk = Math.min(p[1] - hemY, neck);
    const zone = [1 - arm, p[0] < 0 ? arm : 0, p[0] > 0 ? arm : 0];
    let color = null;
    if (kind === 'vest') {
      const h = p[1] - J.up, band = Math.abs(h - 1.08) < 0.024 || Math.abs(h - 1.24) < 0.024 || (h > 1.24 && Math.abs(Math.abs(p[0]) - 0.115 * b.chest) < 0.022);
      color = arm > 0.45 ? [0.1, 0.11, 0.13] : band ? [0.75, 0.77, 0.75] : [0.85, 0.3, 0.03];
    }
    return { hem: lerp(trunk, sleeve - alongArm(J, p), arm), zone, color };
  });
}

export function buildTrousers(b, J, body, coarse = 1) {
  const s = new Sculpt(), y = (v) => v + J.up, L = b.legs;
  const { hip1: hip, knee1: knee, foot1: ankle } = J;
  s.ball([0, y(0.965), -0.004], [0.158 * b.hips, 0.11, 0.115 * b.hips], 0);
  s.cone(hip, knee, 0.088 * L, 0.066 * L, 0.05);
  s.cone(knee, [ankle[0], ankle[1] - 0.03, ankle[2] - 0.004], 0.066 * L, 0.066 * lerp(1, L, 0.5), 0.03);
  const field = (x, yy, z) => {
    const ax = Math.abs(x);
    const skin = body(x, yy, z);
    let d = Math.min(s.at(ax, yy, z), skin - 0.012);
    if (Math.abs(d) < 0.05) {
      const side = x > 0 ? 11 : 0;
      const bunch = Math.max(smooth(0.09, 0, Math.abs(yy - knee[1])), smooth(knee[1] - 0.12, ankle[1], yy));
      d -= 0.007 * lumps(x * 16 + side, yy * 6, z * 16) + bunch * 0.009 * lumps(x * 8 + side, yy * 27, z * 11);
      d = Math.min(d, skin - 0.006);
      d = Math.max(d, 0.004 - ax - smooth(hip[1] - 0.12, hip[1] - 0.06, yy) * 0.1); // two separate legs
    }
    return d;
  };
  // a paunch hangs over the belt
  const wide = ankle[0] + 0.13 * L, end = ankle[1] - 0.055;
  const beltAt = (z) => y(1.03) - smooth(-0.1, 0.1, z) * Math.min(0.13, b.belly * 0.75);
  return sew(J, field, { min: [-wide, 0, -0.24], max: [wide, y(1.08), 0.22 + b.bellyOut] }, 0.026 * coarse, (p) => {
    const trunk = smooth(hip[1] - 0.17, hip[1] - 0.06, p[1]), waist = beltAt(p[2]);
    return {
      hem: lerp(p[1] - end, waist - p[1] + FRAY, trunk), // belted: no fraying at the top
      zone: [trunk, p[0] < 0 ? 1 - trunk : 0, p[0] > 0 ? 1 - trunk : 0],
      color: Math.abs(p[1] - waist + 0.02) < 0.018 ? [0.25, 0.22, 0.2] : null, // belt
    };
  });
}

// worn-out leather shoes
export function buildShoes(b, J, coarse = 1) {
  const s = new Sculpt(), size = lerp(1, b.legs, 0.4) * 1.05;
  s.cone([0, 0.03, -0.004], [0, -0.03, -0.012], 0.041, 0.041, 0);
  s.ball([0, -0.05, -0.036], [0.038, 0.036, 0.042], 0.02);
  s.cone([0, -0.03, 0.01], [0.004, -0.05, 0.1], 0.039, 0.034, 0.03);
  s.ball([0.004, -0.056, 0.118], [0.043, 0.03, 0.048], 0.02);
  s.cone([0, -0.079, -0.045], [0.004, -0.079, 0.125], 0.0405, 0.043, 0.004); // sole
  s.warp((x, y, z, d) => Math.max(d, -0.089 - y) - 0.0025 * lumps(x * 50, y * 50, z * 30));
  const [fx, , fz] = J.foot1;
  const field = (x, y, z) => s.at((Math.abs(x) - fx) / size, y / size - 0.085, (z - fz) / size) * size;
  const byFoot = (p) => { const i = p[0] > 0 ? 1 : 0, up = smooth(0.1, 0.14, p[1]); return [[BONE_ID[`foot${i}`], 1 - up], [BONE_ID[`knee${i}`], up]]; };
  const mesh = surface(field, { min: [-fx - 0.07 * size, -0.03, fz - 0.1 * size], max: [fx + 0.07 * size, 0.17, fz + 0.19 * size] }, 0.016 * coarse);
  const skin = new Skin({ hem: 1, zone: 3 });
  skin.add(mesh, {
    bones: byFoot,
    paint: (p, n) => ({
      hem: 0.145 + FRAY - p[1], zone: [0, p[0] < 0 ? 1 : 0, p[0] > 0 ? 1 : 0],
      color: shade(p[1] < 0.016 ? [0.3, 0.28, 0.25] : [1, 1, 1], lerp(0.4, 1, crease(field, p, n, 0.03))),
    }),
  });
  return skin.geometry();
}

// A flat piece of cloth laid over the front of a garment: ties, aprons.
// `apron` pieces hang from trunk and thighs and ignore arms and shins. shape(u, v) returns [x, y] for u in -1..1 across and v in 0..1 down.
export function drape(J, field, shape, { across = 2, down = 12, lift = 0.008, front = 0.6, color = null, apron = false } = {}) {
  const position = [], index = [];
  for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) {
    const [x, y] = shape((i / across) * 2 - 1, j / down);
    let z = front; // walk in from the front until the cloth below is reached
    for (let step = 0; step < 60 && z > -0.1; step++) {
      const d = field(x, y, z);
      if (d < 0.002) break;
      z -= Math.max(d * 0.7, 0.002);
    }
    position.push(x, y, z + lift);
  }
  // stiff cloth does not follow hollows
  for (let j = 1; j <= down; j++) for (let i = 0; i <= across; i++) {
    const at = (j * (across + 1) + i) * 3 + 2, above = at - (across + 1) * 3;
    position[at] = Math.max(position[at], position[above] - 0.012);
  }
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
    const a = j * (across + 1) + i, c = a + across + 1;
    index.push(a, c, a + 1, a + 1, c, c + 1);
  }
  const flat = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(position, 3)).setIndex(index);
  flat.computeVertexNormals();
  const skin = new Skin({ hem: 1, zone: 3 });
  skin.add({ position, normal: Array.from(flat.attributes.normal.array), index }, {
    bones: nearestBones(boneCapsules(J).filter(({ id }) => !apron || TRUNK.has(id))),
    paint: (p) => ({ hem: 1, zone: [1, 0, 0], color: color?.(p) ?? [1, 1, 1] }),
  });
  return skin.geometry();
}

export function buildTie(b, J, body) {
  const field = shirtField(b, J, body), top = J.up + 1.485;
  return drape(J, field, (u, v) => {
    const knot = v < 0.1, w = knot ? 0.019 : v > 0.92 ? 0.036 * (1 - (v - 0.92) / 0.08) : lerp(0.014, 0.036, v);
    return [u * w + Math.sin(v * 3) * 0.02 * v, top - v * 0.4];
  }, { down: 24, lift: 0.01 });
}

// Lank strands that run down the skull and then hang. Rigid: they belong to
// the head. length 0..1; bald is the part of the scalp that has gone.
// A head of hair that is still cared for: one solid shape over the skull, with
// a hairline. In the space of the head bone, like buildHair.
export function buildHairdo(b, J, skull) {
  const H = headScale(b);
  const at = (x, y, z) => skull(x * H + J.head[0], y * H + J.head[1], z * H + J.head[2]) / H;
  // strands run from the parting down and back
  const strand = (x, y, z) => lumps(Math.atan2(x, z + 0.03) * 16, y * 14 + z * 9, 3);
  const line = (x, z) => lerp(-0.045, 0.142 - Math.abs(x) * 0.5, smooth(-0.01, 0.062, z));
  const field = (x, y, z) => {
    const thick = 0.014 + 0.012 * smooth(0.06, 0.17, y) + 0.006 * smooth(0.02, -0.08, z);
    return Math.max(at(x, y, z) - thick - 0.0035 * strand(x, y, z), (line(x, z) - y) * 0.8);
  };
  const m = surface(field, { min: [-0.115, -0.07, -0.15], max: [0.115, 0.24, 0.13] }, 0.0085);
  const color = [];
  for (let i = 0; i < m.position.length; i += 3) {
    const [x, y, z] = m.position.slice(i, i + 3);
    color.push(...shade([1, 1, 1], 0.72 + 0.28 * strand(x * 1.6, y, z * 1.6)));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.position.map((v) => v * H), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.normal, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g.setIndex(m.index);
}

export function buildHair(b, J, skull, { length = 0.5, count = 240, bald = 0.3 } = {}, random = Math.random) {
  const H = headScale(b), positions = [], normals = [], index = [], colors = [];
  const at = (x, y, z) => skull((x) * H + J.head[0], y * H + J.head[1], z * H + J.head[2]) / H;
  const patch = random() * 50;
  for (let n = 0; n < count; n++) {
    // a root somewhere on the scalp, behind the hairline
    const a = random() * Math.PI * 2, e = Math.asin(lerp(0.12, 1, random()));
    let p = [Math.sin(a) * Math.cos(e) * 0.12, 0.1 + Math.sin(e) * 0.12, Math.cos(a) * Math.cos(e) * 0.12 - 0.018];
    if (p[2] > 0.045 && p[1] < 0.165) continue; // forehead
    if (lumps(p[0] * 26 + patch, p[1] * 26, p[2] * 26) < bald * 1.4 - 0.7) continue;
    const slopeAt = (q) => {
      const h = 0.004, g = [0, 1, 2].map((k) => { const o = [0, 0, 0]; o[k] = h; return at(q[0] + o[0], q[1] + o[1], q[2] + o[2]) - at(q[0] - o[0], q[1] - o[1], q[2] - o[2]); });
      const l = Math.hypot(...g) || 1;
      return g.map((v) => v / l);
    };
    const press = (q, gap) => { const d = at(...q) - gap; if (d < 0 || gap < 0.004) { const g = slopeAt(q); return q.map((v, k) => v - g[k] * d); } return q; };
    p = press(press(p, 0.001), 0.001);
    const steps = 5, len = lerp(0.03, 0.2, length) * lerp(0.6, 1.3, random()), w = lerp(0.0016, 0.0042, random());
    const comb = [Math.sin(a) * 0.55 + (random() - 0.5) * 0.7, -0.9, Math.cos(a) * 0.4 - 0.45 + (random() - 0.5) * 0.5];
    const dark = lerp(0.45, 1, random());
    const base = positions.length / 3;
    for (let i = 0; i <= steps; i++) {
      const g = slopeAt(p), near = smooth(0.03, 0.0, at(...p));
      const f = comb.map((v, k) => v * lerp(0.35, 1, near) + (k === 1 ? -0.8 : 0) * (1 - near));
      const into = f[0] * g[0] + f[1] * g[1] + f[2] * g[2];
      const dir = f.map((v, k) => v - g[k] * into * near), l = Math.hypot(...dir) || 1;
      const side = [dir[1] * g[2] - dir[2] * g[1], dir[2] * g[0] - dir[0] * g[2], dir[0] * g[1] - dir[1] * g[0]].map((v) => v / l);
      const width = w * (1 - (i / steps) ** 2 * 0.85);
      for (const s of [-1, 1]) {
        positions.push(...p.map((v, k) => (v + side[k] * s * width) * H));
        normals.push(...g);
        colors.push(...shade([1, 1, 1], dark * lerp(0.55, 1, i / steps)));
      }
      if (i < steps) {
        const q = base + i * 2;
        index.push(q, q + 1, q + 2, q + 2, q + 1, q + 3);
        p = press(p.map((v, k) => v + (dir[k] / l) * (len / steps)), 0.0035 + 0.003 * random());
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return g;
}
