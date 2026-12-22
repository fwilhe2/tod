// Runs the real Game class in plain Node: just enough of a fake browser for
// the canvas textures and the DOM HUD, no WebGL. Time only moves when a test
// calls step(), so results don't depend on how fast the machine is.
import * as THREE from 'three';

const noop = () => {};

function fakeContext() {
  const image = (...args) => {
    const [width, height] = args.slice(-2);
    return { width, height, data: new Uint8ClampedArray(width * height * 4) };
  };
  const known = {
    measureText: (s) => ({ width: String(s).length * 10 }),
    getImageData: image,
    createImageData: image,
  };
  return new Proxy(known, {
    get: (t, k) => (k in t ? t[k] : () => ({ addColorStop: noop })),
    set: (t, k, v) => { t[k] = v; return true; },
  });
}

function fakeElement() {
  const classes = new Set();
  const ctx = fakeContext();
  let child = null;
  const inner = () => (child ??= fakeElement());
  return {
    style: {}, dataset: {}, textContent: '', innerHTML: '', width: 1, height: 1, offsetWidth: 1,
    classList: {
      add: (c) => classes.add(c),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, on = !classes.has(c)) => { if (on) classes.add(c); else classes.delete(c); return on; },
      contains: (c) => classes.has(c),
    },
    appendChild: noop, remove: noop, addEventListener: noop, setAttribute: noop,
    getContext: () => ctx,
    querySelector: inner,
    querySelectorAll: () => [],
    get firstElementChild() { return inner(); },
  };
}

const elements = new Map();
export const $ = (id) => {
  if (!elements.has(id)) elements.set(id, fakeElement());
  return elements.get(id);
};

const listeners = {};
const storage = new Map();
globalThis.window = globalThis;
globalThis.addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
globalThis.document = {
  getElementById: $,
  createElement: fakeElement,
  createElementNS: fakeElement,
  querySelectorAll: () => [],
  addEventListener: globalThis.addEventListener,
  body: fakeElement(),
  documentElement: fakeElement(),
};
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  },
});

// after the globals: the game paints textures while its modules load
const { Game } = await import('../../../src/game.js');

// fire a window/document event at the most recently created game only
export function emit(type, event = {}) { listeners[type]?.at(-1)?.(event); }

export function newGame({ settings = {} } = {}) {
  storage.clear();
  storage.set('tod-settings', JSON.stringify(settings));
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 1.6, 0);
  const sfx = new Proxy({}, { get: () => noop });
  const nearCamera = (v) => v.set(0.3, 1.3, camera.position.z - 0.5);
  const gun = {
    group: { visible: true }, fire: noop, aimAt: noop, update: noop,
    muzzleWorldPos: nearCamera, ejectWorldPos: nearCamera,
  };
  return new Game(new THREE.Scene(), camera, sfx, gun);
}

// what the main loop does: nothing moves while the game is paused
export function step(game, seconds) {
  for (let i = Math.round(seconds * 30); i > 0; i--) if (game.state !== 'pause') game.advance(1 / 30);
}

// step until the game reaches one of the given states
export function stepUntil(game, states, limit = 30) {
  const want = [states].flat();
  for (let t = 0; t < limit && !want.includes(game.state); t += 1 / 30) step(game, 1 / 30);
  return game.state;
}

export function press(game, key) { game.onKey({ key, preventDefault: noop }); }
export function type(game, text) { for (const ch of text) press(game, ch); }

// start a run and skip the stage banner
export function startPlaying(game) {
  game.startGame();
  stepUntil(game, 'playing');
}

// swap whatever is on the street for one ghoul with a known word, walking up
// from a safe distance
export function onlyGhoul(game, word) {
  for (const z of game.zombies) z.dispose(game.scene);
  game.zombies = [];
  game.target = null;
  return addGhoul(game, word);
}

export function addGhoul(game, word) {
  game.spawnZombie();
  const z = game.zombies.at(-1);
  z.word = word;
  z.wl.setWord(word);
  z.kind = 'walker';
  z.special = null;
  z.tough = false;
  z.shedQueue = z.shedQueue.filter((part) => part !== 'leg');
  z.setState('walk');
  z.group.visible = true;
  z.group.position.set(0, 0, game.baseZ - 25);
  return z;
}

// leave exactly one ghoul between the player and the end of the wave
export function lastGhoul(game, word = 'crypt') {
  game.spawned = game.waveCount() - 1;
  game.killed = game.waveCount() - 1;
  game.pickupsLeft = 0;
  return onlyGhoul(game, word);
}
