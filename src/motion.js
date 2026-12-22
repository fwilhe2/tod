// How the dead move: heavily. Every joint is pulled towards a target pose and
// takes its time to get there, so nothing ever jumps. Feet are planted in the
// world and only leave it to step; the pelvis hangs over whichever leg stands,
// and arms are dead weight unless they reach for someone.
import * as THREE from 'three';
import { smooth, lerp } from './anatomy.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = (a, b) => a + Math.random() * (b - a);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), v5 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), q4 = new THREE.Quaternion();
const m1 = new THREE.Matrix4(), chain = new THREE.Matrix4();

const LIMBS = ['shoulder', 'elbow', 'hand', 'hip', 'knee', 'foot'].flatMap((n) => [n + 0, n + 1]);
const FASTEST = 8; // radians per second

// how quickly the parts of the body answer, per second
const RATES = { p: 9, b: 7, s: 5.5, c: 5.5, n: 5, h: 4.5, j: 7, a: 3.6, e: 3.6, w: 4, l: 7, k: 7 };

// per kind: stride in metres (at rest, per m/s), share of a stride a foot is
// in the air, how high it lifts, how far the body sinks and sways
const GAITS = {
  walker: { stride: [0.56, 0.42], air: 0.4, lift: 0.075, crouch: 0.035, sway: 0.62, limp: 0.45, surge: 0.4 },
  runner: { stride: [0.85, 0.55], air: 0.52, lift: 0.15, crouch: 0.07, sway: 0.3, limp: 0.12, surge: 0.12 },
  brute: { stride: [0.6, 0.55], air: 0.42, lift: 0.09, crouch: 0.05, sway: 0.75, limp: 0.12, surge: 0.35 },
  survivor: { stride: [0.62, 0.5], air: 0.5, lift: 0.13, crouch: 0.05, sway: 0.2, limp: 0, surge: 0.05 },
  crawler: { stride: [0.42, 0.35], air: 0.42, lift: 0.07, limp: 0.1, surge: 0.55 },
};

// Point a two-bone limb at a target, both given in the space of `parent`'s
// root. The middle joint bends towards `pole`; flex is the sign of its hinge.
// Leaves the orientation of the lower bone in `out`.
function reachFor(upper, lower, parent, target, pole, l1, l2, flex, weight, out) {
  const from = v1.copy(upper.position).applyMatrix4(parent);
  const n = v2.copy(target).sub(from);
  const full = (l1 + l2) * 0.998, soft = full * 0.88;
  let d = n.length();
  // the last bit of stretch gets harder and harder, or the joint would snap straight
  if (d > soft) d = soft + (full - soft) * (1 - Math.exp(-(d - soft) / (full - soft)));
  d = Math.max(d, (l1 + l2) * 0.3);
  n.normalize();
  const m = v3.copy(pole).addScaledVector(n, -pole.dot(n)).normalize();
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  // a knee or elbow that would sink into the street turns aside, just enough
  const side = v4.crossVectors(n, m), need = (0.06 - from.y - n.y * cosA * l1) / Math.max(sinA * l1, 1e-4);
  if (m.y < need) {
    const most = Math.hypot(m.y, side.y), top = Math.atan2(side.y, m.y);
    const spare = Math.acos(clamp(need / Math.max(most, 1e-4), -1, 1)), turn = top > 0 ? top - spare : top + spare;
    m.multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn));
  }
  const x = v4.crossVectors(m, n).multiplyScalar(flex).normalize();
  const y = v5.copy(n).multiplyScalar(-cosA).addScaledVector(m, -sinA);
  q1.setFromRotationMatrix(m1.makeBasis(x, y, v3.crossVectors(x, y)));
  q2.setFromRotationMatrix(parent);
  const bend = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
  q3.copy(q2).invert().multiply(q1);
  upper.quaternion.slerp(q3, weight);
  lower.quaternion.slerp(q4.setFromAxisAngle(X, bend * flex), weight);
  return out.copy(q2).multiply(upper.quaternion).multiply(lower.quaternion);
}

export class Motion {
  // z: the Zombie; unit: metres of the world per metre of the skeleton
  constructor(z, unit) {
    this.z = z;
    this.unit = unit;
    this.bones = z.corpse.bones;
    this.J = z.corpse.frame.J;
    this.now = {};   // joint angles and pelvis position
    this.speed = {}; // and how fast they change
    this.last = {};  // orientation of the limbs in the previous frame
    this.gait = z.crawl ? GAITS.crawler : GAITS[z.kind] ?? GAITS.walker;
    this.velocity = new THREE.Vector3();
    this.lastAt = z.group.position.clone();
    this.meanSurge = 1;
    this.tilt = z.isSurvivor ? 0.05 : z.pose.headTilt;
    this.nextTilt = rand(2, 6);
    const crawl = z.crawl;
    this.standing = crawl ? 0 : 1;     // how much the feet are bound to the ground
    this.gripping = crawl ? 1 : 0;     // and the hands
    const toes = 0.1 + Math.random() * 0.2;
    this.feet = [0, 1].map((i) => this.limb(i, crawl ? 0.19 : Math.abs(this.J.hip1[0]) + 0.022, crawl ? 0.66 : 0.02, i === z.pose.dragLeg ? toes + rand(0, 0.4) : toes));
    this.start = true;
  }

  limb(i, x, z, turn) {
    return { i, side: i ? 1 : -1, x, z, turn, at: new THREE.Vector3(), from: new THREE.Vector3(), u: 1, time: 0.5, lift: 0, pitch: 0, pitchSpeed: 0, local: new THREE.Vector3() };
  }

  // Follow a set of targets. `hurry` scales how fast the parts answer.
  // Critically damped and exact for any time step.
  follow(targets, dt, hurry = 1) {
    for (const key in targets) {
      const goal = targets[key], limp = this.limp && (key[0] === 'a' || key[0] === 'e' || key[0] === 'w');
      if (!(key in this.now) || this.start) { this.now[key] = goal; this.speed[key] = 0; continue; }
      const w = RATES[key[0]] * (typeof hurry === 'number' ? hurry : hurry[key[0]] ?? hurry.all ?? 1) * (limp ? 1.3 : 1);
      const off = this.now[key] - goal, c = this.speed[key] + w * off, e = Math.exp(-w * dt);
      this.now[key] = goal + (off + c * dt) * e;
      this.speed[key] = (this.speed[key] - w * c * dt) * e;
    }
  }

  // a blow: joints get a push and find their own way back
  push(kicks) {
    for (const key in kicks) if (key in this.speed) this.speed[key] = clamp(this.speed[key] + kicks[key], -7, 7);
  }

  // where a limb wants to rest right now, in the world
  home(limb, out) {
    const g = this.z.group, c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
    const x = limb.side * limb.x * this.unit, z = limb.z * this.unit;
    return out.set(g.position.x + x * c + z * s, 0, g.position.z - x * s + z * c);
  }

  toLocal(p, out) {
    const g = this.z.group, c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
    const x = p.x - g.position.x, z = p.z - g.position.z;
    return out.set((x * c - z * s) / this.unit, 0, (x * s + z * c) / this.unit);
  }

  // Decide who steps, and move whoever is in the air. Returns the limb that
  // touched down in this frame.
  step(dt, quick = 1) {
    const { gait, unit, velocity } = this, v = Math.hypot(velocity.x, velocity.z) / unit;
    const stride = gait.stride[0] + gait.stride[1] * Math.min(v, 3);
    const cycle = stride / Math.max(v, 0.25), air = clamp(cycle * gait.air, 0.2, 0.8) / quick;
    const half = (v * Math.max(cycle - air, 0.1)) / 2; // reach in front of and behind the body
    const [a, b] = this.feet;
    let landed = null, pick = null, most = 1;
    for (const f of this.feet) {
      const bad = f.i === this.z.pose.dragLeg, home = this.home(f, v1);
      const ex = (f.at.x - home.x) / unit, ez = (f.at.z - home.z) / unit;
      const along = v > 0.05 ? (ex * velocity.x + ez * velocity.z) / (v * unit) : 0;
      const off = Math.sqrt(Math.max(0, ex * ex + ez * ez - along * along));
      // the bad leg waits longer and lands short
      const late = half * (bad ? 1 + gait.limp : 1 - gait.limp * 0.5) + 0.05, lead = half * (bad ? 1 - gait.limp : 1 + gait.limp * 0.5);
      f.behind = clamp(-along / late, -1, 1.4);
      if (f.u < 1) {
        f.u = Math.min(1, f.u + dt / f.time);
        const rest = (1 - f.u) * f.time;
        const tx = home.x + velocity.x * rest + (v > 0.05 ? (velocity.x / v) * lead : 0);
        const tz = home.z + velocity.z * rest + (v > 0.05 ? (velocity.z / v) * lead : 0);
        const e = f.u * f.u * (3 - 2 * f.u);
        f.at.set(lerp(f.from.x, tx, e), 0, lerp(f.from.z, tz, e));
        f.lift = gait.lift * (bad ? 1 - gait.limp * 1.6 : 1) * Math.sin(Math.PI * f.u) ** 1.4;
        if (f.u === 1) landed = f;
      } else {
        f.lift = 0;
        const urge = Math.max(-along / late, along > 0 ? along / (half + 0.3) : 0, off / 0.13);
        const other = f === a ? b : a;
        const free = other.u === 1 || (gait.air > 0.5 && other.u > 0.8 && v > 0.8);
        if (free && urge > most) { most = urge; pick = f; }
      }
    }
    if (pick) { pick.u = 0; pick.from.copy(pick.at); pick.time = air * (pick.i === this.z.pose.dragLeg ? 1 + gait.limp * 0.5 : 1); }
    return landed;
  }

  // the group moves; this only listens. Speeds are smoothed so that a shove
  // reaches the feet a moment later.
  listen(dt) {
    const g = this.z.group.position;
    v1.copy(g).sub(this.lastAt);
    this.lastAt.copy(g);
    const speed = v1.length() / Math.max(dt, 1e-4);
    if (speed > 12) v1.multiplyScalar(12 / speed);
    this.velocity.lerp(v1.divideScalar(Math.max(dt, 1e-4)), 1 - Math.exp(-dt * 9)).setY(0);
  }

  // The lurch: faster while the good leg swings, slower while the bad one is
  // dragged along. Averages out to 1.
  surge(dt) {
    const good = this.feet[1 - this.z.pose.dragLeg], bad = this.feet[this.z.pose.dragLeg];
    const s = 1 + this.gait.surge * ((good.u < 1 ? Math.sin(Math.PI * good.u) : 0) - (bad.u < 1 ? Math.sin(Math.PI * bad.u) * 0.6 : 0));
    this.meanSurge += (s - this.meanSurge) * (1 - Math.exp(-dt / 3));
    return s / this.meanSurge;
  }

  // chain of parents up to the root of the skeleton
  matrixOf(...names) {
    chain.identity();
    for (const name of names) { this.bones[name].updateMatrix(); chain.multiply(this.bones[name].matrix); }
    return chain;
  }

  // Move everything by dt. `t` are the targets of this frame.
  pose(t, dt, hurry) {
    const { bones: B, J, now } = this;
    this.follow(t, dt, hurry);
    B.body.position.set(now.px, now.py, now.pz);
    B.body.rotation.set(now.bx, now.by, now.bz);
    B.spine.rotation.set(now.sx, now.sy, now.sz);
    B.chest.rotation.set(now.cx, now.cy, now.cz);
    B.neck.rotation.set(now.nx, 0, now.nz);
    B.head.rotation.set(now.hx, now.hy, now.hz);
    B.jaw.rotation.x = now.jaw;
    for (const i of [0, 1]) {
      B[`shoulder${i}`].rotation.set(now[`a${i}x`], now[`a${i}y`], now[`a${i}z`]);
      B[`elbow${i}`].rotation.set(now[`e${i}x`], now[`e${i}y`], 0);
      B[`hand${i}`].rotation.set(now[`w${i}x`], 0, now[`w${i}z`]);
      B[`hip${i}`].rotation.set(now[`l${i}x`], 0, now[`l${i}z`]);
      B[`knee${i}`].rotation.set(now[`k${i}x`], 0, 0);
      B[`foot${i}`].rotation.set(this.z.crawl ? 1.15 : 0.35, 0, 0);
    }
    if (this.standing > 0) this.plantFeet(dt);
    if (this.gripping > 0) this.plantHands();
    if (this.z.state === 'dying' && !this.z.crawl && this.z.kind !== 'ghost') this.layDown();
    this.restrain(dt);
    this.start = false;
  }

  // no limb swings faster than muscle could, whatever it is reaching for
  restrain(dt) {
    for (const name of LIMBS) {
      const q = this.bones[name].quaternion, last = this.last[name];
      if (last && !this.start) q.copy(last.rotateTowards(q, FASTEST * dt));
      (this.last[name] ??= new THREE.Quaternion()).copy(q);
    }
  }

  plantFeet(dt) {
    const { bones: B, J } = this, parent = this.matrixOf('body');
    for (const f of this.feet) {
      const p = this.toLocal(f.at, f.local), bad = f.i === this.z.pose.dragLeg;
      // heel up before the step, toes up before landing; the bad foot scuffs
      const roll = f.u < 1 ? (bad ? 0.55 * (1 - f.u) : lerp(0.75, -0.25, smooth(0.1, 0.8, f.u))) : 0.7 * smooth(0.35, 1.2, f.behind ?? 0) * (this.flat ? 0 : 1);
      const w = 16, off = f.pitch - roll, c = f.pitchSpeed + w * off, e = Math.exp(-w * dt);
      f.pitch = roll + (off + c * dt) * e;
      f.pitchSpeed = (f.pitchSpeed - w * c * dt) * e;
      const sn = Math.sin(f.pitch), cs = Math.cos(f.pitch), pivot = f.pitch > 0 ? 0.1 : -0.04;
      const ahead = 0.085 * sn - pivot * (cs - 1);
      p.y = 0.085 * cs + pivot * sn + f.lift;
      p.z += ahead;
      const pole = v4.set(f.side * (0.12 + f.turn * 0.5 + (this.splay ?? 0)), this.kneesUp ?? 0, 1).clone();
      const leg = reachFor(B[`hip${f.i}`], B[`knee${f.i}`], parent, p, pole, J.thigh, J.shin, 1, this.standing, q4.clone());
      // keep the sole on the ground, turned out a little
      q1.setFromAxisAngle(Y, f.side * f.turn).multiply(q2.setFromAxisAngle(X, f.pitch));
      B[`foot${f.i}`].quaternion.slerp(q3.copy(leg).invert().multiply(q1), this.standing);
    }
  }

  plantHands() {
    const { bones: B, J } = this, parent = this.matrixOf('body', 'spine', 'chest');
    for (const f of this.feet) {
      const s = f.side, p = this.grip ? f.local.copy(this.toLocal(f.grip, v5)).setY((f.grip.y - this.z.group.position.y) / this.unit) : this.toLocal(f.at, f.local).setY(0.035 + f.lift);
      const pole = (this.z.state === 'grab' ? v4.set(s, -0.9, -0.2) : v4.set(s, 0.55, -0.5)).clone(); // elbows out of your face
      const arm = reachFor(B[`shoulder${f.i}`], B[`elbow${f.i}`], parent, p, pole, J.upperArm, J.forearm, -1, this.gripping, q4.clone());
      // palms down, fingers ahead, drooping while in the air
      q1.setFromRotationMatrix(m1.makeBasis(v1.set(0, s, 0), v2.set(0, 0, -1), v3.set(-s, 0, 0)));
      q1.premultiply(q2.setFromAxisAngle(X, 0.15 + f.lift * 7)).premultiply(q2.setFromAxisAngle(Y, -s * 0.25));
      B[`hand${f.i}`].quaternion.slerp(q3.copy(arm).invert().multiply(q1), this.gripping);
    }
  }

  // the arms of the fallen come to lie on the street, not in it
  layDown() {
    const { bones: B, J } = this, parent = this.matrixOf('body', 'spine', 'chest').clone(), floor = 0.07;
    for (const { i } of this.feet) {
      const upper = B[`shoulder${i}`], lower = B[`elbow${i}`], arm = new THREE.Matrix4();
      upper.updateMatrix(); lower.updateMatrix();
      const from = upper.position.clone().applyMatrix4(parent);
      const elbow = lower.position.clone().applyMatrix4(arm.multiplyMatrices(parent, upper.matrix));
      const hand = B[`hand${i}`].position.clone().applyMatrix4(arm.multiply(lower.matrix));
      if (elbow.y >= floor && hand.y >= floor) continue;
      const pole = elbow.clone().sub(from);
      pole.y += Math.max(0, floor - elbow.y) * 3;
      hand.y = Math.max(hand.y, floor);
      reachFor(upper, lower, parent, hand, pole, J.upperArm, J.forearm, -1, 1, new THREE.Quaternion());
    }
  }

  // The pelvis: over the standing leg, and low enough for both feet to reach
  // the ground.
  pelvis(t) {
    const { J, gait } = this, leg = (J.thigh + J.shin) * 0.95, drop = J.body[1] - J.hip1[1];
    const [l, r] = this.feet.map((f) => this.toLocal(f.at, f.local));
    const load = clamp((this.feet[0].u < 1 ? 1 : 0) - (this.feet[1].u < 1 ? 1 : 0), -1, 1); // +1: all on the +x leg
    const mid = (l.x + r.x) / 2;
    t.px = mid + (load > 0 ? r.x - mid : load < 0 ? l.x - mid : 0) * gait.sway;
    t.pz = (this.z.kind === 'runner' ? 0.05 : 0.01);
    let y = J.body[1] - gait.crouch;
    for (const f of this.feet) {
      const heel = f.u < 1 ? 0.1 : 0.1 * Math.sin(Math.max(0, f.pitch));
      const dx = f.local.x - (f.side * J.hip1[0] + t.px), dz = f.local.z - t.pz;
      y = Math.min(y, drop + 0.085 + heel + Math.sqrt(Math.max(0.1, leg * leg - dx * dx - dz * dz)));
    }
    t.py = y;
    const ahead = clamp(r.z - l.z, -0.7, 0.7); // which foot is in front
    t.bz = load * 0.05;
    t.by = -ahead * 0.2;
    return ahead;
  }

  // Arms that are only weight: they hang straight down whatever the back does.
  hang(t, i, swing = 0, out = 0.12) {
    const s = i ? 1 : -1, back = t.bx + t.sx + t.cx;
    t[`a${i}x`] = -back + swing;
    t[`a${i}y`] = 0;
    t[`a${i}z`] = s * (out + this.width());
    t[`e${i}x`] = -0.22;
    t[`e${i}y`] = -s * 0.25;
    t[`w${i}x`] = 0.05;
    t[`w${i}z`] = 0;
  }

  // Arms held out for you, wrists slack. raise: 0 hanging .. 1 level
  reach(t, i, raise, inward = 0.1) {
    const s = i ? 1 : -1, back = t.bx + t.sx + t.cx;
    t[`a${i}x`] = -back - raise * 1.45;
    t[`a${i}y`] = s * 0.15;
    t[`a${i}z`] = s * (0.16 + this.width() * (1 - raise) - inward * raise);
    t[`e${i}x`] = -0.62 + raise * 0.3;
    t[`e${i}y`] = -s * lerp(0.25, 1.15, raise); // palms turn down
    t[`w${i}x`] = -0.1;
    t[`w${i}z`] = -s * 0.75 * raise;            // and the wrists give way
  }

  width() { const b = this.z.corpse.frame.b; return Math.max(0, b.waist - 1) * 0.45 + b.belly * 0.5; }

  // eyes on the prey, chin down
  watch(t, look, share = 0.85) {
    const back = t.bx + t.sx + t.cx + t.nx;
    t.hx = clamp((look - back) * share + 0.1, -1.05, 0.6);
    t.hy = 0;
    t.nz = this.tilt * 0.3;
    t.hz = this.tilt * 0.6 - (t.bz + t.sz + t.cz) * 0.6;
  }

  // the back, bent forward by `hunch`
  back(t, hunch, twist = 0) {
    t.bx = hunch * 0.2; t.sx = hunch * 0.42; t.cx = hunch * 0.38;
    t.sy = twist * 0.5; t.cy = twist * 0.5;
    t.sz = 0; t.cz = 0;
    t.nx = 0.2;
  }

  loose(t) { for (const i of [0, 1]) { t[`l${i}x`] = -0.1; t[`l${i}z`] = 0; t[`k${i}x`] = 0.25; } }

  // One frame. look: the pitch from the head to the prey; dist: how far away.
  // Returns true when a foot comes down.
  update(dt, { dist, look }) {
    const { z } = this, t = {}, p = z.stateT;
    this.limp = z.state === 'dying' || z.state === 'knock';
    this.listen(dt);
    if (this.start) for (const f of this.feet) this.home(f, f.at);
    this.nextTilt -= dt;
    if (this.nextTilt < 0) { // now and then the head sinks to the other side
      this.nextTilt = rand(4, 9);
      this.tilt = z.pose.headTilt * (Math.random() < 0.35 ? -0.6 : rand(0.5, 1));
    }
    this.loose(t);
    const breath = Math.sin(z.t * 1.5) * 0.02;
    let hurry = 1, landed = null;

    if (z.crawl) return this.crawl(t, dt, look);
    if (z.kind === 'ghost') return this.drift(t, dt, look, dist);
    if (z.state !== 'rise' && z.state !== 'grab') this.gripping = Math.max(0, this.gripping - dt * 6);

    const flying = z.state === 'drop' || z.state === 'vault';
    if (!flying && !['rise', 'dying', 'trip'].includes(z.state)) landed = this.step(dt, z.state === 'knock' ? 1.9 : z.state === 'attack' ? 1.4 : 1);
    if (z.state === 'walk' || z.state === 'attack') this.standing = Math.min(1, this.standing + dt * 5);
    if (z.state !== 'rise' && !flying) this.slipFeet(z.state === 'walk' ? 1.15 : 1); // a walking foot steps in time
    this.flat = z.state === 'idle' || z.state === 'throw' || z.state === 'stagger';
    const ahead = this.pelvis(t), near = smooth(11, 4.5, dist);
    this.back(t, z.hunch, z.pose.twist);
    t.cx += breath;
    t.jaw = 0.32 + near * 0.12 + Math.sin(z.t * 0.9 + z.seed) * 0.06;

    switch (z.state) {
      case 'flee': this.flee(t, ahead); look *= 0.5; hurry = { all: 1.2, a: 1.5, e: 1.5 }; break;
      case 'drop': hurry = this.tumble(t, p); break;
      case 'vault': this.vault(t, p); hurry = { all: 1.8, l: 2.2, k: 2.2, p: 1.4 }; break;
      case 'enter':
      case 'walk': {
        // shoulders trail behind the hips
        t.cy += -t.by * 1.3;
        t.sz = -t.bz * 1.2; t.cz = -t.bz * 1.6;
        if (z.kind === 'runner') {
          for (const i of [0, 1]) this.hang(t, i, 0.25 + ahead * (i ? 0.35 : -0.35), 0.2);
          if (near > 0) for (const i of [0, 1]) t[`a${i}x`] -= near * 0.95;
          t.jaw = 0.55;
        } else {
          for (const i of [0, 1]) {
            if (z.shield && !i) this.carry(t);
            else if (z.dangling[i]) this.hang(t, i, ahead * (i ? 0.22 : -0.22));
            else this.reach(t, i, clamp(0.5 + near * 0.42 + z.pose.reach[i], 0.2, 1) + Math.sin(z.t * 0.55 + z.seed + i * 2) * 0.03);
          }
        }
        break;
      }
      case 'attack': {
        // rear up slowly, then fall on you with all the weight
        const q = p / (z.kind === 'brute' ? 1.35 : 1), bite = q > 0.33;
        this.back(t, bite ? z.hunch + 0.55 : z.hunch * 0.35 - 0.1, 0);
        t.pz += bite ? 0.16 : -0.05;
        t.py -= bite ? 0.06 : 0;
        for (const i of [0, 1]) this.reach(t, i, bite ? 0.95 : 1.12, bite ? 0.3 : -0.12);
        t.jaw = bite && q > 0.47 ? 0.05 : 0.75;
        hurry = bite ? { all: 2.2, a: 3.2, e: 3.2, j: 3.5, h: 2 } : { all: 1.7, a: 2.4, e: 2.4 };
        break;
      }
      case 'scream': this.scream(t, p); hurry = 1.5; break;
      case 'grab': this.grab(t, p); look = 0; hurry = { all: 2.2, a: 2, e: 2, j: 3 }; break;
      case 'knock': {
        // thrown back: the chest first, everything else is dragged along
        const q = 1 - smooth(0.15, 0.75, p);
        this.back(t, z.hunch - 0.75 * q, 0);
        for (const i of [0, 1]) this.hang(t, i, -0.55 * q, 0.2 + 0.25 * q);
        t.jaw = 0.6;
        hurry = { all: 1.5, a: 1.8 };
        break;
      }
      case 'rise': this.rise(t, p); hurry = 1.4; break;
      case 'trip': this.trip(t, p); hurry = { all: 2, p: 2.6, b: 2.6, a: 2, e: 2 }; break;
      case 'dying': this.die(t, p); hurry = this.fallRate; break;
      case 'idle': case 'throw': case 'stagger': hurry = this.loiter(t, p); break;
    }
    if (z.state !== 'dying') {
      this.watch(t, look);
      if (z.state === 'knock') t.hx -= 0.35 * (1 - smooth(0, 0.5, p));
    }
    this.pose(t, dt, hurry);
    return landed;
  }

  // bosses stand and wait, and throw things
  loiter(t, p) {
    const { z } = this, sway = Math.sin(z.t * 0.55);
    const armed = !!z.prop;
    this.back(t, z.hunch * 0.55, z.pose.twist * 0.5);
    t.px += sway * 0.035;
    t.bz = -sway * 0.03; t.sz = sway * 0.03; t.cz = sway * 0.03;
    t.cx += Math.sin(z.t * 1.3) * 0.025;
    this.hang(t, 0, 0, 0.16);
    if (armed) { this.hang(t, 1, -0.25, 0.2); t.e1x = -1.0; t.e1y = 0; } else this.hang(t, 1, 0, 0.16);
    t.jaw = 0.25 + Math.sin(z.t * 0.8) * 0.08;
    if (z.boss === 'horror') { // nothing about it is at rest
      this.back(t, z.hunch, 0);
      t.cy = -t.by * 1.2 + Math.sin(z.t * 0.7) * 0.06;
      for (const i of [0, 1]) this.reach(t, i, 0.38 + Math.sin(z.t * 0.6 + i * 2) * 0.05, -0.25);
      t.jaw = 0.55 + Math.sin(z.t * 1.1) * 0.15;
    }
    if (z.state === 'stagger') {
      const q = Math.sin(Math.PI * clamp(p / 0.5, 0, 1));
      t.sx -= 0.3 * q; t.cx -= 0.35 * q; t.jaw = 0.8;
      return 1.8;
    }
    if (z.state === 'throw') {
      const back = t.bx + t.sx + t.cx;
      if (p < 0.38) { // wind up over the shoulder
        t.cy = -0.45; t.sy = -0.25; t.cx -= 0.2;
        t.a1x = -back - 2.6; t.a1z = 0.35; t.e1x = -1.3; t.e1y = 0;
        return { all: 1.6, a: 3, e: 3 };
      }
      t.cy = 0.4; t.sy = 0.25; t.cx += 0.3; t.sx += 0.1;
      t.a1x = -back - 0.75; t.a1z = 0.1; t.e1x = -0.25; t.e1y = 0;
      return { all: 2.6, a: 5, e: 5 };
    }
    return 0.7;
  }

  // out of the canal: hands on the edge, haul, a knee over it, stand
  rise(t, p) {
    const { z } = this;
    if (!this.grip) {
      this.grip = true; // of the edge
      for (const f of this.feet) {
        f.grip = this.home({ side: f.side, x: 0.24, z: 0.42 }, new THREE.Vector3()).setY(0.28);
        f.u = 1;
      }
    }
    this.gripping = smooth(0, 0.15, p) * (1 - smooth(1.15, 1.5, p));
    this.standing = smooth(1.2, 1.75, p);
    if (this.standing === 0) for (const f of this.feet) { this.home(f, f.at); f.behind = 0; }
    const up = smooth(0.2, 1.3, p);
    if (this.standing === 0) { t.px = 0; t.pz = 0; t.py = this.J.body[1]; }
    this.back(t, lerp(0.35, z.hunch + 0.45 * Math.sin(Math.PI * up), up), 0);
    for (const i of [0, 1]) this.reach(t, i, 0.7);
    t.l0x = lerp(-0.1, -1.1, smooth(0.55, 1.15, p)); t.k0x = lerp(0.35, 1.5, smooth(0.55, 1.15, p));
    t.l1x = 0.1; t.k1x = 0.5;
    t.jaw = 0.6;
  }

  // The living run upright, elbows bent and close to the body.
  flee(t, ahead) {
    this.back(t, 0.26, 0);
    t.cy -= t.by * 1.4;
    const back = t.bx + t.sx + t.cx;
    for (const i of [0, 1]) {
      const s = i ? 1 : -1, swing = ahead * s;
      Object.assign(t, { [`a${i}x`]: -back - 0.05 + swing * 0.75, [`a${i}y`]: 0, [`a${i}z`]: s * 0.16, [`e${i}x`]: -1.45 + swing * 0.3, [`e${i}y`]: -s * 0.35, [`w${i}x`]: 0, [`w${i}z`]: 0 });
    }
    t.jaw = 0.06 + Math.sin(this.z.t * 5) * 0.05; // out of breath
  }

  // Over the parapet or through the glass, down onto the street, and up again.
  tumble(t, p) {
    const { z, J } = this, { lean, go, land, up, end } = z.drop, stand = J.body[1];
    const over = z.diving ? 1 : smooth(lean, go, p), air = smooth(go, land, p), rising = clamp((p - up) / (end - up), 0, 1);
    const knees = 1 - smooth(0.4, 1, rising), face = Math.max(over, air) * (1 - smooth(0, 0.5, rising));
    this.standing = p < go ? (z.diving ? 0 : 1 - smooth(lean, go, p)) : smooth(0.12, 0.6, rising);
    if (this.standing < 1 || this.start) for (const f of this.feet) { this.home(f, f.at); f.u = 1; f.behind = 0; }
    const down = p < land ? air * air : 1 - 0; // the hips come down with the rest
    t.px = 0; t.by = 0; t.bz = 0;
    t.py = p < up ? lerp(stand, 0.14, down) : lerp(lerp(stand, 0.5, knees), 0.14, face);
    t.pz = 0;
    this.back(t, z.hunch, z.pose.twist * (1 - face));
    t.bx = lerp(lerp(t.bx, 0.35, p < land ? 0 : knees), 1.45, face);
    t.sx = lerp(t.sx, -0.12, face); t.cx = lerp(t.cx, -0.16, face);
    t.jaw = 0.7;
    const flat = p >= land - 0.1 && p < up ? 1 : 0;
    for (const i of [0, 1]) {
      const s = i ? 1 : -1;
      this.reach(t, i, lerp(0.55, 1.05, over));
      if (flat) { t[`a${i}x`] = -2.5; t[`a${i}z`] = s * 0.4; t[`e${i}x`] = -0.5; }
      else if (rising > 0) t[`a${i}x`] = lerp(t[`a${i}x`], -1.35 - (t.bx + t.sx + t.cx) * 0.25, face); // pushes itself up
      t[`l${i}x`] = lerp(0.15 + i * 0.25, 0.1, down); t[`k${i}x`] = lerp(0.5 + i * 0.3, 0.12, down);
    }
    return p < land ? { all: 1.6, b: 1.2, a: 1.8 } : p < up ? { all: 2.6, p: 2.4, h: 2 } : 1.2;
  }

  // Hands on the shoulders of whoever is in front, knees up, over.
  vault(t, p) {
    const { z, J } = this, q = clamp(p / 0.95, 0, 1), tuck = smooth(0, 0.35, q) * (1 - smooth(0.6, 1, q));
    this.standing = q < 0.12 ? 1 - q / 0.12 : smooth(0.8, 1, q);
    if (q >= 0.12) for (const f of this.feet) { this.home(f, f.at); f.u = 1; f.behind = 0; }
    t.px = 0; t.pz = 0; t.bz = 0; t.by = 0;
    t.py = J.body[1] - 0.05 - 0.14 * smooth(0.75, 1, q);
    this.back(t, z.hunch + 0.55 * tuck, 0);
    for (const i of [0, 1]) {
      this.reach(t, i, lerp(0.45, 0.6, tuck));
      t[`l${i}x`] = lerp(-0.2, -1.25 + i * 0.3, tuck); t[`k${i}x`] = lerp(0.4, 1.5, tuck); t[`l${i}z`] = (i ? 1 : -1) * 0.25 * tuck;
    }
    t.jaw = 0.7;
  }

  // the arm behind the shield
  carry(t) {
    const back = t.bx + t.sx + t.cx;
    Object.assign(t, { a0x: -back - 0.75, a0y: 0, a0z: -0.12, e0x: -1.2, e0y: 0.5, w0x: 0, w0z: 0 });
  }

  // Bent backwards, everything she has left comes out of her mouth.
  scream(t, p) {
    const { z } = this, k = smooth(0, 0.5, p) * (1 - smooth(7.4, 8, p)), shiver = Math.sin(z.t * 9) * 0.02 * k;
    this.back(t, lerp(z.hunch, -0.45, k), 0);
    t.cx += shiver; t.sz = shiver;
    t.jaw = lerp(0.3, 1.15, k);
    for (const i of [0, 1]) this.hang(t, i, 0.3 * k, 0.12 + 0.4 * k);
  }

  // Nothing touches the ground and nothing is in a hurry.
  drift(t, dt, look, dist) {
    const { z } = this, p = z.stateT, near = smooth(9, 3, dist), slow = Math.sin(z.t * 0.8 + z.seed);
    this.standing = 0;
    this.gripping = 0;
    this.flat = true;
    t.px = 0; t.pz = 0; t.py = this.J.body[1];
    this.back(t, 0.25 + near * 0.2, z.pose.twist);
    t.bz = slow * 0.05;
    t.by = 0;
    for (const i of [0, 1]) {
      this.reach(t, i, 0.35 + near * 0.6 + slow * (i ? 0.05 : -0.05));
      t[`l${i}x`] = 0.32 + i * 0.16 + slow * 0.06; t[`l${i}z`] = 0; t[`k${i}x`] = 0.45 + i * 0.2;
    }
    t.jaw = 0.35 + near * 0.5;
    if (z.state === 'attack') { this.back(t, 0.75, 0); t.jaw = 1; }
    if (z.state === 'knock') this.back(t, -0.5, 0);
    if (z.state === 'dying') {
      this.back(t, -0.3, 0);
      for (const i of [0, 1]) { t[`a${i}x`] = -2.7; t[`a${i}z`] = (i ? 1 : -1) * 0.35; t[`e${i}x`] = -0.2; }
      t.hx = -0.5; t.hy = 0; t.hz = 0; t.nz = 0; t.jaw = 0.9;
    } else this.watch(t, look);
    this.pose(t, dt, z.state === 'walk' ? 0.8 : 1.4);
    return null;
  }

  // Got you. Bent over you, hands in your collar, mouth open.
  grab(t, p) {
    const { z } = this;
    this.grip = true;
    this.feet.forEach((f, i) => { f.grip = z.clutch.hands[i]; this.home(f, f.at); f.u = 1; });
    t.px = 0; t.bz = 0; t.by = 0;
    this.gripping = Math.max(this.gripping, smooth(0, 0.35, p));
    this.back(t, 0.62, z.pose.twist * 0.5);
    for (const i of [0, 1]) this.reach(t, i, 1);
    t.jaw = 0.18 + 0.75 * (z.clutch.snap ?? 0);
  }

  // One leg is gone: onto the knee, onto the belly, hands out to break the fall.
  trip(t, p) {
    const J = this.J, knees = smooth(0, 0.36, p), face = smooth(0.24, 0.85, p) ** 1.2;
    this.flat = true;
    t.py = lerp(lerp(J.body[1], 0.5, knees), 0.14, face);
    t.pz = 0.3 * knees + 0.35 * face;
    t.bx = lerp(0.1 * knees, 1.42, face); t.sx = lerp(0.3 * knees, -0.22, face); t.cx = lerp(0.25 * knees, -0.3, face);
    t.nx = lerp(0.1, -0.3, face);
    t.bz = this.missing * 0.35 * knees * (1 - face);
    t.jaw = 0.7;
    this.standing = 1 - smooth(0.4, 0.8, p);
    for (const i of [0, 1]) { this.reach(t, i, lerp(0.75, 1.1, face)); t[`l${i}x`] = 0.12; t[`k${i}x`] = 0.1; }
  }

  // From now on it moves on its hands. The group catches up with the body.
  goDown() {
    const { z, unit, now } = this, g = z.group, ahead = now.pz * unit;
    g.position.x += Math.sin(g.rotation.y) * ahead;
    g.position.z += Math.cos(g.rotation.y) * ahead;
    this.lastAt.copy(g.position);
    now.pz = 0;
    this.gait = GAITS.crawler;
    this.standing = 0;
    this.grip = false;
    for (const f of this.feet) { Object.assign(f, { x: 0.19, z: 0.66, u: 1, lift: 0 }); this.home(f, f.at); }
  }

  // Legs give way and the rest follows. Some go over backwards, some crumple
  // onto their knees and then their face.
  die(t, p) {
    const { z } = this;
    if (!this.fall) {
      this.fall = z.kind === 'runner' || (z.kind !== 'bloater' && !z.isBoss && Math.random() < 0.45) ? 'forward' : 'back';
      this.lean = rand(-0.25, 0.25);
      this.gripping = 0;
      this.standing = 1;
      this.floppy = [rand(0.5, 1.1), rand(0.5, 1.1)];
      for (const f of this.feet) if (f.u < 1) { f.u = 1; f.lift = 0; f.at.setY(0); }
      this.push({ cx: -2.5, sx: -1.5, bx: -0.8, hx: -3, cy: rand(-2, 2) });
    }
    this.flat = true;
    const J = this.J, stand = J.body[1], lying = 0.12 * Math.max(1, z.corpse.frame.b.waist);
    t.hz = this.lean * 2; t.hy = this.lean; t.nz = this.lean; t.jaw = 0.75;
    if (this.fall === 'back') {
      const a = (Math.PI / 2) * smooth(-0.12, 0.85, p) ** 1.5; // like a felled tree, but the knees fold
      t.py = Math.max(lying, Math.cos(a) * (stand - 0.12 * Math.sin(a) * 2));
      t.pz = -Math.sin(a) * 0.5;
      t.bx = -a * 0.98; t.sx = 0.12 * Math.sin(2 * a); t.cx = 0.18 * Math.sin(2 * a);
      t.nx = 0.1; t.hx = 0.25 * Math.sin(2 * a) - 0.1;
      this.splay = 0.9 * smooth(0.5, 1, p);
      this.kneesUp = Math.sin(a);
      // arms are left behind in the air, then flop out to the sides
      const flop = smooth(0.25, 0.9, p);
      for (const i of [0, 1]) {
        const s = i ? 1 : -1;
        t[`a${i}x`] = lerp(-0.5, 0.02, flop); t[`a${i}y`] = 0; t[`a${i}z`] = s * lerp(0.3, this.floppy[i] + 0.2, flop);
        t[`e${i}x`] = lerp(-0.6, -0.15, flop); t[`e${i}y`] = 0; t[`w${i}x`] = 0; t[`w${i}z`] = 0;
      }
    } else {
      const knees = smooth(0, 0.42, p), face = smooth(0.32, 0.88, p) ** 1.3;
      t.py = lerp(lerp(stand, 0.5, knees), lying, face);
      t.pz = 0.33 * knees + 0.4 * face;
      t.bx = lerp(-0.12 * knees, 1.5, face); t.sx = lerp(0.25 * knees, 0.02, face); t.cx = lerp(0.3 * knees, -0.02, face);
      t.nx = 0.1; t.hx = lerp(0.4, -0.1, face);
      this.splay = 1.4 * face;
      this.kneesUp = 0;
      for (const i of [0, 1]) {
        const s = i ? 1 : -1;
        // one arm may be caught ahead of the body, the other trails along it
        const caught = this.floppy[i] > 0.8;
        t[`a${i}x`] = lerp(-0.1, caught ? -2.7 : 0.05, face); t[`a${i}y`] = 0; t[`a${i}z`] = s * lerp(0.15, caught ? 0.5 : 0.3, face);
        t[`e${i}x`] = lerp(-0.2, caught ? -0.6 : -0.12, face); t[`e${i}y`] = 0; t[`w${i}x`] = 0; t[`w${i}z`] = 0;
      }
    }
    t.px = this.now.px; t.bz = this.lean * 0.3; t.by = this.lean * 0.5; t.sz = this.lean * 0.4; t.cz = this.lean * 0.4; t.sy = 0; t.cy = this.lean;
    this.fallRate = { all: 2, p: 2.6, b: 2.6, a: 1.7, e: 1.7, h: 1.5 };
  }

  // feet that can no longer be reached are dragged along
  slipFeet(slack = 1) {
    if (this.start) return;
    const { J, now, unit, z } = this, g = z.group, far = (J.thigh + J.shin) * 0.97 * slack, drop = J.body[1] - J.hip1[1] + 0.13;
    for (const f of this.feet) {
      const p = this.toLocal(f.at, v5), dx = p.x - (now.px + f.side * J.hip1[0]), dz = p.z - now.pz, dy = now.py - drop;
      const d = Math.hypot(dx, dz), most = Math.sqrt(Math.max(0.05, far * far - dy * dy));
      if (d <= most) continue;
      const k = 1 - most / d, c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
      f.at.x -= (dx * c + dz * s) * k * unit;
      f.at.z -= (-dx * s + dz * c) * k * unit;
    }
  }

  // Legless: one hand ahead, get a hold, drag the rest after it.
  crawl(t, dt, look) {
    const { z } = this, dying = z.state === 'dying', p = z.stateT;
    const landed = dying ? null : this.step(dt, z.state === 'knock' ? 1.5 : 1);
    if (!dying) this.gripping = Math.min(1, this.gripping + dt * 2.5);
    const [l, r] = this.feet, high = (r.lift - l.lift) / 0.07, bite = z.state === 'attack';
    const ahead = clamp(this.toLocal(r.at, v2).z - this.toLocal(l.at, v3).z, -0.6, 0.6);
    const rear = bite ? (p < 0.33 ? 1 : 0.25) : 0;
    t.px = 0; t.pz = 0; t.py = 0.14;
    t.bx = 1.42 - rear * 0.12; t.by = 0; t.bz = -ahead * 0.16;
    t.sx = -0.22 - rear * 0.25; t.sy = ahead * 0.12; t.sz = ahead * 0.28;
    t.cx = -0.3 - rear * 0.3; t.cy = high * 0.1; t.cz = ahead * 0.2;
    t.nx = -0.3;
    t.jaw = bite ? (p > 0.47 ? 0.05 : 0.8) : 0.4;
    for (const i of [0, 1]) {
      this.reach(t, i, 0.9);
      t[`l${i}x`] = 0.12; t[`l${i}z`] = (i ? 1 : -1) * 0.1 + ahead * 0.2; t[`k${i}x`] = 0;
    }
    this.watch(t, look, 0.95);
    let hurry = bite ? 2 : 1;
    if (dying) {
      for (const f of this.feet) { f.u = 1; f.lift *= Math.exp(-dt * 12); } // the hands keep their last hold
      t.sx = 0.05; t.cx = 0.08; t.nx = 0.1; t.hx = 0.05; t.hz = this.tilt; t.py = 0.12; t.bx = 1.52;
      for (const i of [0, 1]) { t[`a${i}x`] = -3; }
      hurry = 1.6;
    }
    this.pose(t, dt, hurry);
    return landed;
  }
}
