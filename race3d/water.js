// Water. Phase 1: the approved look (olive-brown murky water, gentle ripples, sun glints) on vendored Water.js.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';

export function createWater(scene, textures, sunDir) {
  const water = new Water(new THREE.PlaneGeometry(3000, 3000), {
    textureWidth: 512, textureHeight: 512, waterNormals: textures.waterNormals,
    sunDirection: sunDir.clone().normalize(), sunColor: 0xffffff, waterColor: 0x34412b, distortionScale: 2.2, fog: true,
  });
  water.rotation.x = -Math.PI / 2;
  scene.add(water);
  const time = water.material.uniforms.time;
  function update(dt, camera) {
    time.value += dt * 0.6;
    water.position.set(camera.position.x, 0, camera.position.z - 600);
  }
  return { mesh: water, update };
}
