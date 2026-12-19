import { useEffect, useRef } from 'react';
import type { TerrainRendererPort } from './terrain.shared';

export function useTerrainCanvas(renderer: TerrainRendererPort) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    return renderer.mount(canvas);
  }, [renderer]);

  return canvasRef;
}
