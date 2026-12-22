import * as THREE from 'three';
import { buildPistol, BORE, MM, MUZZLE } from './pistol.js';

// The field keyboard's sidearm, bottom-right of frame: how it aims, kicks and
// flashes. What it looks like is in pistol.js.

const REAR = 0.075; // the back of the slide
const TRAVEL = 36;  // how far the slide comes back, in mm

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const VOLT = new THREE.Color(0x40a8ff);

function flashTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const glow = (r, inner, outer) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    return g;
  };
  c.translate(64, 64);
  c.fillStyle = glow(60, 'rgba(255,170,70,0.4)', 'rgba(255,110,20,0)');
  c.fillRect(-64, -64, 128, 128);
  // tongues of burning powder, no two alike
  for (const [turn, long, wide] of [[0.2, 60, 9], [1.35, 44, 11], [2.5, 56, 8], [3.5, 40, 12], [4.4, 62, 9], [5.4, 46, 10]]) {
    c.save();
    c.rotate(turn);
    c.fillStyle = glow(long, 'rgba(255,240,200,0.95)', 'rgba(255,130,40,0)');
    c.beginPath();
    c.moveTo(0, -wide / 2);
    c.quadraticCurveTo(long * 0.45, -wide, long, 0);
    c.quadraticCurveTo(long * 0.45, wide, 0, wide / 2);
    c.fill();
    c.restore();
  }
  c.fillStyle = glow(20, 'rgba(255,255,245,1)', 'rgba(255,220,150,0)');
  c.fillRect(-20, -20, 40, 40);
  return new THREE.CanvasTexture(cv);
}

// Workshop-style environment for the metal to reflect: a dark room with a
// warm lamp strip, a cold window and a dim floor bounce. Rendered to a PMREM.
export function makeGunEnv(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x05070c);
  const panel = (color, k, w, h, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.copy(pos);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  panel(0xffa860, 6, 6, 1.2, new THREE.Vector3(6, 4, -6));   // sodium lamps up the street
  panel(0xffb070, 3, 3, 3, new THREE.Vector3(-7, 2, -2));     // lit window
  panel(0x9fb4ff, 2.2, 14, 4, new THREE.Vector3(0, 9, 2));    // overcast moonlit sky
  panel(0x30241c, 1, 20, 20, new THREE.Vector3(0, -8, 0));    // wet street bounce
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.02).texture;
  pmrem.dispose();
  return tex;
}

export class Gun {
  constructor(camera) {
    const g = new THREE.Group();
    this.group = g;
    this.basePos = new THREE.Vector3(0.33, -0.245, -0.66);
    g.position.copy(this.basePos);
    g.rotation.y = -0.07;
    camera.add(g);

    this.pistol = buildPistol();
    this.pistol.group.position.set(0, 0.034, REAR);
    g.add(this.pistol.group);
    this.cellMat = this.pistol.cell;

    // ---- muzzle flash ----
    this.muzzle = new THREE.Group();
    this.muzzle.position.set(0, 0.034 + BORE * MM, REAR - (MUZZLE + 6) * MM);
    g.add(this.muzzle);
    const tex = flashTexture();
    this.flashPlanes = [];
    for (let i = 0; i < 2; i++) {
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.36, 0.36),
        new THREE.MeshBasicMaterial({
          map: tex, color: 0x9a9a9a, transparent: true, blending: THREE.AdditiveBlending,
          depthWrite: false, side: THREE.DoubleSide,
        })
      );
      plane.rotation.y = i * Math.PI / 2;
      this.muzzle.add(plane);
      this.flashPlanes.push(plane);
    }
    this.flashLight = new THREE.PointLight(0xffc866, 0, 9, 1.6);
    this.muzzle.add(this.flashLight);

    // small fill light so the metal and glove read against the dark street
    const fill = new THREE.PointLight(0xb8bcd0, 6, 3.5, 1.5);
    fill.position.set(-0.2, 0.5, 0.25);
    g.add(fill);

    // ejection port reference point (shells spawn here, in world space)
    this.eject = new THREE.Object3D();
    this.eject.position.set(0.03, 0.09, REAR - 108 * MM);
    g.add(this.eject);

    this.recoil = 0;
    this.flashLife = 0;
    this.calm = false; // dim the muzzle flash, it strobes at typing speed
    // aim swing toward whatever we're currently shooting at (camera-space)
    this.baseYaw = -0.07;
    this.aimYaw = 0;
    this.aimPitch = 0;
    this.wantYaw = 0;
    this.wantPitch = 0;
    this.setFlash(0);
  }

  // point the barrel at a target given in camera-local space; null = rest pose
  aimAt(local) {
    if (!local) { this.wantYaw = 0; this.wantPitch = 0; return; }
    const dx = local.x - this.basePos.x;
    const dy = local.y - this.basePos.y;
    const dz = local.z - this.basePos.z;
    const flat = Math.hypot(dx, dz) || 1e-6;
    // barrel rests along -Z, so undo the stylistic base yaw to get a true lead
    this.wantYaw = clamp(Math.atan2(-dx, -dz) - this.baseYaw, -0.55, 0.55);
    this.wantPitch = clamp(Math.atan2(dy, flat), -0.4, 0.4);
  }

  fire() {
    this.recoil = 1;
    this.flashLife = 1;
    this.muzzle.rotation.z = Math.random() * Math.PI;
    this.flashScale = 0.8 + Math.random() * 0.7;
  }

  // reflections for the metal, from makeGunEnv()
  setEnv(env) {
    this.envMap = env;
    for (const m of this.pistol.metals) { m.envMap = env; m.needsUpdate = true; }
  }

  muzzleWorldPos(out) { return this.muzzle.getWorldPosition(out); }
  ejectWorldPos(out) { return this.eject.getWorldPosition(out); }

  setFlash(k) {
    if (this.calm) k *= 0.25;
    for (const p of this.flashPlanes) {
      p.visible = k > 0;
      p.material.opacity = k;
      p.scale.setScalar((this.flashScale ?? 1) * (0.7 + k * 0.5));
    }
    this.flashLight.intensity = (this.dark ? 60 : 40) * k;
    this.flashLight.distance = this.dark ? 26 : 9;
  }

  update(dt, time) {
    this.recoil *= Math.exp(-dt * 13);
    this.flashLife = Math.max(0, this.flashLife - dt / (this.dark ? 0.13 : 0.065)); // in the dark, the eye holds on to it
    this.setFlash(this.flashLife);

    // swing onto the current target instead of snapping
    const k = 1 - Math.exp(-dt * 9);
    this.aimYaw += (this.wantYaw - this.aimYaw) * k;
    this.aimPitch += (this.wantPitch - this.aimPitch) * k;

    const r = this.recoil;
    // idle sway + breathing bob, then recoil kick back and up
    this.group.position.set(
      this.basePos.x + Math.sin(time * 1.7) * 0.006,
      this.basePos.y + Math.sin(time * 2.3) * 0.007 + r * 0.02,
      this.basePos.z + r * 0.09
    );
    this.group.rotation.x = -r * 0.22 + this.aimPitch;
    this.group.rotation.y = this.baseYaw + this.aimYaw;
    this.group.rotation.z = Math.sin(time * 1.3) * 0.008 + r * 0.03 - this.aimYaw * 0.25;
    // the slide is back at once and takes a moment to return, and with it the
    // hammer is cocked again
    const { slide, hammer, trigger } = this.pistol;
    slide.position.z = TRAVEL * Math.min(1, r * 1.3);
    hammer.rotation.x = 0.35 - 0.95 * Math.min(1, Math.max(0, r - 0.75) * 4) + 0.5 * Math.min(1, r * 2) * (r < 0.75 ? 1 : 0);
    trigger.rotation.x = 0.3 * Math.min(1, r * 1.6);
    this.pistol.show(this.kills ?? 0);
    // the cell breathes, and surges on each shot
    this.cellMat.emissiveIntensity = 1.6 + Math.sin(time * 3.1) * 0.4 + Math.sin(time * 17) * 0.1 + this.flashLife * 1.5;
    // overdrive: the whole rig hums blue
    const volt = this.volt ?? 0;
    this.cellMat.emissive.setHex(0xffa030).lerp(VOLT, volt);
    this.cellMat.emissiveIntensity += volt * (3 + Math.sin(time * 41) * 1.5);
    this.flashLight.color.setHex(0xffc866).lerp(VOLT, volt);
  }
}
