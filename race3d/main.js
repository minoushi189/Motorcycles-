// Boot: load assets (with progress), build the scene, warm up shaders, then start shared/loop.js.
import * as THREE from 'three';
import { startLoop } from '../shared/loop.js';
import { loadAssets } from './assets.js';
import { createView, updateChaseCamera, snapChaseCamera } from './view3d.js';
import { createLighting } from './lighting.js';
import { createWater } from './water.js';
import { createBanks } from './env/banks.js';
import { createEight } from './props/eight.js';
import { createHoverboat } from './props/hoverboat.js';
import { createRace } from './race.js';
import { createHud } from './hud.js';
import { createDebug } from './debug.js';
import { toWorld, yawAt } from './course.js';

const $ = (id) => document.getElementById(id);
const lbar = $('lbar'), lmsg = $('lmsg');
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
async function progress(f, msg) { lbar.style.transform = `scaleX(${f})`; if (msg) lmsg.textContent = msg; await nextFrame(); }

async function boot() {
  await progress(0.02, 'Loading assets…');
  const assets = await loadAssets((f) => { lbar.style.transform = `scaleX(${0.02 + f * 0.48})`; });
  if (assets.missing.length) console.info(`race3d: ${assets.missing.length} asset(s) missing, using placeholders:`, assets.missing);

  await progress(0.5, 'Building the river…');
  const { renderer, scene, camera } = createView($('c'));
  const lighting = createLighting(renderer, scene);
  const water = createWater(scene, assets.textures, lighting.sunDir);
  createBanks(scene);

  await progress(0.7, 'Boating crews…');
  const eight = createEight(); scene.add(eight.group);
  const hover = createHoverboat(scene); scene.add(hover.group);
  const race = createRace();
  const hud = createHud();
  const debug = createDebug(renderer);
  const st = race.state;

  const tmp = new THREE.Vector3();
  function place(dt, t) {
    toWorld(st.s, st.lat, Math.sin(t * 2) * 0.04, eight.group.position);
    eight.group.rotation.set(0, yawAt(st.s), Math.sin(t * 1.3) * 0.01);
    eight.animate(st.phase);
    toWorld(st.ox.s, st.ox.lat, 0, tmp);
    hover.group.position.x = tmp.x; hover.group.position.z = tmp.z;
    hover.group.rotation.y = yawAt(st.ox.s);
    hover.animate(dt, t, st.ox.running);
    updateChaseCamera(camera, dt, t, st.s, st.lat);
    lighting.sky.position.copy(camera.position);
    lighting.update(eight.group.position);
    water.update(dt, camera);
  }

  await progress(0.85, 'Warming up shaders…');
  place(0, 0);
  // Compile every shader now, including objects that start hidden (smoke, effects), so nothing compiles mid-race.
  const hidden = [];
  scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  renderer.compile(scene, camera);
  for (let i = 0; i < 3; i++) { renderer.info.reset(); renderer.render(scene, camera); await nextFrame(); }
  for (const o of hidden) o.visible = false;
  await progress(1, 'Ready');
  $('loading').classList.add('done');
  addEventListener('keydown', (e) => { if (e.key === 'r' || e.key === 'R') snapChaseCamera(); });

  debug.resetWorst();
  const stats = startLoop((dt, t) => {
    race.update(dt);
    place(dt, st.t);
    renderer.info.reset();
    renderer.render(scene, camera);
    hud.update(dt, st);
    debug.frame(dt, stats);
  });
  // Read-only hook for headless checks (DevTools protocol): the same numbers as the ?debug overlay.
  window.__race3d = { snapshot: () => ({ ...debug.snapshot(stats), raceT: +st.t.toFixed(1), s: Math.round(st.s) }) };
}

boot().catch((e) => {
  $('err').style.display = 'block';
  $('err').textContent = 'The 3D view failed to start: ' + e.message;
  console.error(e);
});
