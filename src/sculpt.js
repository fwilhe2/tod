// Digital clay. A Sculpt is a list of simple volumes that melt into each other
// (a signed distance field); surface() wraps a mesh around the result. Bodies
// made this way have one continuous skin instead of a pile of primitives.

const CONE = 0, BALL = 1;

export class Sculpt {
  constructor() {
    this.ops = [];
    this.warps = []; // (x, y, z, d) => d, applied last: folds, ribs, lumps
  }

  // a limb: a tapered capsule from a (radius ra) to b (radius rb)
  // k is how far it melts into what is already there, in metres
  cone(a, b, ra, rb = ra, k = 0.03) { return this.push(CONE, 1, k, a, b, ra, rb); }

  // an ellipsoid; r is a radius or [x, y, z], rot an optional [x, y, z] rotation
  ball(c, r, k = 0.03, rot = null) { return this.push(BALL, 1, k, c, r, rot); }

  // the same shapes, scooped out instead of added
  carveCone(a, b, ra, rb = ra, k = 0.01) { return this.push(CONE, -1, k, a, b, ra, rb); }
  carve(c, r, k = 0.01, rot = null) { return this.push(BALL, -1, k, c, r, rot); }

  warp(fn) { this.warps.push(fn); return this; }

  push(type, sign, k, ...args) {
    const op = { type, sign, k: Math.max(k, 1e-5) };
    if (type === CONE) {
      const [a, b, ra, rb] = args;
      const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
      Object.assign(op, { ax: a[0], ay: a[1], az: a[2], bax, bay, baz, bb: Math.max(bax * bax + bay * bay + baz * baz, 1e-9), ra, dr: rb - ra });
      op.cx = a[0] + bax / 2; op.cy = a[1] + bay / 2; op.cz = a[2] + baz / 2;
      op.reach = Math.sqrt(op.bb) / 2 + Math.max(ra, rb);
    } else {
      const [c, r, rot] = args;
      const [rx, ry, rz] = typeof r === 'number' ? [r, r, r] : r;
      Object.assign(op, { cx: c[0], cy: c[1], cz: c[2], rx, ry, rz, rot: rot && inverseRotation(rot) });
      op.reach = Math.max(rx, ry, rz);
    }
    this.ops.push(op);
    return this;
  }

  // signed distance to the surface: negative inside
  at(x, y, z) {
    let d = 1e3;
    for (const o of this.ops) {
      // far enough away to make no difference
      const ox = x - o.cx, oy = y - o.cy, oz = z - o.cz;
      const near = Math.sqrt(ox * ox + oy * oy + oz * oz) - o.reach;
      if (o.sign > 0 ? near > d + o.k : near > o.k - d) continue;
      let s;
      if (o.type === CONE) {
        const px = x - o.ax, py = y - o.ay, pz = z - o.az;
        let h = (px * o.bax + py * o.bay + pz * o.baz) / o.bb;
        h = h < 0 ? 0 : h > 1 ? 1 : h;
        const qx = px - o.bax * h, qy = py - o.bay * h, qz = pz - o.baz * h;
        s = Math.sqrt(qx * qx + qy * qy + qz * qz) - (o.ra + o.dr * h);
      } else {
        let lx = ox, ly = oy, lz = oz;
        if (o.rot) {
          const m = o.rot;
          lx = m[0] * ox + m[1] * oy + m[2] * oz;
          ly = m[3] * ox + m[4] * oy + m[5] * oz;
          lz = m[6] * ox + m[7] * oy + m[8] * oz;
        }
        const ax = lx / o.rx, ay = ly / o.ry, az = lz / o.rz;
        const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
        const bx = ax / o.rx, by = ay / o.ry, bz = az / o.rz;
        const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
        s = k1 < 1e-6 ? -Math.min(o.rx, o.ry, o.rz) : k0 * (k0 - 1) / k1;
      }
      if (o.sign > 0) {
        const h = Math.max(o.k - Math.abs(d - s), 0) / o.k;
        d = Math.min(d, s) - h * h * o.k * 0.25;
      } else {
        const h = Math.max(o.k - Math.abs(d + s), 0) / o.k;
        d = Math.max(d, -s) + h * h * o.k * 0.25;
      }
    }
    for (const w of this.warps) d = w(x, y, z, d);
    return d;
  }
}

// rows of the inverse of an XYZ Euler rotation
function inverseRotation([x, y, z]) {
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  return [
    c * e, a * f + b * e * d, b * f - a * e * d,
    -c * f, a * e - b * f * d, b * e + a * f * d,
    d, -b * c, a * c,
  ];
}

const BLOCK = 4; // cells per side of the blocks that empty space is skipped in

// Mesh where field(x, y, z) crosses zero inside box { min, max }, one vertex
// per surface cell (naive surface nets). Returns plain arrays with outward
// normals and counter-clockwise triangles.
export function surface(field, { min, max }, cell) {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / cell / BLOCK) * BLOCK);
  const sx = n[0] + 1, sy = n[1] + 1, sz = n[2] + 1;
  const grid = new Float32Array(sx * sy * sz);
  const slab = sx * sy;

  // sample only blocks that the surface can pass through
  const halfBlock = (BLOCK * cell) / 2;
  const skip = halfBlock * Math.sqrt(3) * 1.6; // the field is only roughly a distance
  for (let bz = 0; bz < sz; bz += BLOCK) for (let by = 0; by < sy; by += BLOCK) for (let bx = 0; bx < sx; bx += BLOCK) {
    const mid = field(min[0] + bx * cell + halfBlock, min[1] + by * cell + halfBlock, min[2] + bz * cell + halfBlock);
    const empty = Math.abs(mid) > skip;
    for (let z = bz; z < Math.min(bz + BLOCK, sz); z++) for (let y = by; y < Math.min(by + BLOCK, sy); y++) {
      let i = bx + y * sx + z * slab;
      for (let x = bx; x < Math.min(bx + BLOCK, sx); x++, i++) {
        grid[i] = empty ? mid : field(min[0] + x * cell, min[1] + y * cell, min[2] + z * cell);
      }
    }
  }

  const position = [], normal = [], index = [];
  const vertexOf = new Int32Array(grid.length).fill(-1);
  const corner = new Float64Array(8);
  const e = cell * 0.25;
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
    const i = x + y * sx + z * slab;
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      corner[c] = grid[i + (c & 1) + ((c >> 1) & 1) * sx + (c >> 2) * slab];
      if (corner[c] < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    // average the crossings on the cell's twelve edges
    let px = 0, py = 0, pz = 0, hits = 0;
    for (let c = 0; c < 8; c++) for (let axis = 1; axis < 8; axis <<= 1) {
      if (c & axis) continue;
      const a = corner[c], b = corner[c | axis];
      if ((a < 0) === (b < 0)) continue;
      const t = a / (a - b);
      px += (c & 1) + (axis === 1 ? t : 0);
      py += ((c >> 1) & 1) + (axis === 2 ? t : 0);
      pz += (c >> 2) + (axis === 4 ? t : 0);
      hits++;
    }
    let wx = min[0] + (x + px / hits) * cell, wy = min[1] + (y + py / hits) * cell, wz = min[2] + (z + pz / hits) * cell;
    // the slope, from the corners of a small tetrahedron
    const p = field(wx + e, wy - e, wz - e), q = field(wx - e, wy - e, wz + e);
    const r = field(wx - e, wy + e, wz - e), s = field(wx + e, wy + e, wz + e);
    let nx = p - q - r + s, ny = r - p - q + s, nz = q - p - r + s;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    // averaging rounds off detail: pull the vertex back onto the surface
    const off = Math.max(-cell / 2, Math.min(cell / 2, field(wx, wy, wz)));
    wx -= nx * off; wy -= ny * off; wz -= nz * off;
    vertexOf[i] = position.length / 3;
    position.push(wx, wy, wz);
    normal.push(nx, ny, nz);
  }

  // every grid edge the surface crosses joins the four cells around it
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return; // leaves the box
    const far = (p, q) => (position[p * 3] - position[q * 3]) ** 2 + (position[p * 3 + 1] - position[q * 3 + 1]) ** 2 + (position[p * 3 + 2] - position[q * 3 + 2]) ** 2;
    const tris = far(a, c) < far(b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    for (let t = 0; t < 6; t += 3) index.push(tris[t], tris[t + (flip ? 2 : 1)], tris[t + (flip ? 1 : 2)]);
  };
  for (let z = 1; z < n[2]; z++) for (let y = 1; y < n[1]; y++) for (let x = 1; x < n[0]; x++) {
    const i = x + y * sx + z * slab;
    const here = grid[i] < 0;
    if (here !== grid[i + 1] < 0) quad(vertexOf[i - sx - slab], vertexOf[i - slab], vertexOf[i], vertexOf[i - sx], !here);
    if (here !== grid[i + sx] < 0) quad(vertexOf[i - 1 - slab], vertexOf[i - 1], vertexOf[i], vertexOf[i - slab], !here);
    if (here !== grid[i + slab] < 0) quad(vertexOf[i - 1 - sx], vertexOf[i - sx], vertexOf[i], vertexOf[i - 1], !here);
  }
  return { position, normal, index };
}

// How open the sky is above a point of the surface: 1 in the open, towards 0
// in creases, sockets and armpits. Baked into vertex colours. Looks for
// neighbouring surfaces up to `reach` away.
export function openness(field, x, y, z, nx, ny, nz, reach = 0.1) {
  let shut = 0;
  for (let i = 1; i <= 4; i++) {
    const h = reach * (i / 4) ** 1.5;
    shut += Math.max(0, 1 - Math.max(0, field(x + nx * h, y + ny * h, z + nz * h)) / h);
  }
  return 1 - shut / 4;
}

// smooth, repeatable 3D noise in -1..1 for lumps and folds
export function lumps(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = x - xi, v = y - yi, w = z - zi;
  const fu = u * u * (3 - 2 * u), fv = v * v * (3 - 2 * v), fw = w * w * (3 - 2 * w);
  const at = (a, b, c) => {
    let h = Math.imul(xi + a, 374761393) ^ Math.imul(yi + b, 668265263) ^ Math.imul(zi + c, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) & 0xffff) / 32767.5 - 1;
  };
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), fu), mix(at(0, 1, 0), at(1, 1, 0), fu), fv),
    mix(mix(at(0, 0, 1), at(1, 0, 1), fu), mix(at(0, 1, 1), at(1, 1, 1), fu), fv), fw,
  );
}
