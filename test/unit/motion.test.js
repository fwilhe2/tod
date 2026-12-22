import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/game.js';
import * as THREE from 'three';
import { seededRandom } from '../../src/rng.js';

const { Zombie } = await import('../../src/zombie.js');
Math.random = seededRandom('the same dead every night'); // no two ghouls are alike, but every run is

const DT = 1 / 60, DEG = 180 / Math.PI;
const CAMERA = new THREE.Vector3(0, 1.6, 0);
const KINDS = ['walker', 'runner', 'brute', 'bloater', 'crawler', 'screamer', 'ghost', 'riot'];
const PACE = { walker: 0.9, runner: 1.8, brute: 0.55, bloater: 0.7, crawler: 0.7, screamer: 0.8, ghost: 0.7, riot: 0.8 };
const ghoul = (kind, z = -30, opts = {}) => new Zombie('', 0, z, PACE[kind] ?? 0, { kind, ...opts });

// step a ghoul and report the furthest any joint turned in one frame
function follow(z, frames, each = () => {}) {
  let worst = 0, where = '', last = null;
  for (let i = 0; i < frames && !z.dead; i++) {
    each(z.update(DT, CAMERA), i);
    const now = Object.entries(z.corpse.bones).filter(([name]) => z.corpse.has(name)).map(([name, b]) => [name, b.quaternion.clone()]);
    if (last) now.forEach(([name, q], k) => {
      const turned = last[k] && last[k][0] === name ? last[k][1].angleTo(q) * DEG : 0;
      if (turned > worst) { worst = turned; where = `${name} while ${z.state}`; }
    });
    last = now;
  }
  return { worst, where };
}

for (const kind of KINDS) {
  test(`${kind}: no joint ever jumps, from the first step to the last`, () => {
    const z = ghoul(kind, -9);
    let strikes = 0;
    const alive = follow(z, 60 * (kind === 'screamer' ? 28 : 16), (event, i) => {
      if (event === 'strike') { strikes++; z.knockback(); }
      if (i > 60 && i < 180 && i % 8 === 0) z.hit();
    });
    assert.ok(strikes >= 1, 'it got close enough to strike');
    assert.ok(alive.worst < 12, `${alive.worst.toFixed(1)}° in one frame, ${alive.where}`);
    z.die();
    const dying = follow(z, 60 * 3);
    assert.ok(z.dead);
    assert.ok(dying.worst < 12, `${dying.worst.toFixed(1)}° in one frame, ${dying.where}`);
  });
}

test('a ghoul that loses a leg goes down smoothly and crawls on', () => {
  const at = new THREE.Vector3(), before = new THREE.Vector3();
  for (const kind of ['walker', 'runner', 'brute']) for (let n = 0; n < 6; n++) {
    const z = ghoul(kind, -14);
    follow(z, 60 + n * 7);
    assert.ok(z.topple());
    let jump = 0, start = true;
    const fall = follow(z, 60 * 4, () => {
      z.group.updateMatrixWorld(true);
      z.headWorldPos(at);
      if (!start) jump = Math.max(jump, at.distanceTo(before));
      start = false;
      before.copy(at);
    });
    assert.ok(fall.worst < 12, `${kind}: ${fall.worst.toFixed(1)}° in one frame, ${fall.where}`);
    assert.ok(jump / z.scale < 0.11, `${kind}: the head jumped ${(jump * 100).toFixed(0)} cm`);
    assert.ok(z.crawl && z.state === 'walk');
    assert.ok(at.y < 1.1 * z.scale, `${kind}: the head is still at ${at.y.toFixed(2)}`);
    assert.equal(z.topple(), null);
    const from = z.group.position.z;
    follow(z, 60 * 2);
    assert.ok(z.group.position.z > from + 0.3, `${kind} stays where it fell`);
  }
});

test('doors, windows, balconies and shoulders are taken smoothly', () => {
  const ways = {
    door: (z) => z.beginEnter({ x: -12.4, z: -20 }),
    window: (z) => z.beginDrop({ x: -12.4, y: 3.9, z: -20 }, true),
    balcony: (z) => z.beginDrop({ x: -12.4, y: 6.14, z: -20 }, false),
    shoulders: (z) => z.vault(1.2),
  };
  for (const [name, go] of Object.entries(ways)) for (const kind of ['walker', 'runner']) for (let n = 0; n < 4; n++) {
    const z = ghoul(kind, name === 'shoulders' ? -40 : -20);
    if (name === 'shoulders') follow(z, 50 + n * 9);
    go(z);
    const events = [];
    let lowest = 9;
    const { worst, where } = follow(z, 60 * 9, (event) => {
      if (event) events.push(event);
      if (z.state === 'walk') lowest = Math.min(lowest, 0);
      z.group.updateMatrixWorld(true);
      lowest = Math.min(lowest, z.corpse.bones.body.getWorldPosition(new THREE.Vector3()).y);
    });
    assert.ok(worst < 12, `${name}, ${kind}: ${worst.toFixed(1)}° in one frame, ${where}`);
    assert.equal(z.state, 'walk', name);
    assert.ok(z.label.visible);
    assert.equal(z.group.position.y, 0);
    assert.ok(z.group.position.x > -12, `${name}: out on the street`);
    assert.ok(lowest > -0.05, `${name}: sank to ${lowest.toFixed(2)}`);
    assert.deepEqual(events.filter((e) => e !== 'bang'), { door: ['burst'], window: ['smash', 'thud'], balcony: ['thud'], shoulders: [] }[name]);
  }
});

test('the living run smoothly, and get up again as something else', () => {
  for (let n = 0; n < 4; n++) {
    const z = ghoul('survivor', -30);
    z.speed = z.pace = 2.5;
    z.flee(-1.5);
    let swing = 0, last = null;
    const run = follow(z, 60 * 4, () => {
      const q = z.corpse.bones.shoulder0.quaternion.clone();
      if (last && z.stateT > 1) swing = Math.max(swing, q.angleTo(last) * DEG / DT);
      last = q;
    });
    assert.ok(run.worst < 12, `${run.worst.toFixed(1)}° in one frame, ${run.where}`);
    assert.ok(swing < 260, `arms at ${swing.toFixed(0)}° per second`);
    const alive = z.corpse.flesh.color.clone();
    z.caught();
    const { worst, where } = follow(z, 60 * 6);
    assert.ok(worst < 12, `${worst.toFixed(1)}° in one frame, ${where}`);
    assert.equal(z.state, 'walk');
    assert.ok(!z.isSurvivor && z.label.visible && !z.corpse.flesh.color.equals(alive));
  }
});

test('shot on the balcony, it still comes down', () => {
  const z = ghoul('walker');
  z.beginDrop({ x: -12.4, y: 6.14, z: -20 }, false);
  follow(z, 40);
  z.die();
  let thuds = 0;
  const { worst, where } = follow(z, 60 * 3, (event) => { if (event === 'thud') thuds++; });
  assert.ok(worst < 12, `${worst.toFixed(1)}° in one frame, ${where}`);
  assert.equal(thuds, 1);
  assert.equal(z.group.position.y, 0);
  assert.ok(z.group.position.x > -11.6, 'over the parapet');
});

test('taking hold and being shoved off are smooth too', () => {
  for (const kind of ['walker', 'runner', 'brute']) {
    const z = ghoul(kind, -5);
    let held = 0;
    const { worst, where } = follow(z, 60 * 12, (event) => {
      if (event === 'strike') {
        z.clutch = { face: CAMERA.clone().add(new THREE.Vector3(0, 0, -0.55)), hands: [-0.3, 0.3].map((x) => new THREE.Vector3(x, 1.3, -0.35)), snap: 0 };
        z.setState('grab');
      }
      if (z.state === 'grab') {
        held++;
        z.clutch.snap = Math.max(0, Math.sin(held / 10));
        if (z.stateT > 1.5) z.knockback(2);
      }
    });
    assert.ok(held > 60, `${kind} never took hold`);
    assert.ok(worst < 12, `${kind}: ${worst.toFixed(1)}° in one frame, ${where}`);
  }
});

test('arms are carried, not waved', () => {
  for (const kind of ['walker', 'runner', 'brute']) for (let n = 0; n < 4; n++) {
    const z = ghoul(kind);
    follow(z, 60);
    let fastest = 0, last = null;
    follow(z, 60 * 6, () => {
      const now = [0, 1].map((i) => z.corpse.bones[`shoulder${i}`].quaternion.clone());
      if (last) now.forEach((q, i) => { fastest = Math.max(fastest, q.angleTo(last[i]) * DEG / DT); });
      last = now;
    });
    assert.ok(fastest < 60, `${kind}: ${fastest.toFixed(0)}° per second`);
  }
});

test('planted feet stay where they are', () => {
  for (const kind of ['walker', 'runner', 'brute']) {
    const z = ghoul(kind);
    follow(z, 60);
    let last = null, slid = 0, frames = 0;
    follow(z, 60 * 8, () => {
      z.group.updateMatrixWorld(true);
      const now = z.motion.feet.map((f) => ({ flat: f.u === 1 && Math.abs(f.pitch) < 0.02, at: z.corpse.bones[`foot${f.i}`].getWorldPosition(new THREE.Vector3()) }));
      if (last) now.forEach((f, i) => { if (f.flat && last[i].flat) { slid += f.at.distanceTo(last[i].at) / DT; frames++; } });
      last = now;
    });
    assert.ok(frames > 50, 'feet do touch the ground');
    const share = slid / frames / PACE[kind];
    assert.ok(share < 0.1, `${kind} slides at ${(100 * share).toFixed(0)}% of its pace`);
  }
});

test('a lurching ghoul is as fast on average as the wave wants it to be', () => {
  for (const [kind, share] of [['walker', 1.04], ['runner', 1.04], ['crawler', 0.92]]) {
    const z = ghoul(kind, -60);
    follow(z, 60 * 20);
    const pace = (z.group.position.z + 60) / 20 / (PACE[kind] * share);
    assert.ok(Math.abs(pace - 1) < 0.06, `${kind}: ${pace.toFixed(2)}`);
  }
});

test('corpses end up on the ground, not in it', () => {
  for (const kind of KINDS.filter((k) => k !== 'ghost')) for (let n = 0; n < 8; n++) {
    const z = ghoul(kind);
    follow(z, 40);
    z.decapitate();
    z.die();
    follow(z, 95);
    z.group.updateMatrixWorld(true);
    const at = new THREE.Vector3();
    for (const bone of ['body', 'chest', 'neck']) {
      const y = z.corpse.bones[bone].getWorldPosition(at).y;
      assert.ok(y > 0 && y < 0.55 * z.scale, `${kind} ${z.motion.fall}: ${bone} at ${y.toFixed(2)}`);
    }
    for (const bone of ['elbow0', 'elbow1', 'hand0', 'hand1', ...(z.crawl ? [] : ['knee0', 'knee1'])]) {
      const y = z.corpse.bones[bone].getWorldPosition(at).y / z.scale;
      assert.ok(y > -0.03, `${kind} ${z.motion.fall}: ${bone} ${(-y * 100).toFixed(0)} cm below the street`);
    }
  }
});

test('limbs come off once, as a piece of the body, and leave a stump', () => {
  const z = ghoul('walker');
  follow(z, 30);
  const seen = [];
  for (let part; (part = z.shed());) {
    assert.ok(part.isGroup && part.parent);
    let triangles = 0;
    part.traverse((o) => { if (o.isSkinnedMesh) triangles += o.geometry.index.count / 3; });
    assert.ok(triangles > 50, `${part.name} has ${triangles} triangles`);
    seen.push(part.name);
    part.removeFromParent();
  }
  assert.equal(new Set(seen).size, seen.length);
  assert.ok(seen.includes('jaw') && seen.some((n) => n.startsWith('elbow')));
  assert.ok(!z.headless);
  assert.ok(z.decapitate());
  assert.ok(z.headless);
  assert.equal(z.decapitate(), null);
});

test('a body never leaves the sphere it is culled by', () => {
  const at = new THREE.Vector3();
  for (const kind of KINDS) for (let n = 0; n < 3; n++) {
    const z = ghoul(kind, -8);
    const sphere = z.corpse.layers[0].mesh.boundingSphere;
    const check = () => {
      z.group.updateMatrixWorld(true);
      for (const bone of Object.values(z.corpse.bones)) {
        z.corpse.root.worldToLocal(bone.getWorldPosition(at));
        assert.ok(at.distanceTo(sphere.center) < sphere.radius - 0.12, `${kind} ${bone.name} while ${z.state}`);
      }
    };
    follow(z, 60 * 8, (event) => { if (event === 'strike') z.knockback(); check(); });
    z.die();
    follow(z, 110, check);
  }
});
