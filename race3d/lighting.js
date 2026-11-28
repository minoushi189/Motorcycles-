// Lighting. Phase 1: the approved page's daylight Sky.js setup, ported as-is.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export function createLighting(renderer, scene) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.55;
  scene.fog = new THREE.Fog(0xd3dcdc, 250, 1600);

  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 32), THREE.MathUtils.degToRad(200));
  const sky = new Sky();
  sky.scale.setScalar(2000);
  const su = sky.material.uniforms;
  su.turbidity.value = 5; su.rayleigh.value = 1.1; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.8;
  su.cloudCoverage.value = 0; // r186 adds clouds; the approved look had none
  su.sunPosition.value.copy(sunDir);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(sky);
  scene.environment = pmrem.fromScene(envScene).texture;
  envScene.remove(sky);
  scene.add(sky);
  pmrem.dispose();

  const sunLight = new THREE.DirectionalLight(0xfff4e6, 2.6);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  Object.assign(sunLight.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 200 });
  scene.add(sunLight, sunLight.target);
  scene.add(new THREE.HemisphereLight(0xdfeaf2, 0x55663f, 0.6));

  // Keep the shadow frustum on the player.
  function update(focus) {
    sunLight.position.copy(focus).addScaledVector(sunDir, 120);
    sunLight.target.position.copy(focus);
  }
  return { sunDir, sunLight, sky, update };
}
