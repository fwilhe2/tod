// What a corpse is made of: a skeleton, and one continuous skin sculpted
// around it. Everything here is in the bind pose, in metres: soles at y = 0,
// facing +z, arms held a little away from the sides. Built once per body type
// and shared by every ghoul of that type.
import * as THREE from 'three';
import { Sculpt, surface, openness, lumps } from './sculpt.js';

export const BONES = [
  ['body', null], ['spine', 'body'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'], ['jaw', 'head'],
  ...[0, 1].flatMap((i) => [
    [`shoulder${i}`, 'chest'], [`elbow${i}`, `shoulder${i}`], [`hand${i}`, `elbow${i}`], [`fingers${i}`, `hand${i}`],
    [`hip${i}`, 'body'], [`knee${i}`, `hip${i}`], [`foot${i}`, `knee${i}`],
  ]),
];
export const BONE_ID = Object.fromEntries(BONES.map(([name], i) => [name, i]));

export const ARM_OUT = 0.7;    // bind pose: arms away from the sides, legs apart (radians)
const LEG_OUT = 0.08;
export const JAW_OPEN = 0.32;

// Body types. Lengths and girths are relative to an ordinary dead adult.
const NORMAL = {
  shoulders: 1, chest: 1, waist: 1, hips: 1, arms: 1, legs: 1, armLength: 1, legLength: 1,
  belly: 0, bellyOut: 0, ribs: 0.3, neck: 1, head: 1,
};
export const BUILDS = {
  alive: { ...NORMAL, shoulders: 0.97, hips: 1.03, waist: 0.98, belly: 0.03, bellyOut: 0, ribs: 0, arms: 1.05, legs: 1.05, neck: 1.02, alive: 1 },
  normal: NORMAL,
  gaunt: { ...NORMAL, shoulders: 0.95, chest: 0.88, waist: 0.74, hips: 0.86, arms: 0.78, legs: 0.78, ribs: 1, neck: 0.82, armLength: 1.05 },
  bloated: { ...NORMAL, shoulders: 1.04, chest: 1.1, waist: 1.2, hips: 1.14, arms: 1.16, legs: 1.14, belly: 0.17, bellyOut: 0.07, ribs: 0, neck: 1.25, head: 1.03 },
  bloater: { ...NORMAL, shoulders: 1.08, chest: 1.2, waist: 1.35, hips: 1.25, arms: 1.12, legs: 1.2, belly: 0.29, bellyOut: 0.13, ribs: 0, neck: 1.4, head: 0.98 },
  brute: { ...NORMAL, shoulders: 1.34, chest: 1.3, waist: 1.2, hips: 1.14, arms: 1.5, legs: 1.26, belly: 0.15, bellyOut: 0.04, ribs: 0, neck: 1.6, head: 0.88, armLength: 1.12, legLength: 0.94 },
  horror: { ...NORMAL, shoulders: 1.52, chest: 1.42, waist: 1.02, hips: 1.1, arms: 1.55, legs: 1.32, ribs: 0.9, neck: 1.5, head: 0.86, armLength: 1.42, legLength: 0.9 },
};

export const lerp = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export function smooth(lo, hi, v) {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

// joint positions of one body type; index 1 is the side at +x
export function jointsOf(b) {
  const upperArm = 0.29 * b.armLength, forearm = 0.26 * b.armLength;
  const thigh = 0.44 * b.legLength, shin = 0.42 * b.legLength;
  const arm = [Math.sin(ARM_OUT), -Math.cos(ARM_OUT), 0], leg = [Math.sin(LEG_OUT), -Math.cos(LEG_OUT), 0];
  const along = (from, dir, len) => [from[0] + dir[0] * len, from[1] + dir[1] * len, from[2] + dir[2] * len];
  const ankleY = 0.085;
  const hipY = ankleY + (thigh + shin) * Math.cos(LEG_OUT);
  const up = hipY - 0.942; // a shorter-legged body sits lower
  const hip = [0.092 * b.hips, hipY, 0];
  const knee = along(hip, leg, thigh), foot = along(knee, leg, shin);
  const shoulder = [0.182 * b.shoulders, 1.46 + up, -0.015];
  const elbow = along(shoulder, arm, upperArm), hand = along(elbow, arm, forearm);
  const J = {
    up, upperArm, forearm, thigh, shin,
    body: [0, 0.98 + up, 0], spine: [0, 1.1 + up, -0.01], chest: [0, 1.27 + up, -0.015],
    neck: [0, 1.51 + up, -0.02], head: [0, 1.655 + up, 0], jaw: [0, 1.69 + up, 0.012],
  };
  const flip = (p, s) => [p[0] * s, p[1], p[2]];
  for (const [i, s] of [[0, -1], [1, 1]]) {
    Object.assign(J, {
      [`shoulder${i}`]: flip(shoulder, s), [`elbow${i}`]: flip(elbow, s), [`hand${i}`]: flip(hand, s),
      [`fingers${i}`]: flip(along(hand, arm, 0.092), s),
      [`hip${i}`]: flip(hip, s), [`knee${i}`]: flip(knee, s), [`foot${i}`]: flip(foot, s),
    });
  }
  return J;
}

// a posable set of bones in the bind pose
export function createBones(J) {
  const bones = {};
  for (const [name, parent] of BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    bones[name] = bone;
    if (parent) bones[parent].add(bone);
  }
  for (const [i, s] of [[0, -1], [1, 1]]) {
    bones[`shoulder${i}`].rotation.z = s * ARM_OUT;
    bones[`hip${i}`].rotation.z = s * LEG_OUT;
    bones[`foot${i}`].rotation.z = -s * LEG_OUT;
  }
  bones.jaw.rotation.x = JAW_OPEN;
  const world = new THREE.Vector3();
  for (const [name, parent] of BONES) {
    world.fromArray(J[name]);
    if (parent) bones[parent].worldToLocal(world);
    bones[name].position.copy(world);
    bones.body.updateMatrixWorld(true);
  }
  return bones;
}

// ---------------------------------------------------------------------------
// Clay. All shapes are given for the side at +x and mirrored; the unevenness
// comes from the lumps added at the end.

// trunk, arms and legs, without hands, feet and head
export function sculptBody(b, J) {
  const s = new Sculpt();
  const y = (v) => v + J.up;
  const { shoulder1: shoulder, elbow1: elbow, hand1: wrist, hip1: hip, knee1: knee, foot1: ankle } = J;
  const W = b.shoulders;

  // trunk: pelvis, waist, ribcage, shoulder girdle
  s.ball([0, y(0.985), -0.005], [0.148 * b.hips, 0.1, 0.1 * b.hips], 0);
  s.ball([0, y(1.13), 0], [0.118 * b.waist, 0.13, 0.085 * b.waist], 0.06);
  s.ball([0, y(1.315), -0.012], [0.15 * b.chest, 0.175, 0.108 * b.chest], 0.06);
  s.cone([0, y(1.452), -0.02], [0.15 * W, y(1.452), -0.018], 0.06 * b.chest, 0.05 * b.arms, 0.05);
  s.ball([0.066 * b.chest, y(1.365), 0.066 * b.chest], [0.066 * b.chest, 0.05, 0.03], 0.03); // slack chest
  s.ball([0.08 * W, y(1.37), -0.098 * b.chest], [0.048, 0.07, 0.018], 0.025, [0, 0, 0.25]);  // shoulder blade
  s.cone([0.028 * b.neck, y(1.56), -0.035], [0.14 * W, y(1.478), -0.03], 0.03 * b.neck, 0.022 * b.arms, 0.04); // trapezius
  s.cone([0.018, y(1.462), 0.066 * b.chest], [0.15 * W, y(1.484), 0.012], 0.01, 0.01, 0.014); // collarbone
  s.ball([0.068 * b.hips, y(0.925), -0.068 * b.hips], [0.07 * b.hips, 0.075, 0.062], 0.03);   // buttock
  for (let v = 0; v < 9; v++) { // the spine shows through starved skin
    s.ball([0, y(1.06 + v * 0.05), -0.088 * lerp(b.waist, b.chest, v / 8) - 0.006 - 0.012 * Math.sin((v / 8) * 3.1)], 0.012, 0.012);
  }
  if (b.belly) { // a paunch that has slid down over the belt
    s.ball([0, y(1.17), 0.01 + b.bellyOut * 0.5], [b.belly * 0.9, b.belly * 0.85, b.belly * 0.75], 0.12);
    s.ball([0, y(1.045), 0.03 + b.bellyOut], [b.belly * 1.02, b.belly * 0.72, b.belly * 0.84], 0.1);
    s.carve([0, y(1.06), 0.03 + b.bellyOut + b.belly * 0.86], [0.012, 0.016, 0.02], 0.02); // navel
  }
  else s.carve([0, y(1.13), 0.15 * lerp(1, b.waist, 0.6)], [0.09, 0.075, 0.065], 0.05); // sunken belly
  // neck: gullet, two hard tendons
  const N = b.neck;
  s.cone([0, y(1.46), -0.03], [0, y(1.69), -0.018], 0.056 * N, 0.045 * N, 0.035);
  s.cone([0.05 * N, y(1.69), -0.018], [0.013, y(1.48), 0.032 + 0.02 * (N - 1)], 0.0105, 0.0085, 0.012);
  s.cone([0, y(1.49), 0.012], [0, y(1.62), 0.02 + 0.02 * (N - 1)], 0.018, 0.018, 0.014);
  s.ball([0, y(1.585), 0.036 + 0.02 * (N - 1)], [0.01, 0.013, 0.009], 0.01);

  // legs
  const L = b.legs;
  s.cone(hip, mix3(hip, knee, 0.95), 0.08 * L, 0.05 * L, 0.05);
  s.ball(add(mix3(hip, knee, 0.42), [0.005, 0, 0.026 * L]), [0.05 * L, 0.15, 0.042 * L], 0.03); // thigh muscle
  s.ball(add(knee, [0, 0, 0.012]), [0.044 * L, 0.05, 0.044 * L], 0.025);
  s.ball(add(knee, [0, 0.005, 0.046 * L]), [0.024, 0.028, 0.016], 0.015); // kneecap
  s.cone(mix3(hip, knee, 0.98), ankle, 0.044 * L, 0.029 * lerp(1, L, 0.4), 0.03);
  s.ball(add(mix3(knee, ankle, 0.3), [0, 0, -0.026 * L]), [0.038 * L, 0.095, 0.034 * L], 0.03); // calf
  s.cone(add(mix3(knee, ankle, 0.12), [0, 0, 0.03 * L]), add(mix3(knee, ankle, 0.9), [0, 0, 0.018]), 0.014, 0.012, 0.018); // shinbone

  // arms
  const A = b.arms;
  s.ball(add(shoulder, [0.004, 0.002, 0.002]), [0.05 * A, 0.055 * A, 0.052 * A], 0.045); // deltoid
  s.cone(shoulder, elbow, 0.043 * A, 0.031 * A, 0.035);
  s.ball(add(mix3(shoulder, elbow, 0.5), [0, 0, 0.012 * A]), [0.034 * A, 0.07, 0.032 * A], 0.02, [0, 0, ARM_OUT]); // biceps
  s.ball(add(elbow, [0, 0, -0.016 * A]), [0.022, 0.026, 0.02], 0.02); // elbow bone
  s.cone(elbow, mix3(elbow, wrist, 0.35), 0.031 * A, 0.036 * A, 0.02);
  s.cone(mix3(elbow, wrist, 0.35), wrist, 0.035 * A, 0.022 * lerp(1, A, 0.6), 0.02);
  s.ball(add(wrist, [0.004, 0.006, -0.02]), 0.011, 0.012); // wrist bone

  const ribs = b.ribs * 0.007;
  s.warp((x, yy, z, d) => {
    if (Math.abs(d) > 0.03) return d;
    // ribs wrap round and down from the spine
    if (ribs) {
      const h = yy - J.up, on = smooth(1.16, 1.24, h) * smooth(1.43, 1.36, h) * smooth(0.015, 0.05, x) * smooth(0.19 * W, 0.15 * W, x);
      if (on > 0) d -= on * ribs * (Math.sin((h + z * 0.35) * 150) + 0.3);
    }
    return d;
  });
  return (x, yy, z) => {
    const d = s.at(Math.abs(x), yy, z);
    return Math.abs(d) > 0.03 ? d : d - 0.0045 * lumps(x * 13 + 7, yy * 13, z * 13) - 0.0025 * lumps(x * 31, yy * 31 + 3, z * 31);
  };
}

// one hand at +x, wrist at the origin, fingers down -y, palm towards -x,
// thumb and index finger to the front (+z)
function sculptHand() {
  const s = new Sculpt();
  s.cone([0, 0.03, 0], [0, -0.02, 0], 0.0215, 0.021, 0);
  s.ball([0.001, -0.052, 0.001], [0.0135, 0.048, 0.037], 0.02);
  s.ball([-0.006, -0.045, 0.022], [0.013, 0.03, 0.016], 0.012); // ball of the thumb
  const fingers = [ // z at the knuckle, length, curl, spread
    [0.029, 0.086, 0.3, 0.1], [0.0095, 0.094, 0.42, 0.02], [-0.0105, 0.087, 0.5, -0.05], [-0.0285, 0.068, 0.35, -0.16],
  ];
  for (const [z, len, curl, spread] of fingers) {
    let p = [0.002, -0.088, z], bend = 0.1;
    s.ball(p, 0.0105, 0.008); // knuckle
    [0.45, 0.32, 0.23].forEach((part, j) => {
      bend += curl;
      const q = [p[0] - Math.sin(bend) * len * part, p[1] - Math.cos(bend) * len * part, p[2] + spread * len * part];
      s.cone(p, q, 0.0085 - j * 0.0008, 0.0075 - j * 0.0012, 0.004);
      if (j < 2) s.ball(q, 0.0086 - j * 0.0006, 0.004); // swollen joints
      else s.cone(q, [q[0] - Math.sin(bend) * 0.012, q[1] - Math.cos(bend) * 0.012, q[2]], 0.005, 0.0022, 0.003); // claw
      p = q;
    });
  }
  s.cone([-0.006, -0.03, 0.03], [-0.014, -0.066, 0.052], 0.0125, 0.0095, 0.012);
  s.cone([-0.014, -0.066, 0.052], [-0.022, -0.096, 0.058], 0.009, 0.007, 0.004);
  s.cone([-0.022, -0.096, 0.058], [-0.026, -0.112, 0.057], 0.0052, 0.0022, 0.003);
  for (const [z] of fingers) s.cone([0.013, -0.02, z * 0.4], [0.0125, -0.086, z], 0.0028, 0.0032, 0.005); // tendons
  return s;
}

// one bare foot at +x, ankle at the origin, sole at y = -0.085
function sculptFoot() {
  const s = new Sculpt();
  s.cone([0, 0.05, 0], [0, -0.02, -0.004], 0.031, 0.034, 0);
  s.ball([0, -0.052, -0.034], [0.031, 0.034, 0.036], 0.02);
  s.cone([0, -0.028, 0.0], [0.002, -0.058, 0.085], 0.033, 0.026, 0.03);
  s.cone([-0.018, -0.062, 0.095], [0.026, -0.064, 0.078], 0.02, 0.018, 0.02);
  [[-0.026, 0.128, 0.0125], [-0.008, 0.132, 0.0095], [0.006, 0.126, 0.009], [0.019, 0.116, 0.0085], [0.031, 0.102, 0.0085]].forEach(([x, z, r]) => {
    s.cone([x * 0.9, -0.066, z - 0.04], [x, -0.073, z], r * 1.1, r, 0.008);
  });
  s.ball([0.03, -0.004, -0.004], 0.0115, 0.012); // ankle bones
  s.ball([-0.029, 0.002, 0.002], 0.0115, 0.012);
  s.warp((x, y, z, d) => Math.max(d, -0.085 - y)); // flat sole
  return s;
}

// The head is modelled at natural size with the head joint at the origin, and
// the jaw hanging open. Three volumes, so that the jaw can be given its own
// bone and a cheek can be missing.
function sculptHead(face) {
  const skull = new Sculpt(), jaw = new Sculpt(), cheek = new Sculpt();
  // braincase and brow
  skull.ball([0, 0.112, -0.018], [0.0745, 0.088, 0.094], 0);
  skull.ball([0, 0.118, 0.034], [0.059, 0.054, 0.044], 0.03);
  skull.cone([0, 0.093, 0.074], [0.042, 0.093, 0.06], 0.011, 0.01, 0.014);
  // face between brow and upper lip, and the back of the throat
  skull.ball([0, 0.042, 0.034], [0.047, 0.05, 0.045], 0.03);
  skull.ball([0, -0.005, 0.0], [0.043, 0.05, 0.04], 0.03);
  skull.ball([0.048, 0.047, 0.051], [0.02, 0.0115, 0.024], 0.016, [0, 0.5, 0.15]);
  skull.cone([0.056, 0.047, 0.042], [0.071, 0.056, -0.002], 0.0085, 0.008, 0.012);
  skull.cone([0, 0.018, 0.068], [0.024, 0.016, 0.052], 0.0145, 0.013, 0.014); // upper jaw
  // nose, or what is left of it
  if (face.nose > 0) {
    skull.cone([0, 0.08, 0.078], [0, 0.046, 0.093 + face.nose * 0.011], 0.006, 0.0088, 0.012);
    skull.ball([0.0085, 0.041, 0.09], [0.0075, 0.007, 0.009], 0.007);
    skull.carve([0.006, 0.034, 0.096], [0.0042, 0.006, 0.007], 0.003);
  } else {
    skull.cone([0, 0.082, 0.077], [0, 0.066, 0.086], 0.006, 0.006, 0.01);
    skull.carveCone([0.002, 0.058, 0.096], [0.006, 0.04, 0.088], 0.005, 0.0088, 0.005);
  }
  // deep eye sockets, hollow temples and cheeks
  skull.carve([0.031, 0.068, 0.086], [0.021, 0.0185, 0.03], 0.01);
  if (!face.alive) {
    skull.carve([0.088, 0.1, 0.038], [0.02, 0.034, 0.034], 0.02);
    skull.carve([0.07, 0.012, 0.05], [0.019 + face.hollow * 0.006, 0.022, 0.026], 0.018);
  }
  skull.cone([0.017, 0.0775, 0.0735], [0.046, 0.0745, 0.0605], 0.0052, 0.005, 0.005); // drooping upper lid
  skull.cone([0.018, 0.057, 0.0715], [0.045, 0.0585, 0.0595], 0.0042, 0.0042, 0.006); // the bag below
  // ears
  skull.ball([0.077, 0.058, -0.006], [0.008, 0.03, 0.018], 0.008, [0.15, -0.35, 0.1]);
  skull.carve([0.086, 0.06, 0.0], [0.006, 0.018, 0.009], 0.006, [0.15, -0.35, 0.1]);

  // lower jaw: hinge, corner, chin
  jaw.cone(dropJaw([0.063, 0.035, 0.004]), dropJaw([0.052, -0.028, 0.016]), 0.0105, 0.0125, 0);
  jaw.cone(dropJaw([0.052, -0.028, 0.016]), dropJaw([0.021, -0.045, 0.068]), 0.0125, 0.0115, 0.012);
  jaw.cone(dropJaw([0, -0.046, 0.075]), dropJaw([0.021, -0.045, 0.068]), 0.0125, 0.0115, 0.01);
  jaw.ball(dropJaw([0, -0.052, 0.083]), [0.015, 0.012, 0.01], 0.01); // chin
  jaw.cone(dropJaw([0, -0.033, 0.075]), dropJaw([0.027, -0.031, 0.056]), 0.0075, 0.0075, 0.007); // gum
  jaw.ball(dropJaw([0, -0.044, 0.035]), [0.04, 0.008, 0.042], 0.014, [JAW_OPEN, 0, 0]); // floor of the mouth
  jaw.ball(dropJaw([0, -0.032, 0.042]), [0.014, 0.007, 0.028], 0.006, [JAW_OPEN - 0.12, 0, 0]); // tongue

  // what is left of the cheek, stretched between the jaws
  cheek.cone([0.053, 0.03, 0.036], dropJaw([0.045, -0.038, 0.034]), 0.0075, 0.0075, 0);
  cheek.cone([0.056, 0.03, 0.02], dropJaw([0.052, -0.03, 0.018]), 0.01, 0.01, 0.02);
  if (face.alive) { // or all of it
    cheek.ball([0.04, 0.012, 0.047], [0.022, 0.026, 0.022], 0.02);
    cheek.cone([0.042, 0.004, 0.05], dropJaw([0.036, -0.03, 0.055]), 0.012, 0.012, 0.015);
  }
  return { skull, jaw, cheek };
}

// turn a point of the closed jaw about the hinge into the open bind pose
const HINGE = [0, 0.035, 0.012];
function dropJaw([x, y, z]) {
  const c = Math.cos(JAW_OPEN), s = Math.sin(JAW_OPEN), dy = y - HINGE[1], dz = z - HINGE[2];
  return [x, HINGE[1] + dy * c - dz * s, HINGE[2] + dy * s + dz * c];
}

// ---------------------------------------------------------------------------
// Skinning: a vertex follows the bones it is closest to.

export function boneCapsules(J) {
  const y = (v) => v + J.up;
  const caps = {
    body: [[0, y(0.94), 0], [0, y(1.03), 0], 0.12],
    spine: [[0, y(1.12), 0], [0, y(1.22), 0], 0.11],
    chest: [[0, y(1.31), 0], [0, y(1.45), 0], 0.13],
    neck: [[0, y(1.545), -0.015], [0, y(1.63), -0.01], 0.05],
  };
  for (const i of [0, 1]) {
    caps[`shoulder${i}`] = [J[`shoulder${i}`], J[`elbow${i}`], 0.04];
    caps[`elbow${i}`] = [J[`elbow${i}`], J[`hand${i}`], 0.032];
    caps[`hand${i}`] = [J[`hand${i}`], J[`fingers${i}`], 0.02];
    caps[`hip${i}`] = [mix3(J[`hip${i}`], J[`knee${i}`], 0.12), J[`knee${i}`], 0.065];
    caps[`knee${i}`] = [J[`knee${i}`], J[`foot${i}`], 0.04];
    caps[`foot${i}`] = [J[`foot${i}`], add(J[`foot${i}`], [0, -0.05, 0.09]), 0.03];
  }
  return Object.entries(caps).map(([name, [a, b, r]]) => ({ id: BONE_ID[name], a, b, r }));
}

export function nearestBones(caps, softness = 0.022) {
  return (p) => {
    const list = caps.map(({ id, a, b, r }) => {
      const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
      const px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
      const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
      const d = Math.max(0, Math.hypot(px - bx * h, py - by * h, pz - bz * h) - r);
      return [id, 1 / (d + softness) ** 4];
    });
    return list.sort((q, w) => w[1] - q[1]).slice(0, 4);
  };
}

// ---------------------------------------------------------------------------

// Collects sculpted pieces into one skinned geometry.
export class Skin {
  constructor(extra) {
    this.data = { position: [], normal: [], color: [], skinIndex: [], skinWeight: [] };
    for (const name of Object.keys(extra)) this.data[name] = [];
    this.extra = extra; // attribute name -> item size
    this.index = [];
  }

  // paint(p, n) returns { color, ...extra attributes }; bones(p) returns
  // [[bone id, weight], ...]; mirror flips the piece over to -x
  add(piece, { paint, bones, mirror = false }) {
    const { data } = this, base = data.position.length / 3;
    for (let i = 0; i < piece.position.length; i += 3) {
      const p = piece.position.slice(i, i + 3), n = piece.normal.slice(i, i + 3);
      if (mirror) { p[0] = -p[0]; n[0] = -n[0]; }
      data.position.push(...p);
      data.normal.push(...n);
      const look = paint(p, n);
      data.color.push(...look.color);
      for (const name of Object.keys(this.extra)) data[name].push(...[look[name]].flat());
      const w = bones(p), sum = w.reduce((t, [, v]) => t + v, 0);
      for (let k = 0; k < 4; k++) {
        data.skinIndex.push(w[k]?.[0] ?? 0);
        data.skinWeight.push((w[k]?.[1] ?? 0) / sum);
      }
    }
    for (let i = 0; i < piece.index.length; i += 3) {
      const [a, b, c] = [piece.index[i], piece.index[i + 1], piece.index[i + 2]];
      this.index.push(base + a, base + (mirror ? c : b), base + (mirror ? b : c));
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    const size = { position: 3, normal: 3, color: 3, skinWeight: 4, ...this.extra };
    for (const [name, n] of Object.entries(size)) g.setAttribute(name, new THREE.Float32BufferAttribute(this.data[name], n));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.data.skinIndex, 4));
    g.setIndex(this.index);
    return g;
  }
}

export const shade = (rgb, k) => [rgb[0] * k, rgb[1] * k, rgb[2] * k];
const tint = (a, b, t) => mix3(a, b, Math.min(1, Math.max(0, t)));
const PALE = [1, 1, 1];
const LIVID = [0.62, 0.5, 0.56];   // where the blood settled
const BRUISE = [0.42, 0.34, 0.42];
const RAW = [0.42, 0.1, 0.08];     // gums, lips, inside of the mouth
const FLUSH = [1, 0.72, 0.66], LIPS = [0.72, 0.36, 0.34];
const NAIL = [0.16, 0.13, 0.1];

// torn: the side whose cheek is gone
export const FACES = [
  { nose: 1, hollow: 0.3 },
  { nose: 0, hollow: 1, torn: 1 },
  { nose: 0.4, hollow: 0.8, torn: -1 },
  { nose: 0.8, hollow: 0, alive: 1 }, // for those who still have it
];
export const headScale = (b) => b.head * 1.06; // a touch large: faces have to read in the dark

export const crease = (field, p, n, reach) => openness(field, ...p, ...n, reach) ** 1.4;

// skin colour of trunk and limbs: blood has sunk into the hands and shins
function livor(J, p) {
  const legDown = smooth(J.knee1[1] + 0.05, J.foot1[1], p[1]);
  const armOut = smooth(J.elbow1[0], J.hand1[0], Math.abs(p[0]));
  return tint(PALE, LIVID, Math.max(legDown * 0.9, armOut * 0.55) + 0.25 * lumps(p[0] * 9, p[1] * 9, p[2] * 9));
}
// where the finer mesh of the head takes over from the body
const collarOf = (J) => J.neck[1] + 0.045;

// the skin of one body type up to the neck; body is its sculptBody(), and
// coarse the factor by which triangles are larger than up close
export function buildBody(b, J, body, coarse = 1) {
  const skin = new Skin({ gore: 1 });
  const byBone = nearestBones(boneCapsules(J));
  const wide = J.hand1[0] + 0.05, deep = 0.17 + (b.belly ? b.belly + b.bellyOut : 0);
  const collar = collarOf(J);
  const torso = (x, y, z) => Math.max(body(x, y, z), y - collar);
  skin.add(surface(torso, { min: [-wide, J.foot1[1] - 0.03, -0.2], max: [wide, collar + 0.03, deep] }, 0.024 * coarse), {
    bones: byBone,
    paint: (p, n) => {
      const armOut = smooth(J.elbow1[0], J.hand1[0], Math.abs(p[0]));
      return b.alive ? { color: shade(PALE, lerp(0.4, 1, crease(body, p, n, 0.12))), gore: 0 } : { color: shade(livor(J, p), lerp(0.35, 1, crease(body, p, n, 0.12))), gore: 0.12 + 0.35 * smooth(1.1, 1.45, p[1] - J.up) * smooth(0, 0.08, p[2]) + 0.3 * armOut };
    },
  });

  // hands: turned with the arm, then mirrored
  const hand = sculptHand(), arm = lerp(1, b.arms, 0.55);
  const c = Math.cos(ARM_OUT), sn = Math.sin(ARM_OUT);
  const handField = (x, y, z) => {
    const px = (x - J.hand1[0]) / arm, py = (y - J.hand1[1]) / arm;
    return hand.at(px * c + py * sn, -px * sn + py * c, (z - J.hand1[2]) / arm) * arm;
  };
  const handMesh = surface(handField, {
    min: [J.hand1[0] - 0.05 * arm, J.hand1[1] - 0.19 * arm, J.hand1[2] - 0.06 * arm],
    max: [J.hand1[0] + 0.17 * arm, J.hand1[1] + 0.03 * arm, J.hand1[2] + 0.08 * arm],
  }, 0.0084 * arm * Math.min(coarse, 1.4));
  for (const [i, mirror] of [[1, false], [0, true]]) {
    const tipOf = (p) => ((Math.abs(p[0]) - J.hand1[0]) * sn - (p[1] - J.hand1[1]) * c) / arm; // metres past the wrist
    skin.add(handMesh, {
      mirror,
      bones: (p) => {
        const f = smooth(0.078, 0.1, tipOf(p)), up = smooth(0.012, -0.022, tipOf(p));
        return [[BONE_ID[`hand${i}`], (1 - f) * (1 - up)], [BONE_ID[`fingers${i}`], f], [BONE_ID[`elbow${i}`], up]];
      },
      paint: (p, n) => {
        const tip = tipOf(p), q = [Math.abs(p[0]), p[1], p[2]], m = [mirror ? -n[0] : n[0], n[1], n[2]];
        if (b.alive) return { color: shade(tint(PALE, FLUSH, 0.5 * smooth(0.1, 0.17, tip)), lerp(0.4, 1, crease(handField, q, m, 0.03))), gore: 0 };
        const base = tint(tint(PALE, LIVID, 0.6), BRUISE, smooth(0.08, 0.16, tip));
        return { color: shade(tint(base, NAIL, smooth(0.168, 0.178, tip)), lerp(0.35, 1, crease(handField, q, m, 0.03))), gore: 0.45 + smooth(0.05, 0.15, tip) * 0.4 };
      },
    });
  }

  // feet
  const foot = sculptFoot(), size = lerp(1, b.legs, 0.4);
  const footField = (x, y, z) => foot.at((x - J.foot1[0]) / size, y / size - 0.085, (z - J.foot1[2]) / size) * size;
  const footMesh = surface(footField, {
    min: [J.foot1[0] - 0.06 * size, -0.02 - 0.03 * size, J.foot1[2] - 0.09 * size],
    max: [J.foot1[0] + 0.07 * size, 0.085 + 0.04 * size, J.foot1[2] + 0.16 * size],
  }, 0.013 * size * coarse);
  for (const [i, mirror] of [[1, false], [0, true]]) {
    skin.add(footMesh, {
      mirror,
      bones: (p) => { const up = smooth(0.085, 0.12, p[1]); return [[BONE_ID[`foot${i}`], 1 - up], [BONE_ID[`knee${i}`], up]]; },
      paint: (p, n) => ({
        color: shade(tint(LIVID, BRUISE, smooth(0.04, 0.13, p[2])), lerp(0.35, 1, crease(footField, [Math.abs(p[0]), p[1], p[2]], [mirror ? -n[0] : n[0], n[1], n[2]], 0.03))),
        gore: 0.2,
      }),
    });
  }

  return skin.geometry();
}

const melt = (a, c, k) => { const h = Math.max(k - Math.abs(a - c), 0) / k; return Math.min(a, c) - h * h * k * 0.25; };

// one of the FACES on the neck of a body type, as a field
export function headField(b, J, body, face) {
  const { skull, jaw, cheek } = sculptHead(face);
  const H = headScale(b);
  const [hx, hy, hz] = J.head;
  const at = (wx, wy, wz) => {
    const x = (wx - hx) / H, y = (wy - hy) / H, z = (wz - hz) / H, ax = Math.abs(x);
    let d = melt(skull.at(ax, y, z), jaw.at(ax, y, z), 0.01);
    if (d > -0.03 && !(face.torn && x * face.torn > 0)) d = melt(d, cheek.at(ax, y, z), 0.012);
    if (Math.abs(d) < 0.03) {
      // the mouth: a pocket between the jaws, open to the front
      const mx = x / (face.alive ? 0.022 : 0.03), my = (y + 0.014 + (z - 0.07) * 0.18) / (face.alive ? 0.0065 : 0.0185), mz = (z - 0.058) / 0.052;
      d = Math.max(d, (1 - Math.sqrt(mx * mx + my * my + mz * mz)) * 0.0185);
      d -= 0.0014 * lumps(x * 60, y * 60, z * 60) + 0.002 * lumps(x * 24 + 5, y * 24, z * 24);
    }
    return y < 0.1 ? melt(d * H, body(wx, wy, wz), 0.02) : d * H;
  };
  // how much closer a point is to the jaw than to the skull, in head units
  const jawness = (x, y, z) => skull.at(Math.abs(x), y, z) - jaw.at(Math.abs(x), y, z);
  return { at, jawness, alive: !!face.alive };
}

export function buildHead(b, J, { at: headAt, jawness, alive }, coarse = 1) {
  const skin = new Skin({ gore: 1 }), collar = collarOf(J), H = headScale(b);
  const [hx, hy, hz] = J.head;
  const local = (x, y, z) => [(x - hx) / H, (y - hy) / H, (z - hz) / H];
  const headMesh = surface(headAt, { min: [-0.105 * H, collar - 0.012, hz - 0.125 * H], max: [0.105 * H, hy + 0.215 * H, hz + 0.125 * H] }, 0.009 * coarse);
  skin.add(headMesh, {
    bones: (p) => {
      const q = local(...p);
      const onJaw = smooth(-0.006, 0.01, jawness(...q)) * smooth(-0.095, -0.07, q[1]) * smooth(-0.012, 0.02, q[2]);
      const top = smooth(-0.055, 0.02, q[1]), low = smooth(J.neck[1] + 0.06, J.neck[1], p[1]);
      return [[BONE_ID.jaw, onJaw], [BONE_ID.head, (1 - onJaw) * top], [BONE_ID.neck, (1 - onJaw) * (1 - top) * (1 - low)], [BONE_ID.chest, (1 - onJaw) * (1 - top) * low]];
    },
    paint: (p, n) => {
      const [x, y, z] = local(...p), ax = Math.abs(x);
      const socket = 1 - smooth(0.8, 1.5, Math.hypot((ax - 0.031) / 0.024, (y - 0.068) / 0.02, (z - 0.078) / 0.03));
      const lips = 1 - smooth(0.95, 1.3, Math.hypot(x / 0.032, (y + 0.014 + (z - 0.07) * 0.18) / 0.0215, (z - 0.058) / 0.055));
      const inside = smooth(0.078, 0.052, z) * lips;
      const onNeck = smooth(-0.03, -0.09, y);
      if (alive) {
        const blush = 1 - smooth(0.6, 1.5, Math.hypot((ax - 0.045) / 0.022, (y - 0.02) / 0.02));
        const warm = tint(tint(PALE, FLUSH, blush * 0.6), LIPS, lips);
        return { color: shade(tint(warm, BRUISE, socket * 0.25), (1 - inside * 0.9) * lerp(0.5, 1, crease(headAt, p, n, lerp(0.035, 0.12, onNeck)))), gore: 0 };
      }
      let col = tint(tint(PALE, LIVID, 0.3 + 0.4 * lumps(x * 30, y * 30, z * 30)), livor(J, p), onNeck);
      col = tint(col, BRUISE, socket * 1.1);
      col = tint(col, RAW, lips * 1.2);
      col = shade(col, 1 - inside * 0.93);
      return { color: shade(col, lerp(0.3, 1, crease(headAt, p, n, lerp(0.035, 0.12, onNeck)))), gore: 0.18 + lips * 0.8 + 0.3 * smooth(0.0, -0.05, y) * smooth(0.02, 0.07, z) };
    },
  });
  return skin.geometry();
}

// ---------------------------------------------------------------------------
// Hard parts: teeth, eyeballs and bare bone, each stuck to a single bone.

const EYE = { x: 0.031, y: 0.067, z: 0.0615, r: 0.0128 };
const TOOTH = [0.78, 0.68, 0.46], EYEBALL = [0.8, 0.76, 0.62], BONE = [0.74, 0.68, 0.54];

function rigid(skin, geo, bone, color) {
  const flat = geo.index ? geo : geo.clone();
  skin.add({
    position: Array.from(flat.attributes.position.array), normal: Array.from(flat.attributes.normal.array),
    index: flat.index ? Array.from(flat.index.array) : Array.from({ length: flat.attributes.position.count }, (_, i) => i),
  }, { bones: () => [[BONE_ID[bone], 1]], paint: typeof color === 'function' ? color : () => ({ color }) });
}

// crooked teeth along both jaws, some of them gone
export function buildHard(b, J, face, random = Math.random) {
  const skin = new Skin({});
  const H = headScale(b), place = (g, x, y, z) => g.scale(H, H, H).translate(J.head[0] + x * H, J.head[1] + y * H, J.head[2] + z * H);
  for (const upper of [true, false]) {
    const n = upper ? 10 : 9;
    for (let i = 0; i < n; i++) {
      if (!face.alive && random() < 0.14) continue;
      const a = ((i + 0.5) / n - 0.5) * 2.5; // around the dental arch
      const canine = Math.abs(Math.abs(a) - 0.62) < 0.15;
      const h = face.alive ? 0.006 : (canine ? 0.0155 : 0.0125) * (0.8 + random() * 0.4);
      // broken incisors, pointed canines; the root is up
      const g = new THREE.CylinderGeometry(0.0036, canine ? 0.001 : 0.0032 - random() * 0.0012, h, 5, 1).scale(1, 1, 0.7);
      if (!upper) g.rotateX(Math.PI);
      g.rotateZ((random() - 0.5) * 0.35).rotateX((random() - 0.5) * 0.25).rotateY(a);
      const x = Math.sin(a) * 0.0255, z = 0.04 + Math.cos(a) * 0.033;
      const p = upper ? [x, 0.0065 - h * 0.35, z] : dropJaw([x, -0.0265 + h * 0.25, z]);
      if (!upper) g.rotateX(JAW_OPEN);
      rigid(skin, place(g, ...p), upper ? 'head' : 'jaw', shade(TOOTH, 0.55 + random() * 0.45));
    }
  }
  for (const s of [-1, 1]) {
    if (s === face.blind) continue;
    // milky eyeballs, bloodshot around the edge
    const g = new THREE.SphereGeometry(EYE.r, 14, 10);
    rigid(skin, place(g, s * EYE.x, EYE.y, EYE.z), 'head', (p) => {
      const rim = Math.hypot(Math.abs(p[0] - J.head[0]) / H - EYE.x, (p[1] - J.head[1]) / H - EYE.y) / EYE.r;
      return { color: tint(EYEBALL, RAW, smooth(0.45, 0.95, rim)) };
    });
  }
  return skin.geometry();
}

// the burning irises, drawn unlit
export function buildEyes(b, J, face) {
  const skin = new Skin({}), H = headScale(b);
  for (const s of [-1, 1]) {
    if (s === face.blind) continue;
    const wide = face.alive ? 1.5 : 1; // an iris, not just a point of light
    const g = new THREE.SphereGeometry(0.005, 10, 6).scale(wide, wide, 0.45).scale(H, H, H);
    rigid(skin, g.translate(s * EYE.x * H, J.head[1] + EYE.y * H, J.head[2] + (EYE.z + EYE.r - 0.001) * H), 'head', PALE);
  }
  return skin.geometry();
}
export const eyePosition = (b, side) => [side * EYE.x * headScale(b), EYE.y * headScale(b), (EYE.z + 0.02) * headScale(b)];
