// What the ghouls are covered in: flesh, cloth, and everything else. All of it
// shares a moonlit rim, a hit flash, and a burn-away dissolve.
import * as THREE from 'three';

export const WOUNDS = 4; // open wounds one body can show

// `burnAt` is the position in the bind pose, so patterns stick to the body
const COMMON = `
  uniform vec3 rimColor;
  uniform float hitFlash, dissolve;
  varying vec3 vBurnPos;
  float bHash(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.3, 71.7))) * 43758.5453); }
  float bNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(bHash(i), bHash(i + vec3(1, 0, 0)), f.x), mix(bHash(i + vec3(0, 1, 0)), bHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(bHash(i + vec3(0, 0, 1)), bHash(i + vec3(1, 0, 1)), f.x), mix(bHash(i + vec3(0, 1, 1)), bHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
`;

// the front of the fire eats through everything
const BURN = `
  float burnN = bNoise(vBurnPos * 14.0) * 0.6 + bNoise(vBurnPos * 41.0) * 0.4;
  if (burnN < dissolve) discard;
  float burnEdge = dissolve > 0.0 ? 1.0 - smoothstep(0.0, 0.07, burnN - dissolve) : 0.0;
`;

const GLOW = `{
  float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  float rim = pow(max(1.0 - ndv, 0.0), 4.0);
  totalEmissiveRadiance += rimColor * rim + vec3(1.0, 0.82, 0.7) * hitFlash * (0.06 + rim * 0.8);
  // char just behind the front, white-hot embers right on it
  diffuseColor.rgb *= 1.0 - burnEdge * 0.85;
  totalEmissiveRadiance += mix(vec3(2.5, 0.5, 0.08), vec3(5.0, 3.2, 1.2), burnEdge * burnEdge) * burnEdge;
}`;

// Sculpted meshes have no texture coordinates. The maps are projected along
// the three axes of the bind pose instead, which leaves no seams.
const PROJECTED = `
  uniform sampler2D skinTex, skinNrm;
  uniform float texScale, bump;
  uniform vec3 seed;
  uniform vec4 wounds[${WOUNDS}];
  varying vec3 vBindN;
  vec3 projected(sampler2D t, vec3 p, vec3 w) {
    return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
  }
  // uphill direction of the normal map, in the bind pose
  vec3 slope(vec3 p, vec3 w) {
    vec3 a = texture2D(skinNrm, p.zy).xyz * 2.0 - 1.0, b = texture2D(skinNrm, p.xz).xyz * 2.0 - 1.0, c = texture2D(skinNrm, p.xy).xyz * 2.0 - 1.0;
    return -(w.x * vec3(0.0, a.y, a.x) / max(a.z, 0.3) + w.y * vec3(b.x, 0.0, b.y) / max(b.z, 0.3) + w.z * vec3(c.x, c.y, 0.0) / max(c.z, 0.3));
  }
  // 0 in the middle of the nearest wound, 1 at its torn edge
  float woundAt(vec3 p, float ragged, float run) {
    float d = 9.0;
    for (int i = 0; i < ${WOUNDS}; i++) {
      if (wounds[i].w <= 0.0) continue;
      vec3 q = (p - wounds[i].xyz) / wounds[i].w;
      if (q.y < 0.0) q.y *= run; // blood runs down
      d = min(d, length(q) + ragged);
    }
    return d;
  }
`;
const PROJECT = `
  vec3 triW = pow(abs(normalize(vBindN)), vec3(4.0));
  triW /= triW.x + triW.y + triW.z;
  float gn = bNoise(vBurnPos * 11.0 + seed) * 0.6 + bNoise(vBurnPos * 34.0 + seed) * 0.4;
`;
const BUMP = `{
  vec3 up = slope(vBurnPos * texScale, triW) * bump;
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 tilt = sign(det) * (dot(up, dFdx(vBurnPos)) * r1 + dot(up, dFdy(vBurnPos)) * r2);
  normal = normalize(abs(det) * normal - tilt);
}`;

// each kind: extra declarations and what replaces three's own shader chunks
const KINDS = {
  plain: { vertex: '', assign: '', fragment: '', start: '', color: null, rough: '', normal: '' },

  // rotten skin: blood where the mesh says so, open wounds down to the ribs
  flesh: {
    vertex: 'attribute float gore; varying float vGore; varying vec3 vBindN;',
    assign: 'vGore = gore; vBindN = normal;',
    fragment: PROJECTED + 'varying float vGore; uniform float bloody;',
    start: PROJECT,
    color: `
      diffuseColor.rgb *= projected(skinTex, vBurnPos * texScale, triW);
      float wet = smoothstep(gn - 0.03, gn + 0.12, vGore * bloody);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.045, 0.012, 0.008), vec3(0.075, 0.007, 0.006), gn), wet * 0.9);
      float cut = woundAt(vBurnPos, (gn - 0.5) * 0.7, 0.8);
      float torn = 1.0 - smoothstep(0.86, 1.0, cut);
      diffuseColor.rgb *= mix(1.0, 0.45, 1.0 - smoothstep(1.0, 1.5, cut)); // bruised around it
      vec3 meat = mix(vec3(0.018, 0.003, 0.003), vec3(0.11, 0.012, 0.01), smoothstep(0.2, 0.95, cut) * (0.4 + gn));
      float rib = smoothstep(0.45, 0.8, sin(vBurnPos.y * 150.0 + vBurnPos.z * 50.0)) * (1.0 - smoothstep(0.35, 0.75, cut));
      meat = mix(meat, vec3(0.3, 0.23, 0.15), rib * step(0.09, wounds[0].w));
      diffuseColor.rgb = mix(diffuseColor.rgb, meat, torn);
      wet = max(wet, torn);
    `,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.24, wet);',
    normal: BUMP,
  },

  // grave clothes: frayed at the hems, torn open over wounds, holes anywhere
  cloth: {
    vertex: 'attribute float hem; attribute vec3 zone; varying float vHem; varying vec3 vZone, vBindN;',
    assign: 'vHem = hem; vZone = zone; vBindN = normal;',
    fragment: PROJECTED + `
      varying float vHem; varying vec3 vZone;
      uniform vec3 cuts;        // metres missing from trunk, left and right end
      uniform vec4 pattern;     // stripes per metre, contrast, kind, holes
      uniform vec3 patternColor;
      uniform float buttons;
      uniform float stained;    // 1: wounds bleed on this cloth but do not tear it
    `,
    start: PROJECT + `
      float fray = bNoise(vec3(vBurnPos.xz * 70.0, vBurnPos.y * 9.0) + seed) * 0.035 + bNoise(vBurnPos * 9.0 + seed) * 0.07;
      float edge = vHem - dot(vZone, cuts) - fray;
      float cut = woundAt(vBurnPos, (gn - 0.5) * 0.9, 1.0);
      float hole = pattern.w - (bNoise(vBurnPos * 8.0 + seed.zxy) * 0.7 + bNoise(vBurnPos * 31.0 + seed) * 0.3);
      if (edge < 0.0 || (cut < 0.92 && stained < 0.5) || hole < 0.0) discard;
    `,
    color: `
      float along = pattern.z < 1.5 ? vHem : (vZone.x > 0.5 ? atan(vBurnPos.x, vBurnPos.z + 0.02) * 0.14 : vBurnPos.z);
      float stripe = smoothstep(0.42, 0.46, abs(fract(along * pattern.x) - 0.5) + (pattern.z < 1.5 ? 0.2 : 0.0));
      if (pattern.z > 2.5) stripe = 0.5 * stripe + 0.5 * smoothstep(0.42, 0.46, abs(fract(vHem * pattern.x) - 0.5)); // checks
      diffuseColor.rgb = mix(diffuseColor.rgb, patternColor, stripe * pattern.y);
      if (pattern.z < 0.5 && vZone.x > 0.9 && vBurnPos.z > 0.0) { // button placket
        float px = vBurnPos.x - 0.012;
        diffuseColor.rgb *= 1.0 - 0.55 * smoothstep(0.003, 0.001, abs(abs(px) - 0.015)) * buttons;
        float by = (fract(vBurnPos.y * 11.0) - 0.5) / 11.0;
        diffuseColor.rgb *= 1.0 + 0.9 * smoothstep(0.0065, 0.005, length(vec2(px, by))) * buttons;
      }
      diffuseColor.rgb *= projected(skinTex, vBurnPos * texScale, triW);
      diffuseColor.rgb *= mix(0.45, 1.0, smoothstep(0.0, 0.16, edge)) * mix(0.35, 1.0, smoothstep(0.0, 0.03, min(edge, hole * 0.25)));
      float soaked = 1.0 - smoothstep(1.0, 1.9, woundAt(vBurnPos, (gn - 0.5) * 1.3, 0.55));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.032, 0.006, 0.005), soaked * 0.88);
      if (!gl_FrontFacing) diffuseColor.rgb *= 0.3;
    `,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.45, soaked);',
    normal: BUMP,
  },
};

export function rimmed(mat, rim, rimColor, kind = 'plain', uniforms = {}) {
  const K = KINDS[kind];
  Object.assign(mat.userData, { hit: { value: 0 }, dissolve: { value: 0 }, uniforms });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: new THREE.Color(rimColor).multiplyScalar(rim) };
    shader.uniforms.hitFlash = mat.userData.hit;
    shader.uniforms.dissolve = mat.userData.dissolve;
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vBurnPos;\n${K.vertex}\n` + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vBurnPos = position; ${K.assign}`);
    let f = `${COMMON}${K.fragment}\n${shader.fragmentShader}`;
    f = f.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${BURN}${K.start}`);
    if (K.color) f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${K.color}`);
    f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${K.rough}`);
    f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${K.normal}`);
    shader.fragmentShader = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${GLOW}`);
  };
  mat.customProgramCacheKey = () => `ghoul-${kind}`;
  return mat;
}

const noWounds = () => ({ value: Array.from({ length: WOUNDS }, () => new THREE.Vector4(0, 0, 0, 0)) });

// maps: { map, normalMap }; look: { rim, rimColor, seed, wounds, bloody }
export function fleshMaterial(color, maps, { rim = 0.2, rimColor = 0xffffff, seed = new THREE.Vector3(), wounds = noWounds(), bloody = 1 } = {}) {
  return rimmed(new THREE.MeshStandardMaterial({
    color, vertexColors: true, roughness: 0.62, metalness: 0,
    emissive: new THREE.Color(color).multiplyScalar(0.05),
  }), rim, rimColor, 'flesh', {
    skinTex: { value: maps.map }, skinNrm: { value: maps.normalMap }, texScale: { value: 2.6 }, bump: { value: 0.005 },
    seed: { value: seed }, wounds, bloody: { value: bloody },
  });
}

export const PATTERNS = { plain: [1, 0, 0], hoops: [11, 1, 1], pinstripe: [38, 0.5, 2], checks: [15, 0.55, 3] };

// cuts: [trunk, left, right] in metres; holes: 0 whole .. 1 in tatters
export function clothMaterial(color, maps, { rim = 0.15, rimColor = 0xffffff, seed = new THREE.Vector3(), wounds = noWounds(), cuts = [0, 0, 0], holes = 0.3, pattern = 'plain', patternColor = 0x000000, buttons = 0, roughness = 0.95 } = {}) {
  return rimmed(new THREE.MeshStandardMaterial({
    color, vertexColors: true, roughness, metalness: 0, side: THREE.DoubleSide,
  }), rim, rimColor, 'cloth', {
    skinTex: { value: maps.map }, skinNrm: { value: maps.normalMap }, texScale: { value: 3 }, bump: { value: 0.004 },
    seed: { value: seed }, wounds, cuts: { value: new THREE.Vector3(...cuts) },
    pattern: { value: new THREE.Vector4(...PATTERNS[pattern], 1 - holes * 0.4) }, patternColor: { value: new THREE.Color(patternColor) }, buttons: { value: buttons }, stained: { value: 0 },
  });
}
