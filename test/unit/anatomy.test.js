import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BONES, BUILDS, FACES, jointsOf, createBones, sculptBody, headField, buildBody, buildHead, buildHard, buildEyes } from '../../src/anatomy.js';

const names = BONES.map(([name]) => name);
const made = Object.fromEntries(Object.entries(BUILDS).map(([name, b]) => {
  const J = jointsOf(b), clay = sculptBody(b, J);
  return [name, { b, J, body: buildBody(b, J, clay), head: buildHead(b, J, headField(b, J, clay, FACES[0])) }];
}));

function* vertices(g) {
  const { position, skinIndex, skinWeight } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    const weights = {};
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k), name = names[skinIndex.getComponent(i, k)];
      weights[name] = (weights[name] ?? 0) + w;
    }
    yield { p: new THREE.Vector3().fromBufferAttribute(position, i), weights };
  }
}

for (const [name, { b, J, body, head }] of Object.entries(made)) {
  test(`${name}: bones land on the joints of the bind pose`, () => {
    const bones = createBones(J), at = new THREE.Vector3();
    for (const joint of names) {
      bones[joint].getWorldPosition(at);
      assert.ok(at.distanceTo(new THREE.Vector3(...J[joint])) < 1e-6, joint);
    }
    // straightened out, the feet are flat below the hips
    for (const joint of names) if (joint !== 'body') bones[joint].rotation.set(0, 0, 0);
    bones.body.updateMatrixWorld(true);
    for (const i of [0, 1]) {
      const hip = bones[`hip${i}`].getWorldPosition(new THREE.Vector3()), foot = bones[`foot${i}`].getWorldPosition(at);
      assert.ok(Math.abs(hip.x - foot.x) < 1e-6 && Math.abs(hip.y - foot.y - J.thigh - J.shin) < 1e-6);
    }
  });

  test(`${name}: stands on the ground and every vertex follows a bone`, () => {
    let low = 9, high = 0;
    for (const g of [body, head]) for (const { p, weights } of vertices(g)) {
      low = Math.min(low, p.y); high = Math.max(high, p.y);
      const sum = Object.values(weights).reduce((a, w) => a + w, 0);
      assert.ok(Math.abs(sum - 1) < 1e-5 && Object.values(weights).every((w) => w >= 0));
      if (p.y < 0.04) assert.ok(weights.foot0 > 0.9 || weights.foot1 > 0.9, 'soles are feet');
    }
    assert.ok(Math.abs(low) < 0.012, `soles at ${low}`);
    assert.ok(high > 1.7 && high < 2, `crown at ${high}`);
  });

  test(`${name}: light enough for a horde`, () => {
    assert.ok((body.index.count + head.index.count) / 3 < 32000);
    for (const g of [body, head]) for (const n of g.attributes.position.array) assert.ok(Number.isFinite(n));
    assert.ok(b.head > 0);
  });
}

test('teeth, eyeballs and irises sit in the head', () => {
  const { b, J } = made.normal;
  for (const face of FACES) for (const g of [buildHard(b, J, face), buildEyes(b, J, face)]) {
    for (const { p, weights } of vertices(g)) {
      assert.ok(weights.head === 1 || weights.jaw === 1);
      assert.ok(p.distanceTo(new THREE.Vector3(...J.head)) < 0.16);
    }
  }
});
