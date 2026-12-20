import type { TerrainRendererPort } from '@/features/terrain';

export async function mountOceanScreen(
  root: HTMLElement,
  terrainRenderer: TerrainRendererPort,
): Promise<() => void> {
  root.innerHTML = `
    <main class="relative h-screen w-full overflow-hidden bg-[#c6ded2] font-sans text-slate-900">
      <canvas
        data-terrain-canvas
        aria-label="Laguna irregular llena de agua estilizada, de aproximadamente 750 metros de ancho y hasta 25 metros de profundidad"
        class="absolute inset-0 h-full w-full"
      ></canvas>

      <header class="pointer-events-none absolute left-5 top-5 rounded-2xl border border-white/50 bg-white/35 px-5 py-4 shadow-lg backdrop-blur-md sm:left-8 sm:top-8">
        <p class="text-[10px] font-bold tracking-[0.35em] text-emerald-900/70">OCEAN · TERRENO</p>
        <h1 class="mt-1 text-xl font-semibold text-emerald-950 sm:text-2xl">Laguna silvestre</h1>
        <p class="mt-1 text-xs text-emerald-950/70">Terreno 900 × 900 m · Laguna aprox. 750 m · Profundidad máx. 25 m</p>
      </header>

      <div
        data-mode-hint
        class="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-white/40 bg-white/30 px-4 py-2 text-center text-xs text-emerald-950/80 shadow backdrop-blur-md sm:bottom-8"
      >
        Clic para mirar · WASD caminar · Shift correr · Espacio saltar · C modo creativo
      </div>
    </main>
  `;

  const canvas = root.querySelector<HTMLCanvasElement>('[data-terrain-canvas]');
  if (!canvas) throw new Error('No se pudo construir la interfaz de Ocean.');
  const modeHint = root.querySelector<HTMLElement>('[data-mode-hint]');
  const normalHint = 'Clic para mirar · WASD caminar · Shift correr · Espacio saltar · C modo creativo';
  const creativeHint = 'Modo creativo · WASD volar · Espacio subir · Ctrl bajar · Shift turbo · C volver';
  const onCreativeModeChange = (event: Event) => {
    if (!(event instanceof CustomEvent) || typeof event.detail !== 'boolean' || !modeHint) return;
    modeHint.textContent = event.detail ? creativeHint : normalHint;
  };
  canvas.addEventListener('ocean:creative-mode-change', onCreativeModeChange);

  let disposeRenderer: () => void;
  try {
    disposeRenderer = await terrainRenderer.mount(canvas);
  } catch (error) {
    canvas.removeEventListener('ocean:creative-mode-change', onCreativeModeChange);
    throw error;
  }
  return () => {
    canvas.removeEventListener('ocean:creative-mode-change', onCreativeModeChange);
    disposeRenderer();
    root.replaceChildren();
  };
}
