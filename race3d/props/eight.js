// Rowing eight shared by both crews: buildEight(colours). Stage 1 keeps the simple model (rebuilt in stage 5).
// Rowers and oars are InstancedMeshes (one draw call per part).
import * as THREE from 'three';

export const CAM = { kit: 0xa3c1ad, blade: 0xa3c1ad, stripe: 0xa3c1ad };
export const OXF = { kit: 0x002147, blade: 0x002147, stripe: 0x002147 };
const N = 8;

export function buildEight(colours) {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 16), new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.35 }));
  hull.scale.set(0.3, 0.2, 8.6); hull.position.y = 0.1; hull.castShadow = true; g.add(hull);
  const deckStripe = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.02, 14), new THREE.MeshStandardMaterial({ color: colours.stripe }));
  deckStripe.position.y = 0.3; g.add(deckStripe);
  const kit = new THREE.MeshStandardMaterial({ color: colours.kit, roughness: 0.75 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc99d7f, roughness: 0.8 });
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: colours.blade, roughness: 0.4 });

  const bodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 0.5, 4, 8), kit, N);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 16, 12), skin, N);
  const shafts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 3.6, 6), shaftMat, N);
  const blades = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.2, 0.03), bladeMat, N);
  for (const m of [bodies, heads, shafts, blades]) {
    m.castShadow = true; m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.add(m);
  }
  const cox = new THREE.Group(); cox.position.set(0, 0.3, 7.0);
  const cb = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), new THREE.MeshStandardMaterial({ color: 0x1f2a24 }));
  cb.scale.set(1, 1.2, 1); cb.position.y = 0.3;
  const ch = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), kit); ch.position.y = 0.7;
  cox.add(cb, ch); g.add(cox);

  const L_BODY = new THREE.Matrix4().makeTranslation(0, 0.45, 0);
  const L_HEAD = new THREE.Matrix4().makeTranslation(0, 0.95, 0);
  const L_SHAFT = [-1, 1].map((side) => new THREE.Matrix4().makeTranslation(side * 1.5, 0, 0).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
  const L_BLADE = [-1, 1].map((side) => new THREE.Matrix4().makeTranslation(side * 3.25, 0, 0));
  const base = new THREE.Matrix4(), rot = new THREE.Matrix4(), out = new THREE.Matrix4(), e = new THREE.Euler();

  function animate(phase) {
    const sw = Math.sin(phase * Math.PI);
    for (let k = 0; k < N; k++) {
      const z = -5.4 + k * 1.4, side = k % 2 ? 1 : -1, si = side > 0 ? 1 : 0;
      base.makeTranslation(0, 0.3, z).multiply(rot.makeRotationX(sw * 0.35));
      bodies.setMatrixAt(k, out.multiplyMatrices(base, L_BODY));
      heads.setMatrixAt(k, out.multiplyMatrices(base, L_HEAD));
      e.set(0, side * sw * 0.55, side * (sw > 0 ? -0.08 : 0.12));
      base.makeTranslation(side * 0.5, 0.5, z).multiply(rot.makeRotationFromEuler(e));
      shafts.setMatrixAt(k, out.multiplyMatrices(base, L_SHAFT[si]));
      blades.setMatrixAt(k, out.multiplyMatrices(base, L_BLADE[si]));
    }
    bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
    shafts.instanceMatrix.needsUpdate = blades.instanceMatrix.needsUpdate = true;
  }
  animate(0);
  return { group: g, animate };
}
