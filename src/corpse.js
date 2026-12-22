// Puts a body together: geometry shared by every ghoul of the same build, and
// a skeleton, wounds and rags of its own. Also takes it apart again.
import * as THREE from 'three';
import { skinMaps, clothMaps, tex } from './textures.js';
import { Sculpt, surface, lumps } from './sculpt.js';
import { BONES, BONE_ID, BUILDS, FACES, jointsOf, createBones, sculptBody, headField, buildBody, buildHead, buildHard, buildEyes, lerp, smooth, shade } from './anatomy.js';
import { buildShirt, buildTrousers, buildShoes, buildTie, buildHair, shirtField, drape } from './wardrobe.js';
import { fleshMaterial, clothMaterial, rimmed, WOUNDS } from './surfaces.js';

const maps = ({ albedo, normal }) => ({ map: tex(albedo, { srgb: true }), normalMap: tex(normal) });
const SKIN_TEX = maps(skinMaps()), CLOTH_TEX = maps(clothMaps());

// which faces go with which body
export const FACES_OF = { normal: [0, 1, 2], gaunt: [1, 2], bloated: [0, 2], bloater: [2], brute: [0] };
const HAIRCUTS = [{ length: 0.35, bald: 0.25 }, { length: 0.95, bald: 0.45 }];

const made = new Map();
function once(key, make) {
  if (!made.has(key)) made.set(key, make());
  return made.get(key);
}

function frameOf(build) {
  return once(`${build} frame`, () => {
    const b = BUILDS[build], J = jointsOf(b), bones = createBones(J);
    bones.body.updateMatrixWorld(true);
    return { b, J, clay: sculptBody(b, J), inverses: BONES.map(([name]) => bones[name].matrixWorld.clone().invert()) };
  });
}

const PARTS = {
  body: ({ b, J, clay }) => buildBody(b, J, clay),
  head: ({ b, J, clay }, face) => buildHead(b, J, headField(b, J, clay, FACES[face])),
  hard: ({ b, J }, face) => buildHard(b, J, FACES[face]),
  eyes: ({ b, J }, face) => buildEyes(b, J, FACES[face]),
  hair: ({ b, J, clay }, face, cut) => buildHair(b, J, headField(b, J, clay, FACES[face]).at, HAIRCUTS[cut]),
  shirt: ({ b, J, clay }) => buildShirt(b, J, clay),
  vest: ({ b, J, clay }) => buildShirt(b, J, clay, { kind: 'vest' }),
  crop: ({ b, J, clay }) => buildShirt(b, J, clay, { length: -0.16 }),
  coat: ({ b, J, clay }) => buildShirt(b, J, clay, { length: 0.12 }),
  trousers: ({ b, J, clay }) => buildTrousers(b, J, clay),
  shoes: ({ b, J }) => buildShoes(b, J),
  tie: ({ b, J, clay }) => buildTie(b, J, clay),
};
const partKey = (build, part, ...more) => [build, part, ...more].join(' ');
const partOf = (build, part, ...more) => once(partKey(build, part, ...more), () => PARTS[part](frameOf(build), ...more));

// Sculpting takes a while. Everything an ordinary night needs, in small steps,
// to be done while the title is up; what is missing is made when it's needed.
export function chores() {
  const list = [];
  for (const build of Object.keys(BUILDS)) {
    list.push(() => frameOf(build));
    for (const part of ['body', build === 'brute' ? 'vest' : build === 'bloater' ? 'crop' : 'shirt', 'trousers', 'shoes', 'tie']) list.push(() => partOf(build, part));
    for (const face of FACES_OF[build]) {
      for (const part of ['head', 'hard', 'eyes']) list.push(() => partOf(build, part, face));
      if (build !== 'brute') HAIRCUTS.forEach((_, cut) => list.push(() => partOf(build, 'hair', face, cut)));
    }
  }
  return list;
}

// the triangles that belong to a set of bones, sharing the original's vertices
function cutOut(geometry, ids) {
  const { skinIndex, skinWeight } = geometry.attributes, src = geometry.index.array, index = [];
  const count = skinIndex.count, mine = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (ids.has(skinIndex.getComponent(i, k))) w += skinWeight.getComponent(i, k);
    mine[i] = w > 0.4 ? 1 : 0;
  }
  for (let t = 0; t < src.length; t += 3) if (mine[src[t]] && mine[src[t + 1]] && mine[src[t + 2]]) index.push(src[t], src[t + 1], src[t + 2]);
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) g.setAttribute(name, attribute);
  return g.setIndex(index);
}

// torn meat around a splintered bone, pointing down -y, radius about 1
const stumpGeometry = () => once('stump', () => {
  const s = new Sculpt().ball([0, 0, 0], [0.95, 0.5, 0.95], 0).cone([0.12, 0, 0.05], [0.16, -1.05, 0.1], 0.3, 0.2, 0.12).carve([0.18, -1.2, 0.1], 0.22, 0.05);
  s.warp((x, y, z, d) => d - 0.16 * lumps(x * 3.5, y * 3.5, z * 3.5));
  const m = surface((x, y, z) => s.at(x, y, z), { min: [-1.4, -1.6, -1.4], max: [1.4, 0.9, 1.4] }, 0.13);
  const color = [];
  for (let i = 0; i < m.position.length; i += 3) {
    const bone = smooth(-0.55, -0.75, m.position[i + 1]);
    const wet = 0.5 + 0.5 * lumps(m.position[i] * 5, m.position[i + 1] * 5, m.position[i + 2] * 5);
    color.push(lerp(0.1 + 0.07 * wet, 0.55, bone), lerp(0.008, 0.46, bone), lerp(0.007, 0.32, bone));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.normal, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g.setIndex(m.index);
});

const rand = (a, b) => a + Math.random() * (b - a);
const IDENTITY = new THREE.Matrix4();

export class Corpse {
  // look: { build, face, skin, shirt: { part, color, ...cloth options } | null,
  //   trousers, shoes: { color, cuts }, tie: color, hair: { color, cut }, rim, rimColor, wounds, bloody }
  // own(material) registers a material with whoever has to dispose of it
  constructor(look, own) {
    this.look = look;
    this.frame = frameOf(look.build);
    this.own = own;
    this.bones = createBones(this.frame.J);
    this.root = new THREE.Group();
    this.root.add(this.bones.body);
    this.skeleton = new THREE.Skeleton(BONES.map(([name]) => this.bones[name]), this.frame.inverses);
    this.skeletons = [this.skeleton];
    this.layers = [];
    this.gone = new Set();
    this.seed = new THREE.Vector3(rand(0, 90), rand(0, 90), rand(0, 90));
    this.wounds = { value: Array.from({ length: WOUNDS }, () => new THREE.Vector4(0, 0, 0, 0)) };
    this.nextWound = 0;
    for (const [height, across, size] of look.wounds ?? []) this.wound(height, across, size);

    const { build, face, rim = 0.2, rimColor = 0xffffff } = look;
    const shared = { rim, rimColor, seed: this.seed, wounds: this.wounds };
    this.flesh = own(fleshMaterial(look.skin, SKIN_TEX, { ...shared, bloody: look.bloody }));
    this.hard = own(rimmed(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32 }), rim * 0.4, rimColor));
    this.layer(partKey(build, 'body'), partOf(build, 'body'), this.flesh);
    this.layer(partKey(build, 'head', face), partOf(build, 'head', face), this.flesh);
    this.layer(partKey(build, 'hard', face), partOf(build, 'hard', face), this.hard, false);
    if (look.eyes) this.layer(partKey(build, 'eyes', face), partOf(build, 'eyes', face), look.eyes, false);
    for (const garment of [look.shirt, look.trousers, look.shoes, look.tie]) if (garment) this.wear(garment, shared);
    if (look.hair) {
      const mat = own(rimmed(new THREE.MeshStandardMaterial({ color: look.hair.color, vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }), 0.1, rimColor));
      this.strap('head', new THREE.Mesh(partOf(build, 'hair', face, look.hair.cut), mat));
    }
  }

  wear({ part, color, ...options }, shared) {
    const mat = this.own(clothMaterial(color, CLOTH_TEX, { ...shared, rim: shared.rim * 0.7, ...options }));
    this.layer(partKey(this.look.build, part), partOf(this.look.build, part), mat, part !== 'tie');
    return mat;
  }

  // a flat piece laid over the shirt; see drape()
  lay(name, material, shape, options) {
    const { b, J, clay } = this.frame, key = partKey(this.look.build, name);
    this.layer(key, once(key, () => drape(J, shirtField(b, J, clay), shape, options)), material, false);
  }

  clothMaterial(color, options = {}) {
    return this.own(clothMaterial(color, CLOTH_TEX, { rim: 0.14, rimColor: this.look.rimColor, seed: this.seed, holes: 0, ...options }));
  }

  layer(key, geometry, material, shadow = true) {
    const mesh = this.skinned(geometry, material, this.skeleton);
    mesh.castShadow = shadow;
    this.root.add(mesh);
    this.layers.push({ key, geometry, material, mesh });
  }

  skinned(geometry, material, skeleton) {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(skeleton, IDENTITY);
    mesh.frustumCulled = false; // the bones know where it is, the mesh does not
    return mesh;
  }

  // fix a rigid object to a bone
  strap(bone, object) {
    object.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.bones[bone].add(object);
    return object;
  }

  // the bind pose point on the front of the body, or of the shirt over it,
  // at a height above the ground and a distance from the middle
  front(height, across, clothed = false) {
    const { b, J, clay } = this.frame, y = height + J.up, field = clothed ? shirtField(b, J, clay) : clay;
    let z = 0.6;
    for (let i = 0; i < 60 && z > 0; i++) {
      const d = field(across, y, z);
      if (d < 0.003) break;
      z -= Math.max(d * 0.8, 0.003);
    }
    return [across, y, z];
  }

  // fix a rigid object to a bone at a point given in the bind pose
  strapAt(bone, object, [x, y, z]) {
    const at = this.frame.J[bone];
    object.position.set(x - at[0], y - at[1], z - at[2]);
    return this.strap(bone, object);
  }

  // open a wound in the front of the trunk
  wound(height, across, size) {
    const [x, y, z] = this.front(height, across);
    this.wounds.value[this.nextWound].set(x, y, z, size);
    // the first two are what it died of; bullets take turns with the rest
    this.nextWound = this.nextWound + 1 < WOUNDS ? this.nextWound + 1 : 2;
  }

  // a bullet hole, somewhere in the chest
  shoot() {
    if (this.nextWound < 2) this.nextWound = 2;
    this.wound(rand(1.08, 1.42), rand(-0.11, 0.11), rand(0.028, 0.05));
  }

  has(bone) { return !this.gone.has(bone); }

  // Take a bone and everything beyond it off the body. Returns it as a group
  // in the same place, still below the parent bone, for others to throw.
  sever(name, { size = 0.045, keep = true } = {}) {
    if (this.gone.has(name)) return null;
    const bone = this.bones[name], going = [];
    bone.traverse((o) => { if (o.isBone && !this.gone.has(o.name)) going.push(o.name); });
    for (const n of going) this.gone.add(n);

    let limb = null;
    if (keep) {
      limb = new THREE.Group();
      limb.name = name;
      limb.position.copy(bone.position);
      limb.quaternion.copy(bone.quaternion);
      bone.parent.add(limb);
      // rigid now: every bone of its skeleton is the same one
      const pivot = new THREE.Bone(), ids = new Set(going.map((n) => BONE_ID[n]));
      limb.add(pivot);
      const skeleton = new THREE.Skeleton(BONES.map(() => pivot), BONES.map(() => this.frame.inverses[BONE_ID[name]]));
      this.skeletons.push(skeleton);
      for (const { key, geometry, material, mesh } of this.layers) {
        const piece = once(`${key} / ${going.join()}`, () => cutOut(geometry, ids));
        if (!piece) continue;
        const part = this.skinned(piece, material, skeleton);
        part.castShadow = mesh.castShadow;
        limb.add(part);
      }
      // whatever was strapped to it comes along
      bone.updateWorldMatrix(true, true);
      limb.updateWorldMatrix(true, false);
      for (const n of going) for (const o of this.bones[n].children.filter((c) => !c.isBone)) limb.attach(o);
      if (size) limb.add(this.stump(size, true));
    }
    // the skin that is left closes over the joint
    if (size) {
      const cap = this.stump(size, false);
      cap.position.copy(bone.position);
      bone.parent.add(cap);
    }
    bone.scale.setScalar(0.001);
    return limb;
  }

  stump(size, flip) {
    const cap = new THREE.Mesh(stumpGeometry(), this.hard);
    cap.scale.setScalar(size);
    if (flip) cap.rotation.x = Math.PI;
    cap.rotation.y = rand(0, 6);
    return cap;
  }

  dispose() { for (const s of this.skeletons) s.dispose(); }
}
