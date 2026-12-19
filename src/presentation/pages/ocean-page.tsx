import { TerrainVisual } from '../../features/terrain';
import type { TerrainRendererPort } from '../../features/terrain';

interface OceanPageProps {
  terrainRenderer: TerrainRendererPort;
}

export function OceanPage({ terrainRenderer }: OceanPageProps) {
  return (
    <main className="relative h-screen w-full overflow-hidden bg-[#c6ded2] font-sans text-slate-900">
      <TerrainVisual renderer={terrainRenderer} />
      <header className="pointer-events-none absolute left-5 top-5 rounded-2xl border border-white/50 bg-white/35 px-5 py-4 shadow-lg backdrop-blur-md sm:left-8 sm:top-8">
        <p className="text-[10px] font-bold tracking-[0.35em] text-emerald-900/70">
          OCEAN · TERRENO
        </p>
        <h1 className="mt-1 text-xl font-semibold text-emerald-950 sm:text-2xl">
          Pradera inicial
        </h1>
        <p className="mt-1 text-xs text-emerald-950/70">Mapa plano · 500 × 500</p>
      </header>
      <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-white/40 bg-white/30 px-4 py-2 text-xs text-emerald-950/80 shadow backdrop-blur-md sm:bottom-8">
        Arrastra para orbitar · Rueda para acercar
      </div>
    </main>
  );
}
