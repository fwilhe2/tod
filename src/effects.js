// One-off objects that fly through the scene and vanish: tracers, shells, shot-off
// limbs, shock rings, score popups. Mass particles are in fx.js.
import * as THREE from 'three';
import { Arcs } from './arcs.js';
import { shaded } from './pistol.js';

function rand(a, b) { return a + Math.random() * (b - a); }

const BULLET_GEO = new THREE.CapsuleGeometry(0.03, 0.55, 3, 6);
const SHELL_GEO = new THREE.CylinderGeometry(0.008, 0.008, 0.032, 10).rotateX(Math.PI / 2);
const RING_GEO = new THREE.RingGeometry(0.3, 0.38, 28);
const BULLET_SPEED = 75;

export class Effects {
  constructor(scene, camera, gun, fx) {
    this.scene = scene;
    this.camera = camera;
    this.gun = gun;
    this.fx = fx;
    this.arcs = new Arcs(scene);
    this.live = []; // {kind, obj, life, ttl, vel?}
    this.hotTracers = false; // double-score tint
  }

  // rip a detached body part into the world as tumbling debris
  fling(part, power = 1) {
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    part.getWorldPosition(pos);
    part.getWorldQuaternion(quat);
    part.getWorldScale(scl);
    part.parent.remove(part);
    part.position.copy(pos);
    part.quaternion.copy(quat);
    part.scale.copy(scl);
    this.scene.add(part);
    this.live.push({
      kind: 'limb', obj: part, life: 0, ttl: rand(0.9, 1.4), keepMats: true,
      baseScale: scl.clone(), spin: rand(6, 15),
      vel: new THREE.Vector3(rand(-2.5, 2.5) * power, rand(2, 4.5) * power, rand(-2.5, 2.5) * power),
    });
    this.gore(pos, 10, 0.6);
  }

  // glowing tracer round that flies from the muzzle to the target's head
  tracer(z) {
    const start = this.gun.muzzleWorldPos(new THREE.Vector3());
    const end = z.headWorldPos(new THREE.Vector3());
    end.x += rand(-0.12, 0.12);
    end.y += rand(-0.1, 0.1);
    const dir = end.clone().sub(start);
    const dist = dir.length();
    dir.normalize();
    const m = new THREE.Mesh(BULLET_GEO, new THREE.MeshBasicMaterial({
      color: this.hotTracers ? 0xe0a0ff : 0xffe9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.position.copy(start);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.scene.add(m);
    this.live.push({
      kind: 'bullet', obj: m, life: 0, ttl: dist / BULLET_SPEED,
      vel: dir.multiplyScalar(BULLET_SPEED), end, metal: !!z.isFloater || !!z.shield || !!z.thin,
    });
  }

  // where the bullet lands: sparks, a spurt out the back, red mist, a flash
  impact(pos, dir, metal) {
    this.fx.spark(pos, 9, 0xffc870, 6);
    if (!metal) {
      this.fx.spray(pos, dir, 9, 0.7);
      this.fx.puff(pos, { color: 0x6a0808, size: 0.25, grow: 2.5, ttl: 0.5, opacity: 0.5 });
    }
    this.fx.impactLight(pos, 0.6);
  }

  shell() {
    const m = new THREE.Mesh(SHELL_GEO, shaded(new THREE.MeshStandardMaterial({
      color: 0xd8a848, metalness: 1, roughness: 0.25, envMap: this.gun.envMap ?? null, transparent: true,
    })));
    this.gun.ejectWorldPos(m.position);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const vel = right.multiplyScalar(rand(1.2, 2.2)).addScaledVector(up, rand(1.6, 2.6));
    this.scene.add(m);
    this.live.push({ kind: 'shell', obj: m, life: 0, ttl: 0.9, vel, spin: rand(10, 22) });
  }

  ring(pos, color = 0xffd479, flat = false) {
    const m = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({
      color, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    }));
    m.position.copy(pos);
    if (flat) m.rotation.x = -Math.PI / 2;
    else m.lookAt(this.camera.position);
    this.scene.add(m);
    this.live.push({ kind: 'ring', obj: m, life: 0, ttl: 0.35 });
  }

  popup(text, pos, color = '#ffd479', glow = 'rgba(255,180,60,0.9)') {
    const cv = document.createElement('canvas');
    const c = cv.getContext('2d');
    const font = 'bold 48px "Courier New", monospace';
    c.font = font;
    cv.width = Math.ceil(c.measureText(text).width) + 24;
    cv.height = 64;
    c.font = font;
    c.textBaseline = 'middle';
    c.lineWidth = 6;
    c.strokeStyle = 'rgba(0,0,0,0.8)';
    c.strokeText(text, 12, 32);
    c.shadowColor = glow;
    c.shadowBlur = 10;
    c.fillStyle = color;
    c.fillText(text, 12, 32);
    const tex = new THREE.CanvasTexture(cv);
    const m = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthTest: false,
    }));
    m.position.copy(pos);
    m.position.y += 0.5;
    m.scale.set(cv.width / 80, 0.8, 1);
    m.renderOrder = 11;
    m.layers.set(1); // never in the puddles
    this.scene.add(m);
    this.live.push({ kind: 'popup', obj: m, life: 0, ttl: 0.9, ownMap: true });
  }

  gore(pos, n = 26, force = 1) {
    this.fx.spray(pos, null, n, force);
    this.fx.gibs(pos, Math.ceil(n / 7), force);
    this.fx.puff(pos, { color: 0x5a0606, size: 0.35 * force, grow: 3, ttl: 0.9, opacity: 0.45 });
  }

  bloodPool(pos) {
    this.fx.splat(pos, rand(1.6, 2.4), 1.4);
  }

  // blood pumping from the neck stump for a moment after decapitation
  fountain(z, ttl = 0.6) {
    this.live.push({ kind: 'fountain', zombie: z, life: 0, ttl });
  }

  update(dt) {
    this.arcs.update(dt, this.camera.position, this.fx.calm);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const fx = this.live[i];
      fx.life += dt;
      const p = fx.life / fx.ttl;
      switch (fx.kind) {
        case 'bullet':
          fx.obj.position.addScaledVector(fx.vel, dt);
          if (p >= 1) this.impact(fx.end, fx.vel.clone().normalize(), fx.metal);
          break;
        case 'fountain': {
          const z = fx.zombie;
          if (!z.dead) {
            const neck = new THREE.Vector3(), up = new THREE.Vector3();
            z.neckWorldPos(neck, up);
            this.fx.spray(neck, up.multiplyScalar(1.4 * (1 - p)), 3, 0.5);
          }
          break;
        }
        case 'shell':
          fx.vel.y -= 14 * dt;
          fx.obj.position.addScaledVector(fx.vel, dt);
          fx.obj.rotation.x += fx.spin * dt;
          fx.obj.rotation.z += fx.spin * 0.7 * dt;
          fx.obj.material.opacity = 1 - p * p;
          break;
        case 'ring':
          fx.obj.scale.setScalar(1 + p * 5);
          fx.obj.material.opacity = 0.55 * (1 - p) * (1 - p);
          break;
        case 'popup':
          fx.obj.position.y += 1.5 * dt;
          fx.obj.material.opacity = 1 - p * p;
          break;
        case 'limb': // a shot-off body part tumbling through the night
          fx.vel.y -= 11 * dt;
          fx.obj.position.addScaledVector(fx.vel, dt);
          fx.obj.rotation.x += fx.spin * dt;
          fx.obj.rotation.y += fx.spin * 0.6 * dt;
          if (Math.random() < 0.3) this.fx.spray(fx.obj.position, null, 1, 0.2); // drips as it flies
          if (fx.obj.position.y < 0.08) {
            if (fx.vel.y < -2) this.fx.splat(fx.obj.position, rand(0.3, 0.5));
            fx.obj.position.y = 0.08;
            fx.vel.set(fx.vel.x * 0.4, Math.abs(fx.vel.y) > 1.5 ? -fx.vel.y * 0.25 : 0, fx.vel.z * 0.4);
          }
          if (p > 0.75) fx.obj.scale.copy(fx.baseScale).multiplyScalar(Math.max(0.001, 1 - (p - 0.75) / 0.25));
          break;
      }
      if (fx.life >= fx.ttl) {
        if (!fx.obj) { this.live.splice(i, 1); continue; }
        this.scene.remove(fx.obj);
        if (!fx.keepMats) { // limbs borrow their zombie's materials
          if (fx.ownGeo) fx.obj.geometry.dispose();
          if (fx.ownMap) fx.obj.material.map.dispose();
          fx.obj.material?.dispose();
        }
        this.live.splice(i, 1);
      }
    }
  }
}
