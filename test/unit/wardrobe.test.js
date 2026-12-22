import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILDS, FACES, jointsOf, sculptBody, headField } from '../../src/anatomy.js';
import { shirtField, buildShirt, buildTrousers, buildShoes, buildTie, buildHair } from '../../src/wardrobe.js';
import { surface } from '../../src/sculpt.js';

const fitted = Object.entries(BUILDS).map(([name, b]) => {
  const J = jointsOf(b);
  return { name, b, J, body: sculptBody(b, J) };
});

for (const { name, b, J, body } of fitted) {
  test(`${name}: the shirt covers the skin of the trunk`, () => {
    const shirt = shirtField(b, J, body);
    const wide = J.shoulder1[0], trunk = surface(body, { min: [-wide, J.up + 0.95, -0.2], max: [wide, J.up + 1.42, 0.5] }, 0.04);
    for (let i = 0; i < trunk.position.length; i += 3) {
      const [x, y, z] = trunk.position.slice(i, i + 3);
      assert.ok(shirt(x, y, z) < 0, `skin pokes out at ${[x, y, z].map((v) => v.toFixed(2))}`);
    }
  });

  test(`${name}: garments are light, follow the bones and know their hems`, () => {
    let triangles = 0;
    for (const g of [buildShirt(b, J, body), buildTrousers(b, J, body), buildShoes(b, J), buildTie(b, J, body)]) {
      const { position, hem, zone, skinWeight } = g.attributes;
      triangles += g.index.count / 3;
      for (const list of [position, hem, zone, skinWeight]) assert.ok(list.array.every(Number.isFinite));
      for (let i = 0; i < position.count; i++) {
        assert.ok(Math.abs(zone.getX(i) + zone.getY(i) + zone.getZ(i) - 1) < 1e-5, 'belongs to trunk, left or right');
        assert.ok(zone.getY(i) === 0 || position.getX(i) < 0.001);
        assert.ok(zone.getZ(i) === 0 || position.getX(i) > -0.001);
        assert.ok(Math.abs(skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i) - 1) < 1e-5);
      }
      assert.ok(hem.array.some((h) => h > 0.12), 'something is left of a frayed garment');
    }
    assert.ok(triangles < 25000, `${triangles} triangles`);
  });
}

test('hair grows out of the scalp, not through the skull or over the eyes', () => {
  const { b, J, body } = fitted[0];
  const skull = headField(b, J, body, FACES[0]).at;
  const hair = buildHair(b, J, skull, { length: 1, bald: 0 }).attributes.position;
  assert.ok(hair.count > 500);
  let deep = 0;
  for (let i = 0; i < hair.count; i++) {
    if (skull(hair.getX(i) + J.head[0], hair.getY(i) + J.head[1], hair.getZ(i) + J.head[2]) < -0.006) deep++;
  }
  assert.ok(deep / hair.count < 0.05, `${deep} of ${hair.count} strands points buried`);
});
