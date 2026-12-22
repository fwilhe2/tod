// What the ghouls' materials have in common.
import * as THREE from 'three';

// Moonlit rim + hit flash + burn-away dissolve, injected into each zombie
// surface: the rim separates silhouettes from the dark street, every landed
// letter flares the body, and on death the flesh burns away from a noise
// front with a glowing ember edge.
export function rimmed(mat, rim, rimColor) {
  mat.userData.hit = { value: 0 };
  mat.userData.dissolve = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: new THREE.Color(rimColor).multiplyScalar(rim) };
    shader.uniforms.hitFlash = mat.userData.hit;
    shader.uniforms.dissolve = mat.userData.dissolve;
    shader.vertexShader = 'varying vec3 vBurnPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vBurnPos = position;'
    );
    shader.fragmentShader = `uniform vec3 rimColor;
      uniform float hitFlash, dissolve;
      varying vec3 vBurnPos;
      float bHash(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.3, 71.7))) * 43758.5453); }
      float bNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(bHash(i), bHash(i + vec3(1, 0, 0)), f.x), mix(bHash(i + vec3(0, 1, 0)), bHash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(bHash(i + vec3(0, 0, 1)), bHash(i + vec3(1, 0, 1)), f.x), mix(bHash(i + vec3(0, 1, 1)), bHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      ` + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
       float burnN = bNoise(vBurnPos * 14.0) * 0.6 + bNoise(vBurnPos * 41.0) * 0.4;
       if (burnN < dissolve) discard;
       float burnEdge = dissolve > 0.0 ? 1.0 - smoothstep(0.0, 0.07, burnN - dissolve) : 0.0;`
    ).replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       {
         float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
         float rim = pow(max(1.0 - ndv, 0.0), 4.0);
         totalEmissiveRadiance += rimColor * rim + vec3(1.0, 0.82, 0.7) * hitFlash * (0.25 + rim);
         // char just behind the front, white-hot embers right on it
         diffuseColor.rgb *= 1.0 - burnEdge * 0.85;
         totalEmissiveRadiance += mix(vec3(2.5, 0.5, 0.08), vec3(5.0, 3.2, 1.2), burnEdge * burnEdge) * burnEdge;
       }`
    );
  };
  mat.customProgramCacheKey = () => 'zombie-rim';
  return mat;
}
