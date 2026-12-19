export { TERRAIN_CONFIG, TERRAIN_SCALE } from './terrain.shared';
export type { TerrainCameraMode, TerrainRendererPort } from './terrain.shared';
export {
  activeGrassCells,
  generateGrassSector,
  generateGrassSectors,
  grassCellAt,
  grassSectorKey,
  grassSpacing,
  hexCenter,
  parseGrassSectorBuffer,
  planGrassStreaming,
} from './grass-sectors.logic';
export type { GrassCell, GrassSector, GrassSectorRequest } from './grass-sectors.logic';
export {
  cameraPlanarBasis,
  stepCharacter,
  wishFromAxes,
} from './character-motion.logic';
export type { CharacterMotion, MotionTuning } from './character-motion.logic';
