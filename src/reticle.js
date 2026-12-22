import * as THREE from 'three';

// Lock-on reticle: four corner brackets that spin slowly around the target's
// head and snap tight on every hit
function makeReticle() {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  c.strokeStyle = '#fff';
  c.lineWidth = 7;
  c.lineCap = 'round';
  const m = 14, l = 30;
  for (const [x, y, dx, dy] of [[m, m, 1, 1], [S - m, m, -1, 1], [m, S - m, 1, -1], [S - m, S - m, -1, -1]]) {
    c.beginPath();
    c.moveTo(x, y + dy * l); c.lineTo(x, y); c.lineTo(x + dx * l, y);
    c.stroke();
  }
  c.fillStyle = '#fff';
  c.beginPath(); c.arc(S / 2, S / 2, 4, 0, Math.PI * 2); c.fill();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(cv), color: new THREE.Color(0xffb84a).multiplyScalar(1.4),
    transparent: true, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0.85,
  }));
  sprite.renderOrder = 9;
  sprite.visible = false;
  return sprite;
}

export class Reticle {
  constructor(scene) {
    this.sprite = makeReticle();
    this.pulse = 0; // 1 → 0 after a hit
    scene.add(this.sprite);
  }

  // ride the head of target z, hide without one
  update(dt, time, z, camPos) {
    const on = z && !z.dead && z.state !== 'dying' && (z.isFloater || z.head.parent);
    this.sprite.visible = !!on;
    if (!on) return;
    const head = z.headWorldPos(new THREE.Vector3());
    this.pulse *= Math.exp(-dt * 10);
    this.sprite.position.copy(head);
    this.sprite.scale.setScalar((z.isBoss ? 1.5 : 0.85) * (1 - this.pulse * 0.3) * Math.max(1, head.distanceTo(camPos) / 14));
    this.sprite.material.rotation = time * 0.9;
  }
}
