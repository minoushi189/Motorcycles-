// Lighting from the autumn HDRI: image-based environment + background, a sun DirectionalLight placed at the
// HDRI's brightest point, one tight 2048 shadow map on the player, soft haze coloured from the HDRI horizon,
// AgX tone mapping. Falls back to Sky.js if the HDRI is missing.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// Real-world orientation: late-October afternoon in Cambridge, sun in the south-west, ~22° up.
const SUN_AZIMUTH_DEG = 220;   // compass bearing (0 = north, 90 = east)

export function createLighting(renderer, scene, hdr) {
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;

  const sunDir = new THREE.Vector3();
  const horizon = new THREE.Color(0xc9cdc8);
  let sky = null;

  if (hdr) {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const { dir, horizonColor } = analyseHdr(hdr);
    // Rotate the HDRI about the vertical so its sun sits at the real afternoon bearing.
    // World: -z is north, +x east → bearing b gives direction (sin b, ·, -cos b).
    const b = THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG);
    const want = Math.atan2(-Math.cos(b), Math.sin(b)); // angle of (x, z) target
    const have = Math.atan2(dir.z, dir.x);
    const rot = have - want;                             // rotate the map by -rot about y
    scene.background = hdr;
    scene.backgroundRotation.set(0, rot, 0);
    scene.environmentRotation.set(0, rot, 0);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    pmrem.dispose();
    const c = Math.cos(-rot), s = Math.sin(-rot);
    sunDir.set(dir.x * c + dir.z * s, dir.y, -dir.x * s + dir.z * c).normalize();
    horizon.copy(horizonColor);
  } else {
    const b = THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG), el = THREE.MathUtils.degToRad(22);
    sunDir.set(Math.sin(b) * Math.cos(el), Math.sin(el), -Math.cos(b) * Math.cos(el));
    sky = new Sky();
    sky.scale.setScalar(2000);
    const u = sky.material.uniforms;
    u.turbidity.value = 6; u.rayleigh.value = 1.2; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    u.cloudCoverage.value = 0.25; u.sunPosition.value.copy(sunDir);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Scene(); env.add(sky);
    scene.environment = pmrem.fromScene(env).texture;
    env.remove(sky); scene.add(sky);
    pmrem.dispose();
  }
  scene.environmentIntensity = 0.9;
  // Soft autumn haze, tinted from the sky near the horizon.
  scene.fog = new THREE.FogExp2(horizon.clone().lerp(new THREE.Color(0xd9d4c8), 0.35), 0.0016);

  // Warm, low sun.
  const sunLight = new THREE.DirectionalLight(0xffe2bd, 3.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  const sc = sunLight.shadow.camera;
  sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 400;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight, sunLight.target);

  // Keep the shadow frustum centred on the player, snapped to shadow texels so edges don't shimmer.
  const texel = 90 / 2048;
  function update(focus, camera) {
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    sunLight.target.position.set(fx, 0, fz);
    sunLight.position.set(fx + sunDir.x * 200, sunDir.y * 200, fz + sunDir.z * 200);
    if (sky) sky.position.copy(camera.position);
  }
  return { sunDir, sunLight, update, horizon };
}

// Find the sun (brightest texel) and the average horizon colour in an equirectangular HDR.
function analyseHdr(tex) {
  const { data, width: W, height: H } = tex.image;
  const half = data instanceof Uint16Array;
  const val = (i) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  const ch = data.length / (W * H);
  let best = -1, bx = 0, by = 0;
  const hc = [0, 0, 0]; let hn = 0;
  const step = 2;
  for (let y = 0; y < H / 2; y += step) {           // upper hemisphere only (flipY: row 0 = top)
    for (let x = 0; x < W; x += step) {
      const i = (y * W + x) * ch;
      const r = val(i), g = val(i + 1), b = val(i + 2);
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum > best) { best = lum; bx = x; by = y; }
      if (y > H * 0.42) { hc[0] += r; hc[1] += g; hc[2] += b; hn++; }
    }
  }
  const u = (bx + 0.5) / W, v = 1 - (by + 0.5) / H;
  const el = (v - 0.5) * Math.PI, az = (u - 0.5) * 2 * Math.PI;
  // three.js equirect lookup: u = atan(dir.z, dir.x) / 2π + 0.5
  const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
  const m = Math.max(hc[0], hc[1], hc[2]) || 1;
  const horizonColor = new THREE.Color(hc[0] / m, hc[1] / m, hc[2] / m).multiplyScalar(0.85);
  return { dir, horizonColor };
}
