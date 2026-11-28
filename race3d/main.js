// Boot: load map data + assets (with progress), build the scene, warm up shaders, then start shared/loop.js.
import * as THREE from 'three';
import { startLoop } from '../shared/loop.js';
import { loadAssets } from './assets.js';
import { createView, updateChaseCamera, snapChaseCamera } from './view3d.js';
import { createLighting } from './lighting.js';
import { createWater } from './water.js';
import { createGround } from './env/ground.js';
import { buildEight, CAM, OXF } from './props/eight.js';
import { createRace } from './race.js';
import { createHud } from './hud.js';
import { createDebug } from './debug.js';
import { initCourse, toWorld, yawAt, START_S } from './course.js';

const $ = (id) => document.getElementById(id);
const lbar = $('lbar'), lmsg = $('lmsg');
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
async function progress(f, msg) { lbar.style.transform = `scaleX(${f})`; if (msg) lmsg.textContent = msg; await nextFrame(); }

async function boot() {
  const { renderer, scene, camera } = createView($('c'));
  await progress(0.02, 'Loading Cambridge…');
  const assets = await loadAssets(renderer, (f) => { lbar.style.transform = `scaleX(${0.02 + f * 0.5})`; });
  if (assets.missing.length) console.info(`race3d: ${assets.missing.length} asset file(s) missing, using placeholders:`, assets.missing);
  initCourse(assets.data);

  await progress(0.55, 'Building the river…');
  const lighting = createLighting(renderer, scene, assets.hdr);
  const water = createWater(scene, lighting.sunDir);
  createGround(scene, assets.data, assets.sets);

  await progress(0.75, 'Boating crews…');
  const cam = buildEight(CAM); scene.add(cam.group);
  const oxf = buildEight(OXF); scene.add(oxf.group);
  const race = createRace();
  const hud = createHud();
  const debug = createDebug(renderer);
  const st = race.state;

  function place(dt, t) {
    const s = START_S + st.s, so = START_S + st.ox.s;
    toWorld(s, st.lat, Math.sin(t * 2) * 0.03, cam.group.position);
    cam.group.rotation.set(0, yawAt(s), Math.sin(t * 1.3) * 0.008);
    cam.animate(st.phase);
    toWorld(so, st.ox.lat, Math.sin(t * 2 + 1) * 0.03, oxf.group.position);
    oxf.group.rotation.set(0, yawAt(so), 0);
    oxf.animate(st.ox.phase);
    updateChaseCamera(camera, dt, t, s, st.lat);
    lighting.update(cam.group.position, camera);
    water.update(dt, camera);
  }

  // ?exp=… switches features off for performance experiments (debug only).
  const exp = new URLSearchParams(location.search).get('exp') || '';
  if (exp.includes('noreflect')) water.mesh.onBeforeRender = () => {};
  if (exp.includes('nowater')) water.mesh.visible = false;
  if (exp.includes('noshadow')) renderer.shadowMap.enabled = false;
  if (exp.includes('nobg')) scene.background = null;
  if (exp.includes('noground')) scene.traverse((o) => { if (o.isMesh && o.renderOrder <= -8 && o.renderOrder >= -10) o.visible = false; });

  await progress(0.88, 'Warming up shaders…');
  place(0, 0);
  // Compile every shader now, including objects that start hidden, so nothing compiles mid-race.
  const hidden = [];
  scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  renderer.compile(scene, camera);
  for (let i = 0; i < 3; i++) { renderer.info.reset(); renderer.render(scene, camera); await nextFrame(); }
  for (const o of hidden) o.visible = false;
  await progress(1, 'Ready');
  $('loading').classList.add('done');
  addEventListener('keydown', (e) => { if (e.key === 'r' || e.key === 'R') snapChaseCamera(); });

  debug.resetWorst();
  const stats = startLoop((dt) => {
    race.update(dt);
    place(dt, st.t);
    renderer.info.reset();
    debug.gpuBegin();
    renderer.render(scene, camera);
    debug.gpuEnd();
    hud.update(dt, st);
    debug.frame(dt, stats);
  });
  // Read-only hook for headless checks (DevTools protocol): the same numbers as the ?debug overlay.
  window.__race3d = {
    snapshot: () => ({ ...debug.snapshot(stats), raceT: +st.t.toFixed(1), s: Math.round(st.s) }),
    // Jump along the course (for screenshots of a given landmark): ?at=<metres from start>.
    jump: (m) => { st.s = m; st.ox.s = m + 12; snapChaseCamera(); },
  };
  const at = new URLSearchParams(location.search).get('at');
  if (at) window.__race3d.jump(+at);
}

boot().catch((e) => {
  $('err').style.display = 'block';
  $('err').textContent = 'The 3D view failed to start: ' + e.message;
  console.error(e);
});
