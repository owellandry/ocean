import { ThreeTerrainRenderer } from './adapters/three/three-terrain-renderer';
import { OceanPage } from './presentation/pages/ocean-page';

const terrainRenderer = new ThreeTerrainRenderer();

export default function App() {
  return <OceanPage terrainRenderer={terrainRenderer} />;
}
