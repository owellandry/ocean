import { useEffect, useState } from 'react';
import {
  TerrainVisual,
  type TerrainCameraMode,
  type TerrainRendererPort,
} from '@/features/terrain';

interface OceanPageProps {
  terrainRenderer: TerrainRendererPort;
}

export function OceanPage({ terrainRenderer }: OceanPageProps) {
  const [cameraMode, setCameraMode] = useState<TerrainCameraMode>('third-person');
  const [modeDialogOpen, setModeDialogOpen] = useState(false);

  useEffect(() => {
    terrainRenderer.setCameraMode(cameraMode);
  }, [cameraMode, terrainRenderer]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditingText =
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

      if (event.key.toLowerCase() === 'o' && !event.repeat && !isEditingText) {
        event.preventDefault();
        setModeDialogOpen(true);
      } else if (event.key === 'Escape') {
        setModeDialogOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const chooseCameraMode = (mode: TerrainCameraMode) => {
    setCameraMode(mode);
    setModeDialogOpen(false);
  };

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
      <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-white/40 bg-white/30 px-4 py-2 text-center text-xs text-emerald-950/80 shadow backdrop-blur-md sm:bottom-8">
        {cameraMode === 'third-person'
          ? 'Arrastra para orbitar · Rueda para acercar · O para cambiar modo'
          : 'Primera persona · O para cambiar modo'}
      </div>

      {modeDialogOpen && (
        <div
          className="absolute inset-0 z-20 grid place-items-center bg-emerald-950/45 p-4 backdrop-blur-sm"
          onClick={() => setModeDialogOpen(false)}
        >
          <section
            aria-labelledby="camera-mode-title"
            aria-modal="true"
            className="w-full max-w-lg rounded-3xl border border-white/50 bg-[#edf5ee]/95 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <p className="text-[10px] font-bold tracking-[0.3em] text-emerald-800/65">
              OCEAN · PERSONAJE
            </p>
            <h2 id="camera-mode-title" className="mt-2 text-2xl font-semibold text-emerald-950">
              Escoge la perspectiva
            </h2>
            <p className="mt-2 text-sm leading-6 text-emerald-950/70">
              Puedes cambiar de modo cuando quieras presionando O.
            </p>

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button
                autoFocus
                aria-pressed={cameraMode === 'first-person'}
                className="rounded-2xl border border-emerald-900/15 bg-white/75 p-4 text-left shadow-sm transition hover:border-emerald-700/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                onClick={() => chooseCameraMode('first-person')}
                type="button"
              >
                <span className="inline-flex h-9 w-12 items-center justify-center rounded-xl bg-emerald-900 text-sm font-bold text-white">
                  1P
                </span>
                <span className="mt-3 block font-semibold text-emerald-950">Primera persona</span>
                <span className="mt-1 block text-xs leading-5 text-emerald-950/65">
                  Vista desde la altura del personaje.
                </span>
              </button>

              <button
                aria-pressed={cameraMode === 'third-person'}
                className="rounded-2xl border border-emerald-900/15 bg-white/75 p-4 text-left shadow-sm transition hover:border-emerald-700/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                onClick={() => chooseCameraMode('third-person')}
                type="button"
              >
                <span className="inline-flex h-9 w-12 items-center justify-center rounded-xl bg-amber-600 text-sm font-bold text-white">
                  3P
                </span>
                <span className="mt-3 block font-semibold text-emerald-950">Tercera persona</span>
                <span className="mt-1 block text-xs leading-5 text-emerald-950/65">
                  Cámara detrás del personaje; puedes orbitar.
                </span>
              </button>
            </div>

            <button
              className="mt-5 w-full rounded-xl px-4 py-2 text-sm font-medium text-emerald-900/70 transition hover:bg-emerald-900/5 hover:text-emerald-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              onClick={() => setModeDialogOpen(false)}
              type="button"
            >
              Cancelar · Esc
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
