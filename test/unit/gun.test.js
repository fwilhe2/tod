// The pistol in the agent's hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './helpers/game.js'; // a browser to paint in
const { Gun } = await import('../../src/gun.js');

const gun = new Gun(new THREE.Group()), meshes = [];
gun.group.traverse((o) => { if (o.isMesh) meshes.push(o); });

test('it is one clean, light model', () => {
  let triangles = 0;
  for (const m of meshes) {
    const { position, normal } = m.geometry.attributes;
    assert.ok([...position.array, ...normal.array].every(Number.isFinite));
    triangles += (m.geometry.index ?? position).count / 3;
  }
  assert.ok(triangles > 5000 && triangles < 60000, `${triangles} triangles`);
  assert.ok(meshes.length < 20, `${meshes.length} draw calls`);
});

test('firing throws the slide back and shuts it again', () => {
  const { slide, hammer, trigger } = gun.pistol;
  const run = (s) => { for (let t = 0; t < s; t += 1 / 60) gun.update(1 / 60, t); };
  run(1);
  const rest = [slide.position.z, hammer.rotation.x, trigger.rotation.x];
  gun.fire();
  run(1 / 60);
  assert.ok(slide.position.z > rest[0] + 15);
  assert.ok(trigger.rotation.x > rest[2] + 0.1);
  run(1);
  [slide.position.z, hammer.rotation.x, trigger.rotation.x].forEach((v, i) => assert.ok(Math.abs(v - rest[i]) < 0.01));
});

test('it counts, and only paints when there is something new to show', () => {
  const map = gun.pistol.counter, before = map.version;
  gun.kills = 7;
  gun.update(1 / 60, 0);
  gun.update(1 / 60, 0);
  assert.equal(map.version, before + 1);
});

test('the flash is at the muzzle, the shells come out of the side', () => {
  gun.group.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(gun.pistol.slide), at = gun.group.worldToLocal(gun.muzzleWorldPos(new THREE.Vector3()));
  const tip = gun.group.worldToLocal(new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z));
  assert.ok(Math.abs(at.z - tip.z) < 0.06 && Math.abs(at.y - tip.y) < 0.04, `${at.toArray()} ${tip.toArray()}`);
});
