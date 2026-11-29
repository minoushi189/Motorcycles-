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
//   - a clipping plane at the waterline hides everything under the water (keel, fin, buried blades, legs), except an
//     object boat's own hull: that darkens gradually below the surface and fades into the river with depth.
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
// An object hull under the water (metres below the surface): darker from just above it over DARK_M, towards the
// river's colour, then see-through with depth so the river behind shows (FADE_FROM..FADE_TO, at most FADE_MAX).
// A hull that goes less deep than that (a candy cane, a pen) gets the same look squeezed into its own depth.
const DARK_M = 0.5, DARK_KEEP = 0.3, FADE_FROM = 0.1, FADE_TO = 1.5, FADE_MAX = 0.85;
const RIVER_LIN = '0.012, 0.026, 0.024';                    // dark green-brown water, linear

// Everything is clipped at the waterline (world y = 0) except materials marked underwater (below).
const WATER_CLIP = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)];
function clipUnderwater(obj) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!m.userData.underwater) m.clippingPlanes = WATER_CLIP;
  });
}
// A hull material that shows under the water: darker, then fading into the river (premultiplied alpha, so the 2D
// river behind the see-through canvas shows through). World y is the waterline at 0, in metres x BOAT_SCALE.
const f3 = (v) => v.toFixed(3);
function underwater(m) {
  m.userData.underwater = true;
  m.userData.water = { darkM: DARK_M, fadeFrom: FADE_FROM, fadeTo: FADE_TO };
  m.clippingPlanes = null;
  m.onBeforeCompile = (sh) => {
    const w = m.userData.water;
    sh.uniforms.uDarkM = { value: w.darkM }; sh.uniforms.uFadeFrom = { value: w.fadeFrom }; sh.uniforms.uFadeTo = { value: w.fadeTo };
    sh.vertexShader = 'varying float vWaterD;\n' + sh.vertexShader.replace('#include <project_vertex>',
      `#include <project_vertex>\n\tvWaterD = -(modelMatrix * vec4(transformed, 1.0)).y * ${f3(1 / BOAT_SCALE)};`);
    sh.fragmentShader = 'varying float vWaterD;\nuniform float uDarkM, uFadeFrom, uFadeTo;\n' + sh.fragmentShader
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
\tgl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * ${f3(DARK_KEEP)} + vec3(${RIVER_LIN}), smoothstep(-0.04, uDarkM, vWaterD));`)
      .replace('#include <premultiplied_alpha_fragment>', `#include <premultiplied_alpha_fragment>
\t{ float a = 1.0 - ${f3(FADE_MAX)} * smoothstep(uFadeFrom, uFadeTo, vWaterD); gl_FragColor *= vec4(vec3(a), a); }`);
  };
  m.customProgramCacheKey = () => 'underwater';
  return m;
}
// Fit the darkening and fading to how deep the hull goes (depth: metres from the waterline to its lowest point).
function fitUnderwater(obj, depth) {
  const darkM = Math.min(DARK_M, 0.75 * depth);
  const water = { darkM, fadeFrom: Math.min(FADE_FROM, 0.2 * depth), fadeTo: Math.min(FADE_TO, Math.max(1.5 * darkM, 1.4 * depth)) };
  obj.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.userData.underwater) m.userData.water = water;
  });
}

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
  renderer.localClippingEnabled = true;                     // nothing under the water but object hulls: WATER_CLIP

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
      seats.push({ i, near, seatNode, baseZ, rx: 0, ry: 0, pivot, tilt, oar, oarX0: oar.rotation.x, mixer,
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
    clipUnderwater(group);
    boats.push({ state, group, root, seats, visible: true, seed: boats.length * 2.7 + 0.6, waterY: WATER_Y });
  }

  // ---- an object as the boat ----
  // A scanned object (scan/: hull = { polygon, thickness, lengthM, crew, top, side }): the hull is the object's
  // outline extruded to its height, at the size the physics engine floated it, with the top photo on its top face and
  // the side photo along its sides. A ready-made object (race-real/objects.js: hull = { glb, matrix, lengthM, crew }):
  // the hull is the 3D model itself, placed by hull.matrix in the engine's body frame, as the engine floated it.
  // The crew is the engine's: a rower at each seat it found (fewer on a short object), on the side of its oar, the oar
  // on a rigger strut out to the engine's pin, and a cox. Each oar's pin is set at the height where the oar, held in
  // the rower's hands, buries its blade at the middle of the drive (seatOar), so hands and handles always meet.
  // The engine's body frame (x forward, y left = away from the camera's side... y < 0 is the player's side, z up) maps
  // to this file's model frame (bow +z, the near side -x, up y) as model = (body y, body z, body x).
  const oarBlade = new THREE.MeshStandardMaterial({ color: 0x7fb6d8, roughness: 0.35 });
  const strutGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6), strutMat = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.5 });
  const texLoader = new THREE.TextureLoader();
  const loadTex = (url) => { const t = texLoader.load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

  async function addObjectBoat(state, hull) {
    const model = hull.glb ? (await loader.loadAsync(hull.glb)).scene : null;
    const group = new THREE.Group(), root = new THREE.Group();
    group.add(root); group.scale.setScalar(SC); scene.add(group);
    const body = new THREE.Group();
    body.matrixAutoUpdate = false;
    body.matrix.set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1);      // body (x, y, z) -> model (y, z, x)
    root.add(body);
    let lift = 0, deckZ = 0;
    if (model) {
      // the model, as the engine floated it; metal has no reflections to show here, so it is toned down to stay light
      const place = new THREE.Group();
      place.matrixAutoUpdate = false;
      place.matrix.fromArray(hull.matrix);
      place.add(model);
      body.add(place);
      model.traverse((o) => {
        if (!o.isMesh) return;
        o.material = underwater(o.material.clone());
        if (o.material.metalness > 0.4) { o.material.metalness = 0.35; o.material.roughness = Math.max(0.3, o.material.roughness); }
      });
      body.updateMatrixWorld(true);
      deckZ = new THREE.Box3().setFromObject(place).max.y;                // model y = body z: the highest point
    } else ({ lift, deckZ } = extrudedHull(body, hull));
    body.updateMatrixWorld(true);
    fitUnderwater(body, Math.max(0.05, hull.crew.waterZ - new THREE.Box3().setFromObject(body).min.y));
    seatObjectCrew(state, hull, group, root, lift, deckZ);
  }

  // The scanned object's outline as a boat-shaped hull, in body; returns how far the engine's seats move up to its deck.
  function extrudedHull(body, hull) {

    // hull, shaped like a boat: the object's outline (at the engine's size, centred on its bounding box) is the deck,
    // just above the water; below it the sides curve in, like a boat's bilge, to a keel along the outline's midline.
    // The top photo covers the deck; the side photo (stretched per column so only the object shows) wraps the sides.
    const crewIn = hull.crew;
    let xl = Infinity, xh = -Infinity, yl = Infinity, yh = -Infinity;
    for (const [x, y] of hull.polygon) { xl = Math.min(xl, x); xh = Math.max(xh, x); yl = Math.min(yl, y); yh = Math.max(yh, y); }
    const k = hull.lengthM / (xh - xl), t = hull.thickness * hull.lengthM;
    const X0 = ((xl + xh) / 2) * k, Y0 = ((yl + yh) / 2) * k, L = (xh - xl) * k, W = (yh - yl) * k;
    const P = hull.polygon.map(([x, y]) => [x * k - X0, y * k - Y0]);
    const waterB = crewIn.waterZ;                                         // the waterline, body z
    const freeboard = Math.max(0.12, Math.min(t / 2 - waterB, 0.035 * L)); // boat-like: low above the water
    const deckZ = waterB + freeboard, keelZ = waterB - Math.max(0.25, 0.04 * L);
    const lift = deckZ - t / 2;                                           // the engine's deck was the slab's top
    // the outline's midline at x (half-way between its outermost edges there): where the keel runs
    const midY = (x0) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < P.length; i++) {
        const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
        if ((ax - x0) * (bx - x0) > 0 || ax === bx) continue;
        const y = ay + ((x0 - ax) / (bx - ax)) * (by - ay);
        lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      return lo <= hi ? (lo + hi) / 2 : 0;
    };
    const RINGS = 7, n = P.length, pos = [], uvs = [], idx = [];
    const mids = P.map(([x]) => midY(x));
    // sides: ring 0 is the deck edge, ring RINGS the keel
    for (let j = 0; j <= RINGS; j++) {
      const f = j / RINGS, shrink = Math.sqrt(Math.max(0, 1 - f * f)), z = deckZ + (keelZ - deckZ) * f;
      for (let i = 0; i <= n; i++) {                                      // the seam vertex repeated for the texture
        const [x, y] = P[i % n], m = mids[i % n];
        pos.push(x * (1 - 0.06 * f), m + (y - m) * shrink, z);            // a slight rake at the ends too
        uvs.push((x + L / 2) / L, 1 - f);
      }
    }
    const row = n + 1;
    for (let j = 0; j < RINGS; j++) for (let i = 0; i < n; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const sideCount = idx.length;
    // deck: the outline itself, flat
    const base = pos.length / 3;
    for (const [x, y] of P) { pos.push(x, y, deckZ); uvs.push((x + L / 2) / L, (y + W / 2) / W); }
    const tris = THREE.ShapeUtils.triangulateShape(P.map(([x, y]) => new THREE.Vector2(x, y)), []);
    for (const [a, b, c] of tris) idx.push(base + a, base + b, base + c);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.addGroup(0, sideCount, 1); geo.addGroup(sideCount, idx.length - sideCount, 0);
    geo.computeVertexNormals();
    const topTex = hull.top ? loadTex(hull.top) : null;
    const topMat = underwater(new THREE.MeshStandardMaterial({ map: topTex, color: topTex ? 0xffffff : 0xd8c27a, roughness: 0.55, side: THREE.DoubleSide }));
    const sideTex = hull.side ? loadTex(hull.side) : topTex;
    const sideMat = underwater(new THREE.MeshStandardMaterial({ map: sideTex, color: sideTex ? 0xffffff : 0xd8c27a, roughness: 0.5, side: THREE.DoubleSide }));
    body.add(new THREE.Mesh(geo, [topMat, sideMat]));
    return { lift, deckZ };
  }

  function seatObjectCrew(state, hull, group, root, lift, deckZ) {
    const crew = hull.crew, waterY = crew.waterZ;                          // the waterline, model y
    const seats = [];
    crew.rowers.forEach((r, idx) => {
      const near = r.side < 0;                                              // the player's side, nearer the camera
      // rower: on the deck, inboard of its pin by the same 0.85 m as in the eight, just bowwards of the pin
      const rx = r.pin[1] - r.side * 0.85, ry = r.seat[2] + lift, rz = r.pin[0] + 0.17;
      const rower = cloneSkinned(rowerG.scene);
      rower.position.set(rx, ry, rz);
      if (near) rower.scale.x = -1;
      const kit = near ? MATS.pink : MATS.light;
      rower.traverse((o) => { if (o.isSkinnedMesh) { o.frustumCulled = false; if (o.material?.name === 'Rower_Body' && kit) o.material = kit; } });
      root.add(rower);
      const mixer = new THREE.AnimationMixer(rower);
      mixer.clipAction(clip).play();
      // oar on its swivel: a copy of the eight's, at the engine's pin (across and along), at the height that puts the
      // blade in the water while the handle is in the hands
      const pivot = boatG.scene.getObjectByName(near ? 'OarPivot_1' : 'OarPivot_2').clone(true);
      const pinX = r.pin[1], pinZ = r.pin[0], mirror = near ? -1 : 1;
      const { pinY, scale } = seatOar(rx, ry, rz, mirror, pinX, pinZ, waterY);
      pivot.position.set(pinX, pinY, pinZ);
      const tilt = pivot.children.find((c) => c.name.startsWith('OarTilt')), oar = tilt.children[0];
      oar.traverse((o) => { if (o.isMesh && o.material.name === 'Oar_Blade_Paint') o.material = oarBlade; });
      oar.scale.x = scale;                                                  // a longer oar only if the hands need it
      root.add(pivot);
      // rigger: two struts from the deck edge out to the pin
      const edge = new THREE.Vector3(r.pin[1] - r.side * 0.45, ry, 0), pin = new THREE.Vector3(pinX, pinY, pinZ);
      for (const dz of [-0.3, 0.3]) {
        edge.z = pinZ + dz;
        const dir = new THREE.Vector3().subVectors(pin, edge), len = dir.length();
        const m = new THREE.Mesh(strutGeo, strutMat);
        m.position.copy(edge).addScaledVector(dir, 0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        m.scale.y = len;
        root.add(m);
      }
      seats.push({ i: idx + 1, near, seatNode: null, baseZ: rz, rx, ry, pivot, tilt, oar, oarX0: oar.rotation.x, mixer,
        pinX, pinY, pinZ, mirror, bladeOut: BLADE_OUT * scale });
    });
    if (crew.cox && crew.cox[2] + lift > waterY + 0.05) {                 // not a cox sitting in the water (a fork's handle)
      const cox = cloneSkinned(rowerG.scene);
      cox.position.set(crew.cox[1], crew.cox[2] + lift, crew.cox[0]); cox.rotation.y = Math.PI;
      cox.traverse((o) => { if (o.isSkinnedMesh) { o.frustumCulled = false; if (o.material?.name === 'Rower_Body' && MATS.cox) o.material = MATS.cox; } });
      root.add(cox);
      const m = new THREE.AnimationMixer(cox); m.clipAction(clip).play(); m.setTime(FINISH_T * 0.15);
    }
    state.blades3d = new Float32Array(24);
    for (let i = 0; i < 8; i++) state.blades3d[3 * i + 2] = i < seats.length ? 0 : -1;   // -1: no rower at this seat
    clipUnderwater(group);
    // below the boat: on the water just past the near blades (near pins are at -x)
    let reach = 1;
    for (const s of seats) if (s.near) reach = Math.max(reach, -s.pinX + s.bladeOut + 0.6);
    boats.push({ state, group, root, seats, visible: true, seed: boats.length * 2.7 + 0.6, waterY,
      tag: new THREE.Vector3(0, deckZ + 1.5, 0), tagBelow: new THREE.Vector3(-reach, waterY, 0) });
  }

  // An object's oar: the handle is always in the hands (poseSeat aims it at them), so the blade's depth is set by the
  // pin's height. Pick the height (and, if the hands end up beyond the handle, a longer oar) so that in the middle of
  // the drive the line from the hands through the pin buries the blade's middle 8 cm under the water. The eight's oar:
  // handle 0.8-1.18 m inboard of the pin, blade middle 2.25 m outboard.
  const GRIP_M = 1.0, BLADE_MID_M = 2.25, BURY_M = 0.08;
  function seatOar(rx, ry, rz, mirror, pinX, pinZ, waterY) {
    sampleAt(clipTime(DRIVE / 2));
    const hx = rx + mirror * lerpS(HAND, 3, 0), hy = ry + lerpS(HAND, 3, 1) + HANDLE_LIFT, hz = rz + lerpS(HAND, 3, 2);
    const g = Math.hypot(hx - pinX, hz - pinZ) || 1;
    let scale = 1, pinY = hy;
    for (let i = 0; i < 6; i++) {
      // blade middle = pinY - (hy - pinY) * r = waterY - BURY_M, with r = blade distance / hands distance from the pin
      const r = (BLADE_MID_M * scale) / Math.hypot(g, hy - pinY);
      pinY = (waterY - BURY_M + hy * r) / (1 + r);
      scale = Math.max(1, Math.hypot(g, hy - pinY) / (GRIP_M * 1.1));
    }
    return { pinY, scale };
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
    if (s.seatNode) s.seatNode.position.z = s.baseZ + (lerpS(ROOTZ, 1, 0) - ROOTZ[0]);
    // the hands (middle of both wrists) where this rower sits: the oar's handle points straight at them
    const hx = s.rx + s.mirror * lerpS(HAND, 3, 0), hy = s.ry + lerpS(HAND, 3, 1) + HANDLE_LIFT, hz = s.baseZ + lerpS(HAND, 3, 2);
    const dx = hx - s.pinX, dz = hz - s.pinZ, g = Math.hypot(dx, dz) || 1;
    s.pivot.rotation.set(0, Math.atan2(dz, -dx), 0);       // the pivot's -x (the handle) points at the hands
    s.tilt.rotation.set(0, 0, -Math.atan2(hy - s.pinY, g)); // ... and up or down to them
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
      b.group.position.set(st.X, (-b.waterY - st.bob) * SC, -st.Z);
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
    // an object boat's tags sit above its middle and below it (the drawn eight's anchors don't fit it)
    for (const b of boats) {
      if (!b.tag || !b.visible) continue;
      v.copy(b.tag); b.root.localToWorld(v);
      const Z = Math.max(0.5, -v.z);
      b.state.tagX = w / 2 + (F * v.x) / Z; b.state.tagY = HOR + (F * (CAM_H - v.y)) / Z;
      v.copy(b.tagBelow); b.root.localToWorld(v);
      const ZB = Math.max(0.5, -v.z);
      b.state.tagBX = w / 2 + (F * v.x) / ZB; b.state.tagBY = HOR + (F * (CAM_H - v.y)) / ZB;
    }

    // blade positions on the water, for eight.js's splashes (screen px in the unmirrored world frame)
    for (const b of boats) {
      if (!b.visible) continue;
      const out = b.state.blades3d;
      for (const s of b.seats) {
        v.set(s.bladeOut || BLADE_OUT, 0, 0); s.tilt.localToWorld(v);
        const Z = Math.max(0.5, -v.z), k = (s.i - 1) * 3;
        out[k] = w / 2 + (F * v.x) / Z; out[k + 1] = HOR + (F * CAM_H) / Z; out[k + 2] = Z;
      }
    }
  }

  return { canvas, addBoat, addObjectBoat, resize, render, boats, poseSeat };
}
