export { GRASS_LOD, LAGOON_CONFIG, TERRAIN_CONFIG, TERRAIN_SCALE } from './terrain.shared';
export type { TerrainRendererPort } from './terrain.shared';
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
  sortGrassCellsByDistance,
  shuffleGrassMatrices,
} from './grass-sectors.logic';
export type { GrassCell, GrassSector, GrassSectorRequest } from './grass-sectors.logic';
export {
  cameraFlightBasis,
  cameraPlanarBasis,
  stepCreativeFlight,
  stepCharacter,
  wishFromFlightAxes,
  wishFromAxes,
} from './character-motion.logic';
export type {
  CharacterMotion,
  FlightBasis,
  FlightInput,
  MotionTuning,
} from './character-motion.logic';
export {
  canGrowGrassAt,
  conformGrassSectorToTerrain,
  grassPatchScoreAt,
  terrainHeightAt,
} from './terrain-height.logic';
