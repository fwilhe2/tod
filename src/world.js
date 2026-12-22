import * as THREE from 'three';
import { createSky } from './sky.js';
import { buildCity } from './city.js';
import { buildCanal } from './canal.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cobbleMaps, puddleMap, tex } from './textures.js';
import { buildPlace } from './places.js';
import { createMirror, REFLECT_GLSL, NO_REFLECT_LAYER } from './reflect.js';

function rand(a, b) { return a + Math.random() * (b - a); }

// soft radial blob, used for mist, lamp glow, moon halo
function glowTexture(inner, mid) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.5, mid);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}

// Soft volumetric cone of lamplight hanging in the rain: brightest at the
// lamp and down the middle of the beam, fading to nothing at its edges.
const coneVert = /* glsl */`
  attribute float aStrength;
  varying float vY, vS;
  varying vec3 vN, vV;
  void main() {
    vY = position.y + 0.5; // unit cone: 0 at the ground ring, 1 at the lamp
    vS = aStrength;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;
const coneFrag = /* glsl */`
  uniform vec3 color;
  varying float vY, vS;
  varying vec3 vN, vV;
  void main() {
    // clamp: vY can dip a hair below 0 at the rim, and pow() of a negative
    // is NaN on real GPUs - which bloom then smears across the whole frame
    float y = clamp(vY, 0.0, 1.0);
    float facing = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
    float a = pow(y, 1.4) * facing * facing * smoothstep(0.0, 0.3, y);
    a *= exp(-length(vV) * 0.035) * max(vS, 0.0);
    gl_FragColor = vec4(color * max(a, 0.0), 1.0);
  }
`;

// Camera-facing glow quads, one instanced draw for every lamp halo.
const haloVert = /* glsl */`
  attribute float aOpacity;
  varying vec2 vUv;
  varying float vO;
  uniform float fogDensity;
  void main() {
    vUv = uv;
    vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float size = length(instanceMatrix[0].xyz);
    c.xy += position.xy * size;
    float d = length(c.xyz);
    vO = aOpacity * exp(-d * d * fogDensity * fogDensity * 0.5);
    gl_Position = projectionMatrix * c;
  }
`;
const haloFrag = /* glsl */`
  uniform sampler2D map;
  varying vec2 vUv;
  varying float vO;
  void main() {
    vec4 t = texture2D(map, vUv);
    gl_FragColor = vec4(t.rgb * t.a * max(vO, 0.0), 1.0);
  }
`;

// Jagged lightning: midpoint-displaced trunk with a few forking branches.
function boltSegments(top, bottom, out, depth = 0, width = 3.2) {
  const pts = [top, bottom];
  for (let pass = 0; pass < 6; pass++) {
    const next = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const len = a.distanceTo(b);
      const mid = a.clone().lerp(b, rand(0.4, 0.6));
      mid.x += rand(-0.22, 0.22) * len;
      mid.z += rand(-0.1, 0.1) * len;
      next.push(mid, b);
    }
    pts.splice(0, pts.length, ...next);
  }
  for (let i = 1; i < pts.length; i++) {
    out.push({ a: pts[i - 1], b: pts[i], w: width * (1 - (i / pts.length) * 0.5) });
    if (depth < 2 && Math.random() < 0.08) {
      const len = top.distanceTo(bottom) * rand(0.15, 0.35) / (depth + 1);
      const end = pts[i].clone().add(new THREE.Vector3(rand(-1, 1) * len, -len * rand(0.6, 1), rand(-0.3, 0.3) * len));
      boltSegments(pts[i], end, out, depth + 1, width * 0.45);
    }
  }
  return out;
}

// Raindrop rings in standing water: two jittered cell layers, each cell
// fires an expanding ring on its own clock. Returns a slope in xz.
const RIPPLE_GLSL = /* glsl */`
  vec2 rainRipples(vec2 p, float t) {
    vec2 acc = vec2(0.0);
    for (int k = 0; k < 2; k++) {
      vec2 q = p * 2.2 + float(k) * vec2(0.37, 0.61);
      vec2 cell = floor(q);
      float h = fract(sin(dot(cell, vec2(12.9898, 78.233)) + float(k) * 3.1) * 43758.5453);
      vec2 d = fract(q) - 0.5 - (vec2(h, fract(h * 13.7)) - 0.5) * 0.5;
      float ph = fract(t * (0.8 + h * 0.6) + h);
      float r = length(d), front = ph * 0.45;
      float ring = sin((r - front) * 70.0) * smoothstep(0.06, 0.0, abs(r - front)) * (1.0 - ph);
      acc += d / max(r, 1e-3) * ring;
    }
    return acc;
  }
`;

// Patch a standard material so it can sample the ground mirror; `frag`
// edits the fragment shader, `extra` adds uniforms.
function wetSurface(mat, mirror, frag, extra = {}, glsl = '', glint = 0.5) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tReflect = { value: mirror.texture };
    shader.uniforms.reflMatrix = { value: mirror.matrix };
    Object.assign(shader.uniforms, extra);
    shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
    );
    shader.fragmentShader = 'varying vec3 vWPos;\n'
      + Object.keys(extra).map((k) => `uniform float ${k};\n`).join('')
      + REFLECT_GLSL + glsl + frag(shader.fragmentShader).replace(
        '#include <lights_fragment_end>',
        // the mirror shows the lamps already; a glint on top of that is
        // enough, the full highlight of a lamp in flat water blinds you
        `#include <lights_fragment_end>
         reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(${glint.toFixed(3)}));`);
  };
}

// Per-district atmospheres, crossfaded during the advance between waves.
const MOODS = [
  { fog: 0.016, bg: 0x0a0e18, hemi: 1.3, moonC: 0xdfe8ff, rain: 0.32, flickerAll: 0, bolt: [7, 18], cloud: 0.46, mist: 1 },   // 1: the quiet quay
  { fog: 0.030, bg: 0x0c1420, hemi: 1.1, moonC: 0xcfd8ea, rain: 0.26, flickerAll: 0, bolt: [9, 20], cloud: 0.38, mist: 2.6 },   // 2: the drowned mist
  { fog: 0.020, bg: 0x05070d, hemi: 0.55, moonC: 0x8f98b8, rain: 0.34, flickerAll: 1, bolt: [8, 16], cloud: 0.3, mist: 1.2 },  // 3: the blackout
  { fog: 0.018, bg: 0x140b10, hemi: 1.0, moonC: 0xff7a5a, rain: 0.4, flickerAll: 0, bolt: [7, 15], cloud: 0.52, mist: 0.9 },    // 4: the blood moon
  { fog: 0.021, bg: 0x0b1020, hemi: 1.2, moonC: 0xdfe8ff, rain: 0.6, flickerAll: 0, bolt: [2.5, 6], cloud: 0.22, mist: 0.7 },   // 5: the storm
  { fog: 0.024, bg: 0x081209, hemi: 0.95, moonC: 0xbfe8c8, rain: 0.3, flickerAll: 0.5, bolt: [6, 12], cloud: 0.34, mist: 1.8 }, // 5 boss: the counting house
  { fog: 0.026, bg: 0x0a1424, hemi: 1.25, moonC: 0xe8f0ff, rain: 0.18, flickerAll: 0, bolt: [10, 22], cloud: 0.6, mist: 2.8 },  // 6 boss: the gondolier's mist
  { fog: 0.028, bg: 0x0a140a, hemi: 1.0, moonC: 0xb8ff9a, rain: 0.22, flickerAll: 0.3, bolt: [9, 18], cloud: 0.42, mist: 2.2 }, // 7: the toxic quarter
  { fog: 0.022, bg: 0x1a0c06, hemi: 1.05, moonC: 0xffa060, rain: 0.15, flickerAll: 0.6, bolt: [6, 12], cloud: 0.36, mist: 1.4 }, // 8 boss: the kitchen fire
  { fog: 0.025, bg: 0x141010, hemi: 0.85, moonC: 0xffc8a0, rain: 0.1, flickerAll: 0.2, bolt: [12, 24], cloud: 0.25, mist: 1.6 }, // 9: ash fall
  { fog: 0.02, bg: 0x1c0608, hemi: 0.9, moonC: 0xff4a3a, rain: 0.5, flickerAll: 0.4, bolt: [2, 5], cloud: 0.3, mist: 1 },        // 10: red alert
  { fog: 0.014, bg: 0x140508, hemi: 1.6, moonC: 0xffc890, rain: 0, flickerAll: 0, bolt: [99, 99], cloud: 0.4, mist: 0.15 },   // 11: the theatre
  { fog: 0.034, bg: 0x0a1614, hemi: 1.1, moonC: 0x90d8c0, rain: 0, flickerAll: 0, bolt: [99, 99], cloud: 0.4, mist: 0.35 },    // 12: the crypt
  { fog: 0.012, bg: 0x0a0a0c, hemi: 2.1, moonC: 0xfff0d0, rain: 0, flickerAll: 0, bolt: [99, 99], cloud: 0.4, mist: 0 },       // 13: the bank vault
];

export function buildWorld(scene, sfx, renderer) {
  const before = new Set(scene.children);
  const BG_FLASH = new THREE.Color(0x3a4a72);
  scene.fog = new THREE.FogExp2(0x0a0e18, 0.016);

  // current & target mood, lerped in update()
  const cur = {
    fog: 0.016, hemi: 1.3, rain: 0.32, flickerAll: 0, cloud: 0.46, mist: 1,
    bg: new THREE.Color(0x0a0e18), moonC: new THREE.Color(0xdfe8ff),
  };
  let mood = MOODS[0];

  // lights
  const hemi = new THREE.HemisphereLight(0x3d4a70, 0x141824, 1.3);
  scene.add(hemi);
  // moon and lightning both cast shadows from a box that rides with the camera
  const shadowed = (light) => {
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    const c = light.shadow.camera;
    c.left = -20; c.right = 20; c.top = 20; c.bottom = -20; c.near = 1; c.far = 160;
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.04;
    scene.add(light.target);
    return light;
  };
  const MOON_DIR = new THREE.Vector3(-30, 60, -40).normalize();
  const moonlight = shadowed(new THREE.DirectionalLight(0x9fb4ff, 1.3));
  scene.add(moonlight);
  const lamp = new THREE.PointLight(0xffb45e, 80, 60, 1.8); // follows camera
  scene.add(lamp);
  // lightning strobe
  const bolt = shadowed(new THREE.DirectionalLight(0xcdd8ff, 0));
  const boltDir = new THREE.Vector3(20, 80, -60).normalize();
  bolt.shadow.autoUpdate = false; // only re-rendered while a strike is lit
  bolt.shadow.needsUpdate = true;  // ...but it must exist from the first frame
  scene.add(bolt);

  // wet cobbled street: PBR setts, glossy puddles that mirror the scene
  const mirror = createMirror(renderer);
  const cobble = cobbleMaps();
  const puddles = tex(puddleMap(), { repeat: [2, 25] });
  const waterTime = { value: 0 };
  const rainAmt = { value: 1 };
  const streetMat = new THREE.MeshStandardMaterial({
    map: tex(cobble.albedo, { srgb: true, repeat: [12, 250] }),
    normalMap: tex(cobble.normal, { repeat: [12, 250] }),
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: puddles,
    roughness: 1,
    metalness: 0,
  });
  wetSurface(streetMat, mirror, (s) => s.replace(
    '#include <roughnessmap_fragment>',
    `#include <roughnessmap_fragment>
     float wet = 1.0 - smoothstep(0.08, 0.55, roughnessFactor);
     diffuseColor.rgb *= mix(1.0, 0.4, wet); // standing water darkens the stone`
  ).replace(
    '#include <normal_fragment_maps>',
    `#include <normal_fragment_maps>
     normal = normalize(mix(normal, normalize(vNormal), wet * 0.92)); // puddles are flat
     vec2 rip = rainRipples(vWPos.xz, waterTime) * rainAmt;
     normal = normalize(normal + (viewMatrix * vec4(rip.x, 0.0, rip.y, 0.0)).xyz * wet * 0.5);`
  ).replace(
    '#include <emissivemap_fragment>',
    `#include <emissivemap_fragment>
     {
       vec3 V = normalize(cameraPosition - vWPos);
       float F = 0.04 + 0.96 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
       vec2 bump = mapN.xy * (1.0 - wet) + rip * wet * 0.5;
       vec3 refl = sampleReflection(vWPos, bump * mix(0.03, 0.006, wet), mix(0.01, 0.0012, wet));
       totalEmissiveRadiance += refl * mix(0.1, 0.9, wet) * mix(0.3, 1.0, F);
     }`
  ), { waterTime, rainAmt }, RIPPLE_GLSL);
  const street = new THREE.Mesh(new THREE.PlaneGeometry(24, 500), streetMat);
  street.rotation.x = -Math.PI / 2;
  street.position.set(0, 0, -200);
  street.receiveShadow = true;
  scene.add(street);

  // canal (right side): black water mirroring the far bank, rippled by waves
  const waterGeo = new THREE.PlaneGeometry(14, 500, 12, 160);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x03070d, roughness: 0.12, metalness: 0 });
  wetSurface(waterMat, mirror, (s) => s.replace(
    '#include <emissivemap_fragment>',
    `#include <emissivemap_fragment>
     {
       vec3 V = normalize(cameraPosition - vWPos);
       float F = 0.06 + 0.94 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
       vec2 w = vec2(
         sin(vWPos.z * 1.7 + waterTime * 1.9) * 0.6 + sin(vWPos.x * 2.9 - vWPos.z * 0.8 + waterTime * 2.6) * 0.4,
         sin(vWPos.z * 2.3 - waterTime * 1.4) * 0.5 + sin(vWPos.x * 1.9 + waterTime * 1.1) * 0.5);
       vec3 refl = sampleReflection(vWPos, w * 0.008, 0.002);
       totalEmissiveRadiance += refl * mix(0.45, 1.0, F) * vec3(0.8, 0.9, 1.0);
     }`
  ), { waterTime });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(19.5, -0.7, -200);
  scene.add(water);
  const basePos = waterGeo.attributes.position.array.slice();

  // the same water, on the days it does not stay in the canal
  const EBB = -0.95, HIGH = 0.26;
  const tide = new THREE.Mesh(new THREE.PlaneGeometry(39.6, 130), waterMat);
  tide.rotation.x = -Math.PI / 2;
  tide.position.set(7.4, EBB, 0);
  scene.add(tide);

  // embankments, bridges, mooring poles, gondolas
  const canal = buildCanal(scene);

  // canal houses on both banks
  const city = buildCity(scene);

  // cast-iron lampposts along the quay and lanterns bracketed to the
  // houses opposite, all with flickering halos
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.5, metalness: 0.7 });
  const BULB = new THREE.Color(0xffd9a0).multiplyScalar(2.2);
  const bulbMat = new THREE.MeshBasicMaterial({ color: BULB.clone() });
  const lampGlowTex = glowTexture('rgba(255,205,130,0.9)', 'rgba(255,160,60,0.25)');
  const lampGlows = [];
  const ironGeos = [], bulbGeos = [];
  const put = (list, g, x, y, z) => { g.translate(x, y, z); list.push(g); };
  const addLight = (pos, size, cone) => {
    lampGlows.push({ pos, size, cone, phase: rand(0, 20), rnd: Math.random(), k: 1 });
  };
  for (let z = 0; z > -440; z -= 22) {
    const x = 11.5;
    put(ironGeos, new THREE.CylinderGeometry(0.22, 0.3, 0.5, 8), x, 0.25, z);  // plinth
    put(ironGeos, new THREE.CylinderGeometry(0.06, 0.1, 3.5, 8), x, 2.1, z);   // fluted pole
    put(ironGeos, new THREE.TorusGeometry(0.12, 0.025, 6, 12), x, 3.2, z);    // collar
    put(ironGeos, new THREE.CylinderGeometry(0.05, 0.2, 0.25, 4), x, 3.95, z); // lantern cage
    put(ironGeos, new THREE.ConeGeometry(0.3, 0.32, 4), x, 4.42, z);          // hood
    put(bulbGeos, new THREE.CylinderGeometry(0.17, 0.12, 0.38, 4), x, 4.07, z);
    addLight(new THREE.Vector3(x, 4.05, z), 2.8, [2.4, 4.1]);
  }
  for (const p of city.lanterns) {
    const s = Math.sign(p.x) || 1; // bracket juts out from the wall
    put(ironGeos, new THREE.BoxGeometry(0.6, 0.05, 0.05), p.x - s * 0.15, p.y + 0.42, p.z);
    put(ironGeos, new THREE.ConeGeometry(0.2, 0.22, 4), p.x + s * 0.12, p.y + 0.3, p.z);
    put(bulbGeos, new THREE.CylinderGeometry(0.12, 0.09, 0.3, 4), p.x + s * 0.12, p.y, p.z);
    addLight(new THREE.Vector3(p.x + s * 0.12, p.y, p.z), 2.2, [1.7, 3.9]);
  }
  scene.add(new THREE.Mesh(mergeGeometries(ironGeos.map((g) => g.toNonIndexed())), ironMat));

  // every lamp's halo and light cone: two instanced draws in total
  const NL = lampGlows.length;
  const coneGeo = new THREE.ConeGeometry(1, 1, 20, 1, true);
  const coneStrength = new THREE.InstancedBufferAttribute(new Float32Array(NL).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
  coneGeo.setAttribute('aStrength', coneStrength);
  const cones = new THREE.InstancedMesh(coneGeo, new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0xffb468) } },
    vertexShader: coneVert, fragmentShader: coneFrag,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }), NL);
  const haloGeo = new THREE.PlaneGeometry(1, 1);
  const haloOpacity = new THREE.InstancedBufferAttribute(new Float32Array(NL).fill(0.5), 1).setUsage(THREE.DynamicDrawUsage);
  haloGeo.setAttribute('aOpacity', haloOpacity);
  const haloFog = { value: 0.016 };
  const halos = new THREE.InstancedMesh(haloGeo, new THREE.ShaderMaterial({
    uniforms: { map: { value: lampGlowTex }, fogDensity: haloFog },
    vertexShader: haloVert, fragmentShader: haloFrag,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }), NL);
  const _lm = new THREE.Matrix4();
  lampGlows.forEach((lg, i) => {
    const [r, h] = lg.cone;
    cones.setMatrixAt(i, _lm.makeScale(r, h, r).setPosition(lg.pos.x, lg.pos.y - h / 2 + 0.1, lg.pos.z));
    halos.setMatrixAt(i, _lm.makeScale(lg.size, lg.size, lg.size).setPosition(lg.pos));
  });
  for (const m of [cones, halos]) { m.frustumCulled = false; scene.add(m); }
  cones.layers.set(NO_REFLECT_LAYER); // beams in the puddles just read as fog
  scene.add(new THREE.Mesh(mergeGeometries(bulbGeos.map((g) => g.toNonIndexed())), bulbMat));

  // a small pool of real point lights hops between the lamps nearest the
  // camera, so lamplight actually pools on the cobbles and facades
  const lightPool = [];
  for (let i = 0; i < 4; i++) {
    const l = new THREE.PointLight(0xffa955, 0, 15, 1.7);
    scene.add(l);
    lightPool.push(l);
  }

  // sky dome: gradient, stars, cratered moon, drifting storm clouds
  const sky = createSky(scene);
  const ZENITH = new THREE.Color();

  // ---- rain: streaked line segments recycled around the camera ----
  const RAIN_N = 500;
  const rainGeo = new THREE.BufferGeometry();
  const rainArr = new Float32Array(RAIN_N * 6);
  const drops = [];
  for (let i = 0; i < RAIN_N; i++) {
    drops.push({
      x: rand(-30, 30), y: rand(0, 26), z: rand(-45, 10),
      v: rand(16, 26),
    });
  }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainArr, 3));
  const rain = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({
      color: 0x8093b8, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  rain.frustumCulled = false;
  rain.layers.set(NO_REFLECT_LAYER);
  scene.add(rain);

  // splash droplets kicked up where rain hits the street
  const SPL_N = 360;
  const splArr = new Float32Array(SPL_N * 3), splCol = new Float32Array(SPL_N * 3);
  const splash = Array.from({ length: SPL_N }, () => ({ life: 1, ttl: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));
  let splNext = 0;
  const splGeo = new THREE.BufferGeometry();
  splGeo.setAttribute('position', new THREE.BufferAttribute(splArr, 3));
  splGeo.setAttribute('color', new THREE.BufferAttribute(splCol, 3));
  const splPts = new THREE.Points(splGeo, new THREE.PointsMaterial({
    size: 0.07, map: glowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.5)'),
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  splPts.frustumCulled = false;
  splPts.layers.set(NO_REFLECT_LAYER);
  scene.add(splPts);
  const kickSplash = (x, z) => {
    for (let k = 0; k < 3; k++) {
      const sp = splash[splNext];
      splNext = (splNext + 1) % SPL_N;
      sp.x = x; sp.y = 0.02; sp.z = z;
      sp.vx = rand(-0.6, 0.6); sp.vy = rand(0.9, 1.7); sp.vz = rand(-0.6, 0.6);
      sp.life = 0; sp.ttl = rand(0.14, 0.24);
    }
  };

  // ---- ground mist drifting over the cobbles ----
  const mistTex = glowTexture('rgba(150,170,210,0.16)', 'rgba(120,140,190,0.07)');
  const mists = [];
  for (let i = 0; i < 22; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({
      map: mistTex, transparent: true, depthWrite: false, opacity: rand(0.4, 0.8),
      rotation: rand(0, Math.PI),
    }));
    m.scale.set(rand(10, 18), rand(3.5, 6), 1);
    m.position.set(rand(-12, 12), rand(0.6, 1.6), -i * 20 + rand(-6, 6));
    scene.add(m);
    mists.push({ m, op: m.material.opacity, drift: rand(0.12, 0.4) * (Math.random() < 0.5 ? -1 : 1), spin: rand(-0.02, 0.02) });
  }

  // ---- drifting embers / motes that catch the bloom ----
  // (never right in front of the camera: a single one would fill the screen)
  const EMBER_N = 130;
  const emberGeo = new THREE.BufferGeometry();
  const emberArr = new Float32Array(EMBER_N * 3);
  const embers = [];
  for (let i = 0; i < EMBER_N; i++) {
    embers.push({ x: rand(-14, 14), y: rand(0.3, 6), z: rand(-46, -2.5), p: rand(0, 20), s: rand(0.1, 0.35) });
  }
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberArr, 3));
  const emberPts = new THREE.Points(emberGeo, new THREE.PointsMaterial({
    color: 0xffc070, size: 0.12, transparent: true, opacity: 0.8,
    map: glowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.35)'),
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  emberPts.frustumCulled = false;
  emberPts.layers.set(NO_REFLECT_LAYER);
  scene.add(emberPts);

  // ---- visible lightning bolt, rebuilt for each strike ----
  const boltMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xc8d4ff).multiplyScalar(4), transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
  });
  const boltMesh = new THREE.Mesh(new THREE.BufferGeometry(), boltMat);
  boltMesh.frustumCulled = false;
  boltMesh.visible = false;
  scene.add(boltMesh);
  const buildBolt = (camPos) => {
    const top = new THREE.Vector3(camPos.x + rand(-60, 60), 160, camPos.z - rand(150, 230));
    const bottom = top.clone().add(new THREE.Vector3(rand(-40, 40), -top.y + rand(0, 15), rand(-20, 20)));
    const segs = boltSegments(top, bottom, []);
    const verts = [];
    const view = new THREE.Vector3(), side = new THREE.Vector3(), dir = new THREE.Vector3();
    for (const { a, b, w } of segs) {
      // ribbon quad turned to face the camera
      view.copy(a).sub(camPos).normalize();
      side.crossVectors(dir.copy(b).sub(a), view).normalize().multiplyScalar(w / 2);
      const a0 = a.clone().sub(side), a1 = a.clone().add(side), b0 = b.clone().sub(side), b1 = b.clone().add(side);
      verts.push(...a0.toArray(), ...a1.toArray(), ...b1.toArray(), ...a0.toArray(), ...b1.toArray(), ...b0.toArray());
    }
    boltMesh.geometry.dispose();
    boltMesh.geometry = new THREE.BufferGeometry();
    boltMesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    boltDir.copy(top).sub(camPos).normalize();
    boltDir.y = Math.abs(boltDir.y) + 0.6;
    boltDir.normalize();
  };

  // ---- lightning state ----
  let strike = 0;              // 1 → 0 while a flash decays
  let nextStrike = rand(6, 14);

  // mains power: 1 on, 0 the whole district is dark
  let power = 1, wanted = 1, since = 9;

  // Everything there is out here, except for the lights: their number is part of
  // every shader. Mist and motes come along inside.
  const outdoors = scene.children.filter((o) => !before.has(o) && !o.isLight && o.type !== 'Object3D' && !mists.some(({ m }) => m === o) && o !== emberPts);
  let inside = null, insideKey = '';
  const mirrored = (params, amount, blur) => {
    const mat = new THREE.MeshStandardMaterial(params);
    wetSurface(mat, mirror, (s) => s.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       {
         vec3 V = normalize(cameraPosition - vWPos);
         float F = 0.25 + 0.75 * pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
         totalEmissiveRadiance += sampleReflection(vWPos, vec2(0.0), ${blur.toFixed(5)}) * F * ${amount.toFixed(3)};
       }`
    ), {}, '', 0.07);
    return mat;
  };

  let t = 0;
  return {
    mirror,
    get ways() { return inside?.ways ?? city.ways; }, // doors, windows, balconies, graves
    env: null, // reflections for polished metal

    // walk into one of the places off the street at z on the rail, or, with
    // null, back out into the rain
    enter(place, z) {
      const key = place ? `${place} ${z}` : '';
      if (key === insideKey) return;
      insideKey = key;
      if (inside) { scene.remove(inside.group); inside.dispose(); inside.floor.material.dispose(); }
      inside = place ? buildPlace(place, z, mirrored, this.env) : null;
      if (inside) scene.add(inside.group);
      for (const o of outdoors) o.visible = !inside && o !== boltMesh;
      strike = 0;
      // no crossfade: it was dark a moment ago
      for (const k of ['fog', 'hemi', 'rain', 'flickerAll', 'cloud', 'mist']) cur[k] = mood[k];
      cur.bg.set(mood.bg);
      cur.moonC.set(mood.moonC);
    },
    storm: false, // whatever the district's own weather is
    dark: false, // the power is out
    flood: false, // water in the street
    extraLights: [], // { pos, k }: fires and such, lit like lamps
    get waterline() { return tide.position.y; },
    calm: false, // steady lamps, and lightning that glows instead of strobing
    strike() { nextStrike = 0; },
    renderReflection(camera) {
      mirror.render(scene, camera, inside ? [inside.floor] : [street, water, tide]);
    },
    setMood(i) {
      mood = MOODS[Math.min(i, MOODS.length - 1)];
    },
    update(dt, camPos) {
      t += dt;
      waterTime.value = t;
      canal.update(t);
      city.ways.update(dt, camPos.z);
      inside?.update(t, dt, camPos.z, this.calm);
      lamp.position.set(camPos.x + 2, 4.2, camPos.z - 8);
      // keep both shadow boxes centred on the fight ahead of the camera
      moonlight.target.position.set(camPos.x, 0, camPos.z - 14);
      moonlight.position.copy(moonlight.target.position).addScaledVector(MOON_DIR, 80);
      bolt.target.position.copy(moonlight.target.position);
      bolt.position.copy(bolt.target.position).addScaledVector(boltDir, 80);

      const level = this.flood ? HIGH : EBB;
      tide.position.y += Math.sign(level - tide.position.y) * Math.min(Math.abs(level - tide.position.y), dt * 0.24);
      tide.position.z = camPos.z - 50;

      // crossfade the district atmosphere
      const mk = 1 - Math.exp(-dt * 0.8);
      cur.fog += (mood.fog - cur.fog) * mk;
      cur.hemi += (mood.hemi - cur.hemi) * mk;
      cur.rain += ((this.storm ? Math.max(mood.rain, 0.62) : mood.rain) - cur.rain) * mk;
      cur.flickerAll += (mood.flickerAll - cur.flickerAll) * mk;
      cur.cloud += (mood.cloud - cur.cloud) * mk;
      cur.mist += (mood.mist - cur.mist) * mk;
      sky.uniforms.haze.value = Math.min(1, Math.max(0, (cur.fog - 0.016) / 0.016)) * 0.8;
      cur.bg.lerp(new THREE.Color(mood.bg), mk);
      cur.moonC.lerp(new THREE.Color(mood.moonC), mk);
      // the lights go with a stutter, and come back with one
      const want = this.dark ? 0 : 1;
      if (want !== wanted) { wanted = want; since = 0; }
      since += dt;
      if (power !== want) {
        power += (want - power) * (1 - Math.exp(-dt * 6));
        if (since < 0.8 && !this.calm) power = Math.sin(Math.floor(since * 16) * 7.3) > 0 ? 0.9 : 0.1;
        else if (Math.abs(want - power) <= 0.004) power = want;
        city.setPower(power);
        city.ways.power = power;
        bulbMat.color.copy(BULB).multiplyScalar(Math.max(0.015, power));
        lamp.intensity = 80 * power;
      }
      const night = 0.16 + 0.84 * power; // what the sky alone still gives
      scene.fog.density = cur.fog;
      hemi.intensity = cur.hemi * night;
      moonlight.intensity = (inside ? 0.7 : 1.3) * night;
      rain.material.opacity = cur.rain;
      moonlight.color.copy(cur.moonC);
      sky.dome.position.copy(camPos);
      sky.uniforms.time.value = t;
      sky.uniforms.cover.value = cur.cloud * (0.2 + 0.8 * power);
      sky.uniforms.moonColor.value.copy(cur.moonC);

      // ripple the canal near the camera
      const pos = waterGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = basePos[i * 3], y = basePos[i * 3 + 1];
        pos.array[i * 3 + 2] = Math.sin(y * 0.25 + t * 1.6) * 0.12 + Math.sin(x * 0.9 + t * 2.3) * 0.07;
      }
      pos.needsUpdate = true;

      // rain
      for (let i = 0; i < RAIN_N; i++) {
        const d = drops[i];
        d.y -= d.v * dt;
        if (d.y < 0) {
          // only splash on the street, close enough to see
          if (Math.abs(d.x) < 12 && d.z > -30 && d.z < 2) kickSplash(camPos.x + d.x, camPos.z + d.z);
          d.y = rand(18, 26);
          d.x = rand(-30, 30);
          d.z = rand(-45, 10);
        }
        const j = i * 6;
        const wx = camPos.x + d.x, wy = d.y, wz = camPos.z + d.z;
        rainArr[j] = wx; rainArr[j + 1] = wy; rainArr[j + 2] = wz + 0.1;
        rainArr[j + 3] = wx; rainArr[j + 4] = wy + 0.5; rainArr[j + 5] = wz;
      }
      rainGeo.attributes.position.needsUpdate = true;
      for (let i = 0; i < SPL_N; i++) {
        const sp = splash[i], j = i * 3;
        sp.life += dt;
        if (sp.life >= sp.ttl) { splCol[j] = splCol[j + 1] = splCol[j + 2] = 0; continue; }
        sp.vy -= 12 * dt;
        sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.z += sp.vz * dt;
        splArr[j] = sp.x; splArr[j + 1] = sp.y; splArr[j + 2] = sp.z;
        const k = (1 - sp.life / sp.ttl) * cur.rain * 1.6;
        splCol[j] = 0.6 * k; splCol[j + 1] = 0.68 * k; splCol[j + 2] = 0.85 * k;
      }
      splGeo.attributes.position.needsUpdate = true;
      splGeo.attributes.color.needsUpdate = true;
      rainAmt.value = cur.rain / 0.32;

      // mist drifts sideways and slowly rotates; recycled along the rail
      for (const { m, op, drift, spin } of mists) {
        m.material.opacity = Math.min(1, op * cur.mist);
        m.position.x += drift * dt;
        m.material.rotation += spin * dt;
        if (m.position.x > 14) m.position.x = -14;
        if (m.position.x < -14) m.position.x = 14;
        if (m.position.z > camPos.z + 12) m.position.z -= 440;
        if (m.position.z < camPos.z - 440) m.position.z += 440; // the rail started over
      }

      // embers spiral upward
      for (let i = 0; i < EMBER_N; i++) {
        const e = embers[i];
        e.y += e.s * dt;
        if (e.y > 7) e.y = 0.3;
        let z = e.z + camPos.z;
        emberArr[i * 3] = camPos.x + e.x + Math.sin(t * 0.7 + e.p) * 0.8;
        emberArr[i * 3 + 1] = e.y + Math.sin(t * 1.3 + e.p) * 0.2;
        emberArr[i * 3 + 2] = z;
      }
      emberGeo.attributes.position.needsUpdate = true;

      // lamp flicker — in the blackout district, every lamp is dying
      lampGlows.forEach((lg, i) => {
        const n = this.calm ? 0 : Math.sin(t * 9 + lg.phase) * Math.sin(t * 23 + lg.phase * 2);
        const op = (lg.rnd < Math.max(0.25, cur.flickerAll))
          ? Math.max(0.05, 0.4 + n * 0.42)
          : 0.5 + n * 0.06;
        lg.k = op / 0.5;
        lg.k *= power;
        haloOpacity.array[i] = op * power;
        coneStrength.array[i] = lg.k;
      });
      haloOpacity.needsUpdate = coneStrength.needsUpdate = true;
      haloFog.value = cur.fog;
      // hand the pooled lights to the nearest lamps ahead of the camera
      const near = [...(inside?.lamps ?? lampGlows), ...this.ways.lit, ...this.extraLights]
        .filter((lg) => lg.pos.z < camPos.z + 4 && lg.pos.z > camPos.z - 60)
        .sort((a, b) => a.pos.distanceToSquared(camPos) - b.pos.distanceToSquared(camPos));
      for (let i = 0; i < lightPool.length; i++) {
        const l = lightPool[i], lg = near[i];
        if (!lg) { l.intensity = 0; continue; }
        l.position.copy(lg.pos);
        l.intensity = 34 * lg.k;
      }

      // lightning
      if (!inside) nextStrike -= dt;
      if (nextStrike <= 0) {
        strike = 1;
        nextStrike = this.storm || this.dark ? rand(2, 5) : rand(mood.bolt[0], mood.bolt[1]);
        // most strikes fork down visibly behind the rooftops; some are sheet lightning
        if (Math.random() < 0.65) { buildBolt(camPos); boltMesh.visible = true; }
        else { boltDir.set(rand(-60, 60), 80, -rand(30, 90)).normalize(); boltMesh.visible = false; }
        if (sfx) setTimeout(() => sfx.thunder(), rand(350, 1400));
      }
      if (strike > 0) {
        strike = Math.max(0, strike - dt * 2.1);
        // double-pulse flicker
        const k = this.calm ? 0.25 * Math.sin(strike * Math.PI) : strike * (0.55 + 0.45 * Math.sin(strike * 34));
        bolt.intensity = k * 4.5;
        bolt.shadow.needsUpdate = true;
        boltMat.opacity = Math.min(1, k * 1.6);
        scene.fog.color.lerpColors(cur.bg, BG_FLASH, k * 0.55);
        sky.uniforms.flash.value = k;
      } else {
        bolt.intensity = 0;
        boltMesh.visible = false;
        scene.fog.color.copy(cur.bg);
        sky.uniforms.flash.value = 0;
      }
      sky.uniforms.horizon.value.copy(scene.fog.color);
      sky.uniforms.zenith.value.copy(ZENITH.copy(cur.bg).multiplyScalar(0.25));
    },
  };
}
