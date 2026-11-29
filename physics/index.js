// Public entry point of the boat physics engine. Pure ES modules, no dependencies, no DOM, no file or network access.
export { Simulation, DEFAULTS, mergeConfig } from './sim.js';
export { createScenario, runScript } from './scenario.js';
export { ASSETS, buildAssetMesh, meshFromGLB, box, gridBox, roundedBox, extrude } from './assets.js';
export { makeMesh, weld, prepareCustomMesh, badEdges, signedVolume, bounds, massProperties, eulerZYX } from './mesh.js';
