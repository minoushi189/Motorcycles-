// Oxford's hoverboat. Phase 1: the approved page's model, fans and breakdown smoke, ported (rebuilt in phase 4).
import * as THREE from 'three';

export function createHoverboat(scene) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.9, 13), new THREE.MeshStandardMaterial({ color: 0x102a4c, roughness: 0.3, metalness: 0.6 }));
  body.castShadow = true;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2, 0.9, 4), new THREE.MeshStandardMaterial({ color: 0x1d3c66, roughness: 0.15, metalness: 0.4 }));
  cabin.position.set(0, 0.9, -1);
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.4, 13.4), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9 }));
  skirt.position.y = -0.55;
  g.add(body, cabin, skirt);
  const fans = [];
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.8, roughness: 0.3 }), bladeMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2b });
  for (const sx of [-0.8, 0.8]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.12, 8, 24), ringMat); ring.position.set(sx, 1.3, 6);
    const blades = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 0.05), bladeMat); blades.position.set(sx, 1.3, 6);
    g.add(ring, blades); fans.push(blades);
  }

  // Breakdown smoke: pooled puffs (each needs its own opacity).
  const smokeMat = new THREE.MeshStandardMaterial({ color: 0x777777, transparent: true, opacity: 0.6, roughness: 1, depthWrite: false });
  const puffGeo = new THREE.SphereGeometry(1, 10, 8);
  const puffs = [];
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(puffGeo, smokeMat.clone()); m.visible = false; scene.add(m);
    puffs.push({ m, life: 0 });
  }

  // running: bool; t: seconds; dt.
  function animate(dt, t, running) {
    for (let i = 0; i < fans.length; i++) fans[i].rotation.z += dt * (running ? 30 : 1);
    g.position.y = running ? 0.8 + Math.sin(t * 3) * 0.06 : 0.25;
    g.rotation.z = running ? 0 : Math.sin(t * 4) * 0.03;
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      if (!running && p.life <= 0 && Math.random() < dt * 3) {
        p.life = 2.5; p.m.visible = true;
        p.m.position.set(g.position.x + (Math.random() - 0.5), 1.5, g.position.z).addScaledVector(fwd.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)), 6);
        p.m.scale.setScalar(0.4);
      }
      if (p.life > 0) {
        p.life -= dt; p.m.position.y += dt * 1.6; p.m.scale.multiplyScalar(1 + dt * 0.6);
        p.m.material.opacity = Math.max(0, p.life / 2.5) * 0.55;
        if (p.life <= 0) p.m.visible = false;
      }
    }
  }
  return { group: g, animate };
}
const fwd = new THREE.Vector3();
