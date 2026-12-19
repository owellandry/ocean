export { GRASS_LOD, TERRAIN_CONFIG, TERRAIN_SCALE } from './terrain.shared';
export type { TerrainCameraMode, TerrainRendererPort } from './terrain.shared';
export {
  activeGrassCells,
  cellSeed,
  generateGrassSector,
  generateGrassSectors,
  grassCellAt,
  grassSectorKey,
  grassSpacing,
  hexCenter,
  lodTierFor,
  parseGrassSectorBuffer,
  planGrassStreaming,
  ringDistance,
  shuffleGrassMatrices,
} from './grass-sectors.logic';
export type { GrassCell, GrassSector, GrassSectorRequest } from './grass-sectors.logic';
export {
  cameraPlanarBasis,
  stepCharacter,
  wishFromAxes,
} from './character-motion.logic';
export type { CharacterMotion, MotionTuning } from './character-motion.logic';
