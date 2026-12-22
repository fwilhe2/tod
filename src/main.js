import * as THREE from 'three';
import '@fontsource/press-start-2p/400.css';
import '@fontsource/metal-mania/400.css';
import { buildWorld } from './world.js';
import { Game } from './game.js';
import { Gun, makeGunEnv } from './gun.js';
import { Zombie } from './zombie.js';
import { chores } from './corpse.js';
import { Sfx } from './audio.js';
import { createPost } from './post.js';
import { NO_REFLECT_LAYER } from './reflect.js';
import { FIGHTS } from './levels.js';

const app = document.getElementById('app');

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 400);
camera.position.set(0, 1.6, 0);
scene.add(camera); // the gun rides on the camera

// the agent's shoulder lamp: lights the faces of whatever is coming and
// sweeps a cold glint across the puddles
const shoulderLamp = new THREE.SpotLight(0xe0e2f0, 0, 42, 0.5, 0.9, 1.4);
shoulderLamp.position.set(0.45, 0.3, 0.1);
shoulderLamp.target.position.set(-0.3, -1.3, -12);
camera.add(shoulderLamp, shoulderLamp.target);

const sfx = new Sfx();
const world = buildWorld(scene, sfx, renderer);
const gun = new Gun(camera);
const metalEnv = makeGunEnv(renderer);
gun.setEnv(metalEnv);
Zombie.env = metalEnv;
world.env = metalEnv;
// the first-person gun lives on its own layer so puddles don't reflect it
camera.layers.enable(NO_REFLECT_LAYER);
gun.group.traverse((o) => { if (o.isMesh) o.layers.set(NO_REFLECT_LAYER); });
const game = new Game(scene, camera, sfx, gun);
game.world = world;
game.lamp = shoulderLamp;
if (new URLSearchParams(location.search).has('debug')) window.game = game;

// glow pipeline: muzzle flashes, tracers, eyes, lamps, lightning all bloom,
// then a film-stock grade pass on top
const post = createPost(renderer, scene, camera);
game.post = post;
game.applyEffects();
if (window.game) Object.assign(window, { renderer, world, post, scene, gun, __mods: { Zombie, FIGHTS } });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.resize(window.innerWidth, window.innerHeight);
  world.mirror.resize();
});

// Adaptive quality: if frames run long for a few seconds, render at a lower
// resolution (80%, then 64%).
const quality = { level: 0, slowT: 0, ema: 1 / 60 };
if (new URLSearchParams(location.search).has('fixedq')) quality.level = 2; // for benchmarking
function watchFrameRate(dt) {
  quality.ema += (dt - quality.ema) * 0.05;
  quality.slowT = quality.ema > 1 / 42 ? quality.slowT + dt : 0;
  if (quality.slowT < 3 || quality.level >= 2) return;
  quality.level++;
  quality.slowT = 0;
  renderer.setPixelRatio(renderer.getPixelRatio() * 0.8);
  post.resize(window.innerWidth, window.innerHeight);
  world.mirror.resize();
}

// Sculpt the horde while the machine pretends to boot, a piece at a time. The
// last piece shows a ghoul to the renderer once, out of sight, so that its
// shaders are ready when the first real one turns the corner.
const pending = chores();
let understudy = null;
pending.push(() => {
  understudy = new Zombie('', 0, -8, 0, { special: 'coffee' });
  understudy.group.position.y = -60;
  understudy.label.visible = false;
  scene.add(understudy.group);
});
pending.push(() => { // see-through skin is another shader
  const ghost = new Zombie('', 1, -8, 0, { kind: 'ghost' });
  ghost.label.visible = false;
  ghost.group.position.set(0, 0, -1);
  understudy.group.add(ghost.group);
});
for (let i = 0; i < 3; i++) pending.push(() => {});
pending.push(() => scene.remove(understudy.group)); // kept, and its shaders with it

const timer = new THREE.Timer();
let frames = 0;
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const rawDt = Math.max(0, Math.min(timer.getDelta(), 0.05)); // the first frame may have begun before the timer did
  if (game.state !== 'pause') {
    const dt = game.advance(rawDt); // bullet-time may dilate the frame
    world.update(dt, camera.position);
  }
  // (skip the mirror until the shadow maps exist, or it samples empty ones)
  if (frames++ > 0) world.renderReflection(camera);
  post.render(rawDt, timer.getElapsed());
  if (pending.length) pending.shift()();
  else if (frames > 60 && !document.hidden) watchFrameRate(timer.getDelta());
});
