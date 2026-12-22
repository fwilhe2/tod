// The detours: what the signs say, and the sets behind them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './helpers/game.js'; // a canvas to paint on
import { PLACES, KINDS, FIGHTS, detour } from '../../src/levels.js';
import { createRoute, dailyFights } from '../../src/modes.js';
import { LANG_ORDER, TYPEABLE } from '../../src/words.js';
import { buildPlace } from '../../src/places.js';

test('signs can be typed, and told apart by their first letter', () => {
  for (const lang of LANG_ORDER) {
    const words = Object.values(PLACES).map((p) => p[lang].word);
    for (const w of words) assert.ok([...w].every((c) => TYPEABLE.test(c)), w);
    assert.equal(new Set(words.map((w) => w[0])).size, words.length, words.join());
    for (const p of Object.values(PLACES)) assert.ok(p[lang].sub && p[lang].tip && p[lang].gain);
  }
});

test('a detour changes the company, not the length of the fight', () => {
  for (const place of Object.keys(PLACES)) for (const f of FIGHTS.filter((o) => o.type === 'area')) {
    const d = detour(f, place);
    assert.equal(d.count, f.count);
    assert.ok(Math.abs(Object.values(d.mix).reduce((a, b) => a + b) - 1) < 1e-9);
    assert.ok(Object.keys(d.mix).every((k) => KINDS[k]));
    assert.equal(d.blackout, false);
  }
});

test('a run sees every place before it sees one twice', () => {
  const r = createRoute('campaign'), seen = [];
  for (let i = 0; i < FIGHTS.length; i++) {
    const places = r.turnings(i);
    assert.equal(!!places, FIGHTS[i].area === 1);
    if (!places) continue;
    assert.equal(new Set(places).size, 2);
    r.choose(i, places[0]);
    seen.push(places[0]);
    assert.equal(r.fight(i).place, places[0]);
    assert.equal(r.turnings(i), null, 'asked only once');
  }
  assert.deepEqual([...seen].sort(), Object.keys(PLACES).sort());
  assert.equal(createRoute('campaign').turnings(FIGHTS.length), null, 'nothing past the end');
});

test('the daily run takes the same turning for everybody', () => {
  const places = new Set();
  for (let d = 1; d <= 28; d++) {
    const day = `2027-02-${d}`, [, fight] = dailyFights(day), r = createRoute('daily', { day });
    assert.ok(PLACES[fight.place]);
    assert.equal(r.fight(1).place, fight.place);
    assert.equal(r.turnings(1), null);
    places.add(fight.place);
  }
  assert.equal(places.size, 3);
});

test('every set can be built, has its entrances, and leaves the way free', () => {
  const Z = -78;
  for (const [place, { half }] of Object.entries(PLACES)) {
    let floors = 0;
    const set = buildPlace(place, Z, (params) => { floors++; return new THREE.MeshStandardMaterial(params); }, null);
    assert.equal(floors, 1);
    const { doors, balconies, graves } = set.ways;
    assert.ok(doors.length + balconies.length + graves.length > 0, place);
    for (const w of [...doors, ...balconies, ...graves]) assert.ok(w.z < Z && w.z > Z - 40 && Math.abs(w.x) <= set.half);
    // nothing stands where they come walking, up to the height of a head
    const v = new THREE.Vector3();
    let triangles = 0;
    set.group.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const p = o.geometry.attributes.position;
      triangles += (o.geometry.index?.count ?? p.count) / 3;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        if (Math.abs(v.x) < half - 0.6 && v.y > 0.45 && v.y < 1.9 && v.z < Z && v.z > Z - 36) assert.fail(`${place}: something in the way at ${v.toArray().map((n) => n.toFixed(1))}`);
      }
    });
    assert.ok(triangles < 60000, `${place}: ${triangles} triangles`);
    for (let i = 0; i < 30; i++) set.update(i / 30, 1 / 30, Z, false);
    set.dispose();
  }
});
