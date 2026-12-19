import { useTerrainCanvas } from './terrain.logic';
import type { TerrainRendererPort } from './terrain.shared';

interface TerrainVisualProps {
  renderer: TerrainRendererPort;
}

export function TerrainVisual({ renderer }: TerrainVisualProps) {
  const canvasRef = useTerrainCanvas(renderer);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Terreno de hierba estilizada de 500 por 500 unidades"
      className="absolute inset-0 h-full w-full"
    />
  );
}
