import '@/index.css';
import { ThreeTerrainRenderer } from '@/adapters/three/three-terrain-renderer';
import { mountOceanScreen } from '@/presentation/ocean-screen';

// Initialize renderer asynchronously to allow Rust terrain generation.
let dispose: (() => void) | undefined;

async function init() {
  const appRoot = document.querySelector<HTMLElement>('#app');
  if (!appRoot) {
    throw new Error('No se encontró el elemento raíz #app.');
  }

  dispose = await mountOceanScreen(appRoot, new ThreeTerrainRenderer());
}

init().catch(console.error);

if (import.meta.hot) {
  import.meta.hot.dispose(() => dispose?.());
}
