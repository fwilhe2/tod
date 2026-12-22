import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sculpt, surface, openness, lumps } from '../../src/sculpt.js';

const BOX = { min: [-0.6, -0.6, -0.6], max: [0.6, 0.6, 0.6] };
const wrap = (s, cell = 0.05, box = BOX) => surface((x, y, z) => s.at(x, y, z), box, cell);
const at = (list, i) => list.slice(i * 3, i * 3 + 3);

// each edge of a watertight mesh is used once in either direction
function openEdges({ index }) {
  const seen = new Map();
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = index[t + k], b = index[t + (k + 1) % 3];
    const key = a < b ? `${a} ${b}` : `${b} ${a}`;
    seen.set(key, (seen.get(key) ?? 0) + (a < b ? 1 : -1));
  }
  return [...seen.values()].filter((n) => n !== 0).length;
}

test('a ball becomes a closed round mesh facing outwards', () => {
  const m = wrap(new Sculpt().ball([0.05, 0, 0], 0.4));
  assert.ok(m.index.length > 300);
  assert.equal(openEdges(m), 0);
  for (let i = 0; i < m.position.length / 3; i++) {
    const p = at(m.position, i), n = at(m.normal, i);
    const out = [p[0] - 0.05, p[1], p[2]];
    assert.ok(Math.abs(Math.hypot(...out) - 0.4) < 0.004, 'on the surface');
    assert.ok((out[0] * n[0] + out[1] * n[1] + out[2] * n[2]) / 0.4 > 0.99, 'normal points out');
  }
  let volume = 0;
  for (let t = 0; t < m.index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(m.position, m.index[t + k]));
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  assert.ok(Math.abs(volume - 0.268) < 0.01, `triangles wind outwards, volume ${volume}`);
});

test('overlapping shapes melt into one piece without a crease', () => {
  const s = new Sculpt().cone([-0.3, 0, 0], [0, 0, 0], 0.12, 0.12).cone([0, 0, 0], [0, 0.35, 0], 0.12, 0.08, 0.1);
  const hard = new Sculpt().cone([-0.3, 0, 0], [0, 0, 0], 0.12, 0.12).cone([0, 0, 0], [0, 0.35, 0], 0.12, 0.08, 0);
  assert.equal(openEdges(wrap(s, 0.04)), 0);
  assert.ok(s.at(-0.14, 0.14, 0) < hard.at(-0.14, 0.14, 0) - 0.01, 'the inner corner fills up');
});

test('carving scoops a hole that is darker than the open skin', () => {
  const s = new Sculpt().ball([0, 0, 0], 0.4).carveCone([0, 0, 0.5], [0, 0, 0.25], 0.06);
  assert.ok(s.at(0, 0, 0.35) > 0);
  assert.equal(openEdges(wrap(s, 0.03)), 0);
  const f = (x, y, z) => s.at(x, y, z);
  assert.ok(openness(f, 0, 0, 0.19, 0, 0, 1, 0.25) < openness(f, 0, 0.4, 0, 0, 1, 0, 0.25) - 0.2);
});

test('skipping empty space does not lose thin parts', () => {
  const s = new Sculpt().cone([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], 0.03, 0.03);
  const m = wrap(s, 0.02);
  assert.equal(openEdges(m), 0);
  const xs = m.position.filter((_, i) => i % 3 === 0);
  assert.ok(Math.min(...xs) < -0.5 && Math.max(...xs) > 0.5);
});

test('lumps are repeatable, bounded and continuous', () => {
  let max = 0;
  for (let i = 0; i < 2000; i++) {
    const x = i * 0.137 - 100, v = lumps(x, x * 0.7, -x);
    assert.equal(v, lumps(x, x * 0.7, -x));
    assert.ok(Math.abs(v - lumps(x + 1e-4, x * 0.7, -x)) < 1e-2);
    max = Math.max(max, Math.abs(v));
  }
  assert.ok(max > 0.4 && max <= 1);
});
