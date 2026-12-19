import '@/index.css';
import { ThreeTerrainRenderer } from '@/adapters/three/three-terrain-renderer';
import { mountOceanScreen } from '@/presentation/ocean-screen';

const appRoot = document.querySelector<HTMLElement>('#app');

if (!appRoot) {
  throw new Error('No se encontró el elemento raíz #app.');
}

const dispose = mountOceanScreen(appRoot, new ThreeTerrainRenderer());

if (import.meta.hot) {
  import.meta.hot.dispose(dispose);
}
