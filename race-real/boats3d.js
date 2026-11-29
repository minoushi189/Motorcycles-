// The two eights drawn from the team's 3D models (assets/models/eight.glb, rower.glb) with the vendored three.js,
// in a see-through WebGL layer between the 2D river (behind) and the 2D foreground (near floaters, splashes, text).
//
// The 3D camera is the 2D camera exactly (camera.js: focal length F, horizon HOR, height CAM_H, looking level), so
// the models land where the drawn boat used to and every distance, limit and Pulfrich speed stays the same.
// eight.js still owns each boat's state (distance Z, sideways X, yaw, bob, the two stroke phases); this module only
// poses the models from it every frame:
//   - each rower plays the model's "Stroke" clip, scrubbed to the seat's stroke phase (near side = your strokes),
//     and slides its seat with it; odd seats (the near, starboard side) are mirrored so their hands sweep correctly;
//   - each oar is turned on its swivel to point at its rower's hands, and tilted to the hands' height, which lifts
//     the blade on the recovery and buries it on the drive; it feathers (turns flat) during the recovery;
//   - a clipping plane at the waterline hides everything under the water (keel, fin, buried blades).
// Both hulls white. Cambridge: light-blue accents (sheer stripe, blades), pink near side (the rowers you control),
// light-blue far side. Oxford: dark-blue accents (stripe, the model's navy blades) and the model's navy kit.
// Each hull also wobbles a little (roll, pitch, heave), so it sits in the water rather than on rails.
// Blade positions on the water are handed back to eight.js (boat.blades3d) for the catch splashes and puddles.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { cam } from './camera.js';
import { BOAT_SCALE, DRIVE } from './eight.js';

const SC = BOAT_SCALE;
const WATER_Y = -0.05;            // model height of the waterline (hull from -0.185 to +0.105)
const RIG_SHIFT = -0.25;          // rowers, seats, slides and stretchers moved 25 cm sternwards so hands meet handles
const FINISH_T = 0.84;            // the clip: catch at 0 s, finish (hands in) at 0.84 s, back to the catch at its end
const HANDLE_LIFT = 0.05;         // fists hold the top of the handle
const BLADE_OUT = 2.4;            // m from the pin to the middle of the blade
const SAMPLES = 96;               // clip samples for the hands and the slide
const KITS = {
  pink: [214, 70, 142],           // Cambridge near side
  light: [120, 176, 214],         // Cambridge far side
  cox: [52, 58, 66],
};
const HULL = { cambridge: 0xf3f4f1, oxford: 0xf3f4f1 };     // white gelcoat (sRGB)
const STRIPE = { cambridge: 0x7fb6d8, oxford: 0x1b2e66 };   // the accent along the sheer
const BLADE = { cambridge: 0x7fb6d8, oxford: null };          // null: keep the model's navy
// Wobble (radians / metres): a slow roll from the water plus the crew's balance, a pitch with each stroke, and heave.
const ROLL_WATER = 0.016, ROLL_CREW = 0.012, PITCH_STROKE = 0.007, HEAVE = 0.012;

// Navy unisuit pixels in the rower's texture take a new colour (shading kept by the brightness ratio).
function recolourKit(image, rgb) {
  const c = document.createElement('canvas');
  c.width = image.width; c.height = image.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(image, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], g = p[i + 1], b = p[i + 2];
    if (b - r > 30 && b > g + 10 && r < 110) {
      const k = (r + g + b) / 154;                       // the navy (22, 40, 92) sums to ~154
      p[i] = Math.min(255, rgb[0] * k); p[i + 1] = Math.min(255, rgb[1] * k); p[i + 2] = Math.min(255, rgb[2] * k);
    }
  }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export async function createBoats3D() {
  const loader = new GLTFLoader();
  const [boatG, rowerG] = await Promise.all([
    loader.loadAsync('../assets/models/eight.glb'),
    loader.loadAsync('../assets/models/rower.glb'),
  ]);
  const clip = rowerG.animations[0];
  const DUR = clip.duration;

  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:1';
  document.body.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)];   // nothing under the water

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe4eef6, 0x3c4a42, 1.5));
  const sun = new THREE.DirectionalLight(0xfff4e2, 2.4);
  sun.position.set(-6, 9, 5);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera();
  camera.matrixAutoUpdate = true;

  // ---- rower kit materials ----
  let bodyMat = null;
  rowerG.scene.traverse((o) => { if (o.isMesh && o.material?.name === 'Rower_Body') bodyMat = o.material; });
  const kitMat = (rgb) => {
    if (!bodyMat?.map?.image) return bodyMat;
    const m = bodyMat.clone();
    m.map = recolourKit(bodyMat.map.image, rgb);
    return m;
  };
  const MATS = { navy: bodyMat, pink: kitMat(KITS.pink), light: kitMat(KITS.light), cox: kitMat(KITS.cox) };

  // ---- the stroke clip, sampled once: hands (middle of both wrists) and the pelvis slide, relative to the rower ----
  const HAND = new Float32Array(SAMPLES * 3), ROOTZ = new Float32Array(SAMPLES);
  {
    const probe = cloneSkinned(rowerG.scene);
    const mixer = new THREE.AnimationMixer(probe);
    mixer.clipAction(clip).play();
    const wl = probe.getObjectByName('wristL'), wr = probe.getObjectByName('wristR'), root = probe.getObjectByName('root');
    const a = new THREE.Vector3(), b = new THREE.Vector3(), r = new THREE.Vector3();
    for (let i = 0; i < SAMPLES; i++) {
      mixer.setTime((DUR * i) / SAMPLES);
      probe.updateMatrixWorld(true);
      wl.getWorldPosition(a); wr.getWorldPosition(b); root.getWorldPosition(r);
      HAND[3 * i] = (a.x + b.x) / 2; HAND[3 * i + 1] = (a.y + b.y) / 2; HAND[3 * i + 2] = (a.z + b.z) / 2;
      ROOTZ[i] = r.z;
    }
  }
  // stroke phase (0 catch, DRIVE finish, 1 catch) -> clip time
  const clipTime = (p) => (p < DRIVE ? (p / DRIVE) * FINISH_T : FINISH_T + ((p - DRIVE) / (1 - DRIVE)) * (DUR - FINISH_T));
  let SI = 0, SF = 0;              // sample index and fraction for the last clipTime (scratch)
  const sampleAt = (t) => { const f = ((t / DUR) * SAMPLES) % SAMPLES; SI = Math.floor(f); SF = f - SI; };
  const lerpS = (arr, stride, k) => {
    const i0 = SI * stride + k, i1 = ((SI + 1) % SAMPLES) * stride + k;
    return arr[i0] + (arr[i1] - arr[i0]) * SF;
  };

  const boats = [];
  const v = new THREE.Vector3();

  function addBoat(state, crew) {
    const root = boatG.scene.clone(true);
    const group = new THREE.Group();
    group.add(root);
    group.scale.setScalar(SC);
    scene.add(group);
    // the crew's colours: hull, stripe and blades (materials cloned per boat; setHex takes sRGB)
    root.traverse((o) => {
      if (!o.isMesh) return;
      const name = o.material.name;
      let hex = null;
      if (name === 'Hull_Gelcoat_Yellow') hex = HULL[crew];
      else if (name === 'Hull_Stripe_Navy') hex = STRIPE[crew];
      else if (name === 'Oar_Blade_Paint') hex = BLADE[crew];
      if (hex == null) return;
      o.material = o.material.clone(); o.material.color.setHex(hex);
    });
    const seats = [];
    for (let i = 1; i <= 8; i++) {
      const seatNode = root.getObjectByName('Seat_' + i), pivot = root.getObjectByName('OarPivot_' + i);
      const tilt = root.getObjectByName('OarTilt_' + i), oar = root.getObjectByName('Oar_' + i);
      for (const n of ['Stretcher_' + i, 'Tracks_' + i]) { const o = root.getObjectByName(n); if (o) o.position.z += RIG_SHIFT; }
      const baseZ = seatNode.position.z + RIG_SHIFT;
      const near = i % 2 === 1;                           // odd seats: starboard, towards the camera
      const rower = cloneSkinned(rowerG.scene);
      rower.position.set(0, 0, baseZ);
      if (near) rower.scale.x = -1;                         // the clip is rowed on the port side: mirror it
      const kit = crew === 'oxford' ? MATS.navy : near ? MATS.pink : MATS.light;
      rower.traverse((o) => {
        if (o.isSkinnedMesh) { o.frustumCulled = false; if (o.material?.name === 'Rower_Body' && kit) o.material = kit; }
      });
      root.add(rower);
      const mixer = new THREE.AnimationMixer(rower);
      mixer.clipAction(clip).play();
      seats.push({ i, near, seatNode, baseZ, pivot, tilt, oar, oarX0: oar.rotation.x, mixer,
        pinX: pivot.position.x, pinY: pivot.position.y + tilt.position.y, pinZ: pivot.position.z, mirror: near ? -1 : 1 });
    }
    // the cox: a rower facing the bow at the stern seat, still
    const cox = cloneSkinned(rowerG.scene);
    cox.position.set(0, 0, -5.55); cox.rotation.y = Math.PI;
    cox.traverse((o) => { if (o.isSkinnedMesh) { o.frustumCulled = false; if (o.material?.name === 'Rower_Body' && MATS.cox) o.material = MATS.cox; } });
    root.add(cox);
    const coxMixer = new THREE.AnimationMixer(cox);
    coxMixer.clipAction(clip).play(); coxMixer.setTime(FINISH_T * 0.15);
    state.blades3d = new Float32Array(24);
    boats.push({ state, group, root, seats, visible: true, seed: boats.length * 2.7 + 0.6 });
  }

  function resize(w, h) {
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    renderer.setSize(w, h, false);
  }

  // Pose one seat: rower on its clip time, seat slide, oar aimed at the hands, feathered on the recovery.
  function poseSeat(s, phase) {
    const t = clipTime(phase);
    s.mixer.setTime(t);
    sampleAt(t);
    s.seatNode.position.z = s.baseZ + (lerpS(ROOTZ, 1, 0) - ROOTZ[0]);
    const hx = s.mirror * lerpS(HAND, 3, 0), hy = lerpS(HAND, 3, 1) + HANDLE_LIFT, hz = s.baseZ + lerpS(HAND, 3, 2);
    const dx = hx - s.pinX, dz = hz - s.pinZ, g = Math.hypot(dx, dz) || 1;
    s.pivot.rotation.set(0, Math.atan2(dz, -dx), 0);       // the pivot's -x (the handle) points at the hands
    const dyh = hy - s.pinY;
    s.tilt.rotation.set(0, 0, -Math.asin(Math.max(-0.9, Math.min(0.9, dyh / g))));
    // feather: square on the drive and at the catch, flat for the middle of the recovery
    let f = 0;
    if (phase >= DRIVE) {
      const k = (phase - DRIVE) / (1 - DRIVE);
      f = k < 0.1 ? k / 0.1 : k < 0.78 ? 1 : k < 0.9 ? 1 - (k - 0.78) / 0.12 : 0;
    }
    s.oar.rotation.x = s.oarX0 + (s.near ? -1 : 1) * f * (Math.PI / 2);
  }

  function render(fwdSign) {
    const { w, h, F, HOR, CAM_H } = cam;
    if (!w || !h) return;
    // the 2D camera as a projection: principal point at (w/2, HOR), focal length F px, at CAM_H, looking level
    const n = 0.5;
    camera.position.set(0, CAM_H, 0);
    camera.rotation.set(0, 0, 0);
    camera.updateMatrixWorld();
    camera.projectionMatrix.makePerspective(-n * (w / 2) / F, n * (w / 2) / F, n * HOR / F, -n * (h - HOR) / F, n, 400);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    canvas.style.transform = fwdSign < 0 ? 'scaleX(-1)' : '';

    for (const b of boats) {
      const st = b.state;
      // world: X right (forward), Z away -> three: x = X, z = -Z; the model's bow (+z) points forward, starboard (-x)
      // towards the camera; yaw > 0 turns the bow away
      b.group.position.set(st.X, (-WATER_Y - st.bob) * SC, -st.Z);
      b.group.rotation.set(0, Math.PI / 2 + st.yaw, 0);
      // wobble in the boat's own frame (long axis = model z): roll from the water and from the two sides pulling
      // out of time, pitch with the far side's stroke (the bow lifts on the drive), and a little heave
      const tt = st.t, sd = b.seed, TAU = Math.PI * 2;
      const roll = ROLL_WATER * (Math.sin(tt * 1.15 + sd) * 0.7 + Math.sin(tt * 2.6 + sd * 1.7) * 0.3)
        + ROLL_CREW * (Math.sin(TAU * st.phaseNear) - Math.sin(TAU * st.phaseFar));
      const pitch = PITCH_STROKE * Math.sin(TAU * st.phaseFar + 0.8) + 0.003 * Math.sin(tt * 1.7 + sd);
      b.root.rotation.set(pitch, 0, roll);
      b.root.position.y = HEAVE * Math.sin(tt * 1.9 + sd * 0.5);
      const halfPx = (F * 13 * SC) / st.Z;                  // skip a boat that is entirely off screen
      b.visible = Math.abs((F * st.X) / st.Z) < w / 2 + halfPx;
      b.group.visible = b.visible;
      if (!b.visible) continue;
      for (const s of b.seats) poseSeat(s, s.near ? st.phaseNear : st.phaseFar);
    }
    renderer.render(scene, camera);

    // blade positions on the water, for eight.js's splashes (screen px in the unmirrored world frame)
    for (const b of boats) {
      if (!b.visible) continue;
      const out = b.state.blades3d;
      for (const s of b.seats) {
        v.set(BLADE_OUT, 0, 0); s.tilt.localToWorld(v);
        const Z = Math.max(0.5, -v.z), k = (s.i - 1) * 3;
        out[k] = w / 2 + (F * v.x) / Z; out[k + 1] = HOR + (F * CAM_H) / Z; out[k + 2] = Z;
      }
    }
  }

  return { canvas, addBoat, resize, render };
}
