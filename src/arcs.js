// Electric arcs: jagged ribbons between two points that find a new way every
// few frames and are gone in a blink.
import * as THREE from 'three';

const POINTS = 11, LIVE = 14;
const rand = (a, b) => a + Math.random() * (b - a);
const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

export class Arcs {
  constructor(scene) {
    this.scene = scene;
    this.pool = Array.from({ length: LIVE }, () => {
      const g = new THREE.BufferGeometry(), index = [];
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
      for (let i = 0; i < POINTS - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      g.setIndex(index);
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x6ac8ff).multiplyScalar(1.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, from: new THREE.Vector3(), to: new THREE.Vector3(), life: 0, ttl: 1, width: 0.04, redraw: 0 };
    });
    this.next = 0;
  }

  strike(from, to, { ttl = 0.22, width = 0.035 } = {}) {
    const arc = this.pool[this.next];
    this.next = (this.next + 1) % LIVE;
    arc.from.copy(from);
    arc.to.copy(to);
    Object.assign(arc, { life: 0, ttl, width, redraw: 0 });
    arc.mesh.visible = true;
  }

  update(dt, eye, calm) {
    for (const arc of this.pool) {
      if (!arc.mesh.visible) continue;
      arc.life += dt;
      if (arc.life >= arc.ttl) { arc.mesh.visible = false; continue; }
      arc.mesh.material.opacity = (1 - arc.life / arc.ttl) * (calm ? 0.35 : 1);
      arc.redraw -= dt;
      if (arc.redraw > 0) continue;
      arc.redraw = calm ? 9 : 0.045;
      this.draw(arc, eye);
    }
  }

  draw({ mesh, from, to, width }, eye) {
    const at = mesh.geometry.attributes.position, length = from.distanceTo(to), stray = length * 0.07 + 0.04;
    _d.copy(to).sub(from).normalize();
    for (let i = 0; i < POINTS; i++) {
      const u = i / (POINTS - 1), loose = Math.sin(Math.PI * u) ** 0.6 * stray;
      _p.lerpVectors(from, to, u).add(_v.set(rand(-loose, loose), rand(-loose, loose), rand(-loose, loose)));
      // as thick on screen at the muzzle as down the street
      const thick = width * Math.min(2, _v.copy(_p).sub(eye).length() / 8);
      _s.crossVectors(_d, _v).normalize().multiplyScalar(thick * (0.35 + 0.65 * Math.sin(Math.PI * u)));
      at.setXYZ(i * 2, _p.x + _s.x, _p.y + _s.y, _p.z + _s.z);
      at.setXYZ(i * 2 + 1, _p.x - _s.x, _p.y - _s.y, _p.z - _s.z);
    }
    at.needsUpdate = true;
  }
}
