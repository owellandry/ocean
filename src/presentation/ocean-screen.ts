import type { TerrainCameraMode, TerrainRendererPort } from '@/features/terrain';

export async function mountOceanScreen(
  root: HTMLElement,
  terrainRenderer: TerrainRendererPort,
): Promise<() => void> {
  root.innerHTML = `
    <main class="relative h-screen w-full overflow-hidden bg-[#c6ded2] font-sans text-slate-900">
      <canvas
        data-terrain-canvas
        aria-label="Pradera de 50 por 50 metros con hierba de hasta 60 centímetros"
        class="absolute inset-0 h-full w-full"
      ></canvas>

      <header class="pointer-events-none absolute left-5 top-5 rounded-2xl border border-white/50 bg-white/35 px-5 py-4 shadow-lg backdrop-blur-md sm:left-8 sm:top-8">
        <p class="text-[10px] font-bold tracking-[0.35em] text-emerald-900/70">OCEAN · TERRENO</p>
        <h1 class="mt-1 text-xl font-semibold text-emerald-950 sm:text-2xl">Pradera inicial</h1>
        <p class="mt-1 text-xs text-emerald-950/70">50 × 50 m · Personaje 1.8 m · Pasto ≤ 60 cm</p>
      </header>

      <div
        data-mode-hint
        class="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-white/40 bg-white/30 px-4 py-2 text-center text-xs text-emerald-950/80 shadow backdrop-blur-md sm:bottom-8"
      >
        WASD caminar · Espacio saltar · Arrastra para mirar · O cambia la vista
      </div>

      <div
        data-mode-dialog
        class="hidden absolute inset-0 z-20 grid place-items-center bg-emerald-950/45 p-4 backdrop-blur-sm"
      >
        <section
          aria-labelledby="camera-mode-title"
          aria-modal="true"
          class="w-full max-w-lg rounded-3xl border border-white/50 bg-[#edf5ee]/95 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
          role="dialog"
          tabindex="-1"
        >
          <p class="text-[10px] font-bold tracking-[0.3em] text-emerald-800/65">OCEAN · PERSONAJE</p>
          <h2 id="camera-mode-title" class="mt-2 text-2xl font-semibold text-emerald-950">Escoge la perspectiva</h2>
          <p class="mt-2 text-sm leading-6 text-emerald-950/70">Puedes cambiar de modo cuando quieras presionando O.</p>

          <div class="mt-6 grid gap-3 sm:grid-cols-2">
            <button
              data-camera-mode="first-person"
              aria-pressed="false"
              class="rounded-2xl border border-emerald-900/15 bg-white/75 p-4 text-left shadow-sm transition hover:border-emerald-700/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              type="button"
            >
              <span class="inline-flex h-9 w-12 items-center justify-center rounded-xl bg-emerald-900 text-sm font-bold text-white">1P</span>
              <span class="mt-3 block font-semibold text-emerald-950">Primera persona</span>
              <span class="mt-1 block text-xs leading-5 text-emerald-950/65">Vista desde los ojos. WASD y espacio.</span>
            </button>

            <button
              data-camera-mode="third-person"
              aria-pressed="true"
              class="rounded-2xl border border-emerald-900/15 bg-white/75 p-4 text-left shadow-sm transition hover:border-emerald-700/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              type="button"
            >
              <span class="inline-flex h-9 w-12 items-center justify-center rounded-xl bg-amber-600 text-sm font-bold text-white">3P</span>
              <span class="mt-3 block font-semibold text-emerald-950">Tercera persona</span>
              <span class="mt-1 block text-xs leading-5 text-emerald-950/65">Cámara detrás del personaje. WASD, espacio y órbita.</span>
            </button>
          </div>

          <button
            data-close-mode-dialog
            class="mt-5 w-full rounded-xl px-4 py-2 text-sm font-medium text-emerald-900/70 transition hover:bg-emerald-900/5 hover:text-emerald-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
            type="button"
          >
            Cancelar · Esc
          </button>
        </section>
      </div>
    </main>
  `;

  const canvas = root.querySelector<HTMLCanvasElement>('[data-terrain-canvas]');
  const modeHint = root.querySelector<HTMLElement>('[data-mode-hint]');
  const dialog = root.querySelector<HTMLElement>('[data-mode-dialog]');
  const modeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-camera-mode]'));
  const closeButton = root.querySelector<HTMLButtonElement>('[data-close-mode-dialog]');

  if (!canvas || !modeHint || !dialog || !closeButton || modeButtons.length !== 2) {
    throw new Error('No se pudo construir la interfaz de Ocean.');
  }

  const disposeRenderer = await terrainRenderer.mount(canvas);
  let cameraMode: TerrainCameraMode = 'third-person';
  let previousFocus: HTMLElement | null = null;
  terrainRenderer.setCameraMode(cameraMode);

  const updateMode = (nextMode: TerrainCameraMode) => {
    cameraMode = nextMode;
    terrainRenderer.setCameraMode(cameraMode);
    modeHint.textContent =
      cameraMode === 'third-person'
        ? 'WASD caminar · Espacio saltar · Arrastra para mirar · O cambia la vista'
        : 'Clic para mirar · WASD caminar · Espacio saltar · O cambia la vista';

    for (const button of modeButtons) {
      const selected = button.dataset.cameraMode === cameraMode;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('ring-2', selected);
      button.classList.toggle('ring-emerald-800/50', selected);
    }
  };

  const openDialog = () => {
    if (!dialog.classList.contains('hidden')) return;
    terrainRenderer.setPaused(true);
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.classList.remove('hidden');
    modeButtons.find((button) => button.dataset.cameraMode === cameraMode)?.focus();
  };

  const closeDialog = () => {
    dialog.classList.add('hidden');
    terrainRenderer.setPaused(false);
    previousFocus?.focus();
    previousFocus = null;
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const target = event.target;
    const isEditingText =
      target instanceof HTMLElement &&
      (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

    if (event.key.toLowerCase() === 'o' && !event.repeat && !isEditingText) {
      event.preventDefault();
      openDialog();
    } else if (event.key === 'Escape' && !dialog.classList.contains('hidden')) {
      closeDialog();
    }
  };

  const handleModeClick = (event: Event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('[data-camera-mode]');
    const selectedMode = button?.dataset.cameraMode;
    if (selectedMode === 'first-person' || selectedMode === 'third-person') {
      updateMode(selectedMode);
      closeDialog();
    }
  };

  const handleDialogClick = (event: MouseEvent) => {
    if (event.target === dialog) closeDialog();
  };

  updateMode(cameraMode);
  window.addEventListener('keydown', handleKeyDown);
  dialog.addEventListener('click', handleDialogClick);
  dialog.addEventListener('click', handleModeClick);
  closeButton.addEventListener('click', closeDialog);

  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    dialog.removeEventListener('click', handleDialogClick);
    dialog.removeEventListener('click', handleModeClick);
    closeButton.removeEventListener('click', closeDialog);
    disposeRenderer();
    root.replaceChildren();
  };
}
