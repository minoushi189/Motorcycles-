// Renderer, scene and the front-on chase camera (docs/3d-overrides.md: behind and above the player's eight,
// about 4 m up and 15 m back, looking down the course, gentle sway, smoothed follow).
import * as THREE from 'three';
import { toWorld } from './course.js';
import { DEBUG } from './debug.js';

export function createView(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1)); // budget: pixel ratio capped at 1
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.debug.checkShaderErrors = DEBUG; // driver warnings (e.g. D3D precision notes) only with ?debug
  renderer.info.autoReset = false; // reset once per frame so ?debug counts every pass (shadow, reflection, post)

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 3000);
  camera.layers.enable(1); // layer 1 = city buildings (not drawn in the water reflection)

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();
  return { renderer, scene, camera, resize };
}

// Chase camera. Positions come from course coordinates so it follows the bends.
const BACK = 15, UP = 4, AHEAD = 16, LOOK_UP = 0.8;
// Bridges on the course: the camera dips below each one's clearance as it passes underneath.
let bridgeList = [];
export function setCameraBridges(list) { bridgeList = list; }
function ceilingAt(s) {
  let c = UP;
  for (let i = 0; i < bridgeList.length; i++) {
    const b = bridgeList[i];
    c = Math.min(c, b.clearance - 0.9 + Math.max(0, Math.abs(s - b.s) - 5) * 0.18);
  }
  return Math.max(1.4, c);
}
const camGoal = new THREE.Vector3(), lookGoal = new THREE.Vector3(), look = new THREE.Vector3();
let primed = false;

export function updateChaseCamera(camera, dt, t, s, lat) {
  const camS = s - BACK;
  toWorld(camS, lat * 0.6, Math.min(UP + Math.sin(t * 0.5) * 0.15, ceilingAt(camS)), camGoal);
  camGoal.x += Math.sin(t * 0.37) * 0.35; // gentle sway
  toWorld(s + AHEAD, lat * 0.35, LOOK_UP, lookGoal);
  if (!primed) { camera.position.copy(camGoal); look.copy(lookGoal); primed = true; }
  const k = 1 - Math.exp(-3.5 * dt), kl = 1 - Math.exp(-5 * dt);
  camera.position.lerp(camGoal, k);
  look.lerp(lookGoal, kl);
  camera.lookAt(look);
}
export function snapChaseCamera() { primed = false; }
