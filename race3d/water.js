// Water. Stage 1: vendored Water.js tuned towards murky Cam water (dark green-brown, only slightly reflective,
// fine ripples). Stage 4 adds Gerstner waves, foam, wakes and floating leaves.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { waterNormals } from './assets.js';

export const WATER = {
  size: 2.4,            // normal-map tiling (higher = finer ripples)
  timeScale: 0.9,
  distortion: 1.6,
  crossCurrent: 0,      // lens mode (later): sideways ripple drift in m/s; 0 in flat mode
  reflectivity: 0.3,    // max share of reflection at grazing angles: murky Cam water, not a mirror
  body: 0.6,            // sediment colour that shows at every angle (murky water is never black)
};

// Runtime patch of the vendored (MIT) Water.js shader string: scale the reflection so the water colour
// dominates. The vendored file itself is untouched.
function patchShader(material) {
  material.uniforms.reflectivity = { value: WATER.reflectivity };
  material.uniforms.body = { value: WATER.body };
  material.fragmentShader = material.fragmentShader
    .replace('uniform vec3 waterColor;', 'uniform vec3 waterColor;\nuniform float reflectivity;\nuniform float body;')
    .replace('vec3 scatter = max( 0.0, dot( surfaceNormal, eyeDirection ) ) * waterColor;',
      'vec3 scatter = ( body + ( 1.0 - body ) * max( 0.0, dot( surfaceNormal, eyeDirection ) ) ) * waterColor;')
    // reflections tinted by the murky water, and only a share of them at grazing angles
    .replace('reflectionSample + specularLight, reflectance', 'reflectionSample * mix( vec3( 1.0 ), waterColor * 4.0, 0.35 ) + specularLight, reflectance * reflectivity');
}

export function createWater(scene, sunDir) {
  const geo = new THREE.PlaneGeometry(1400, 1400);
  const water = new Water(geo, {
    textureWidth: 512, textureHeight: 512, waterNormals: waterNormals(),
    sunDirection: sunDir.clone().normalize(), sunColor: 0x8a7f6c, waterColor: 0x2a3320,
    distortionScale: WATER.distortion, fog: true,
  });
  water.rotation.x = -Math.PI / 2;
  patchShader(water.material);
  water.material.uniforms.size.value = WATER.size;
  water.receiveShadow = true;
  scene.add(water);
  const u = water.material.uniforms;
  const SNAP = 50;
  function update(dt, camera) {
    u.time.value += dt * WATER.timeScale;
    // Follow the camera in coarse steps (the normal map is world-space, so snapping is invisible).
    water.position.set(Math.round(camera.position.x / SNAP) * SNAP, 0, Math.round(camera.position.z / SNAP) * SNAP);
  }
  return { mesh: water, update };
}
