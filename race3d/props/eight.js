// The Cambridge eight. Phase 1: the approved page's model and oar animation, ported (rebuilt in phase 4).
// Rowers and oars are InstancedMeshes (one draw call per part instead of one per rower).
import * as THREE from 'three';

export const CAM_BLUE = 0xa3c1ad;
const N = 8;

export function createEight() {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 16), new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.35, metalness: 0.05 }));
  hull.scale.set(0.38, 0.22, 9.2); hull.position.y = 0.1; hull.castShadow = true; g.add(hull);
  const deckStripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, 15), new THREE.MeshStandardMaterial({ color: CAM_BLUE }));
  deckStripe.position.y = 0.32; g.add(deckStripe);
  const kit = new THREE.MeshStandardMaterial({ color: CAM_BLUE, roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9ae8c, roughness: 0.8 });
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: CAM_BLUE, roughness: 0.4 });

  const bodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 0.5, 4, 8), kit, N);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.15, 16, 12), skin, N);
  const shafts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 6), shaftMat, N);
  const blades = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.2, 0.04), bladeMat, N);
  for (const m of [bodies, heads, shafts, blades]) {
    m.castShadow = true; m.frustumCulled = false; // bounds move with the stroke; the boat is always in view
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.add(m);
  }

  const cox = new THREE.Group(); cox.position.set(0, 0.3, 7.3);
  const cb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), new THREE.MeshStandardMaterial({ color: 0x1f2a24 }));
  cb.scale.set(1, 1.2, 1); cb.position.y = 0.3;
  const ch = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshStandardMaterial({ color: CAM_BLUE })); ch.position.y = 0.72;
  cox.add(cb, ch); g.add(cox);

  // Fixed local transforms of each part relative to its rower / oar pivot.
  const L_BODY = new THREE.Matrix4().makeTranslation(0, 0.45, 0);
  const L_HEAD = new THREE.Matrix4().makeTranslation(0, 0.95, 0);
  const L_SHAFT = [-1, 1].map((side) => new THREE.Matrix4().makeTranslation(side * 1.5, 0, 0).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
  const L_BLADE = [-1, 1].map((side) => new THREE.Matrix4().makeTranslation(side * 3.25, 0, 0));
  const base = new THREE.Matrix4(), rot = new THREE.Matrix4(), out = new THREE.Matrix4(), e = new THREE.Euler();

  // phase: stroke cycle position in strokes (continuous).
  function animate(phase) {
    const sw = Math.sin(phase * Math.PI);
    for (let k = 0; k < N; k++) {
      const z = -5.6 + k * 1.45, side = k % 2 ? 1 : -1, si = side > 0 ? 1 : 0;
      // Rower: lean.
      base.makeTranslation(0, 0.35, z).multiply(rot.makeRotationX(sw * 0.35));
      bodies.setMatrixAt(k, out.multiplyMatrices(base, L_BODY));
      heads.setMatrixAt(k, out.multiplyMatrices(base, L_HEAD));
      // Oar: sweep about the rigger pin, dip on the drive, lift on the recovery.
      e.set(0, side * sw * 0.55, side * (sw > 0 ? -0.08 : 0.12));
      base.makeTranslation(side * 0.55, 0.55, z).multiply(rot.makeRotationFromEuler(e));
      shafts.setMatrixAt(k, out.multiplyMatrices(base, L_SHAFT[si]));
      blades.setMatrixAt(k, out.multiplyMatrices(base, L_BLADE[si]));
    }
    bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
    shafts.instanceMatrix.needsUpdate = blades.instanceMatrix.needsUpdate = true;
  }
  animate(0);
  return { group: g, animate };
}
