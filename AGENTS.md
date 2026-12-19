# Reglas del proyecto Ocean

Estas reglas aplican a todo el repositorio y son la fuente de verdad para cualquier agente.

## Producto y dirección visual
- Ocean es un videojuego de naturaleza estilizada, no una demo de UI.
- Mantén la dirección de arte: geometría low poly, texturas hand-painted, materiales stylized, iluminación soft, entornos stylized nature y agua con shader stylized.
- Prioriza coherencia visual, legibilidad y rendimiento en tiempo real al añadir escenas, assets o efectos.
- La primera escena es un terreno plano de 500 × 500 unidades; conserva esas dimensiones hasta que se solicite cambiarlas.
- La hierba debe usar instancing y variación procedural determinista para conservar densidad sin disparar el coste de renderizado.

## Stack y herramientas
- Usa Bun exclusivamente: `bun install --frozen-lockfile`, `bun run <script>` y `bunx <tool>`.
- Mantén `bun.lock`; no añadas ni regeneres `package-lock.json`. No uses npm, npx, Yarn ni pnpm.
- El juego web usa TypeScript, DOM nativo y Three.js; no uses React para la aplicación.
- Los comandos `beforeDevCommand` y `beforeBuildCommand` de Tauri deben invocar scripts con Bun.
- Añade dependencias solo cuando una funcionalidad concreta las necesite; evalúa alternativas mantenidas y compatibles antes de instalarlas con Bun.
- Three.js es el motor 3D actual. Mantén su uso bajo `src/adapters/three/`; no añadas otra integración gráfica salvo que resuelva una necesidad concreta.
- La generación pesada de sectores en navegador va en `src/adapters/workers/`; importa la API pública de `src/features/terrain/` y devuelve los buffers como transferibles.
- Los elementos del mismo mundo (terreno, nubes, agua y vegetación) comparten `Scene`, `Camera` y `WebGLRenderer`; no renderices objetos del mundo en canvases superpuestos con cámaras independientes.
- Mantén Tailwind para estilos; no agregues CSS de componentes si una utilidad de Tailwind resuelve el caso.

## Arquitectura hexagonal
- Mantén la dirección de dependencias: presentación → aplicación → dominio. Los adaptadores implementan puertos de aplicación.
- El dominio no depende del navegador, Tauri, red, sistema de archivos ni detalles de infraestructura.
- La aplicación contiene casos de uso y puertos; los adaptadores traducen entre esos puertos y el navegador, Tauri o el sistema operativo.
- Inyecta los adaptadores desde los puntos de composición; no los construyas dentro de casos de uso.
- Mantén módulos pequeños, cohesivos y con una API pública explícita. No importes internals de otro módulo.
- Usa obligatoriamente el alias `@/` para todo import entre carpetas; no uses `../` ni `../../` para cruzar directorios. Reserva `./` para archivos hermanos en la misma carpeta.
- Mantén el alias `@/` sincronizado en TypeScript y Vite.

## Arranque y rutas
- `src/main.ts` compone `mountOceanScreen`, el renderer Three.js y los estilos globales; mantiene la lógica de juego en sus módulos.
- La interfaz web se construye con DOM nativo desde `src/presentation/`; no reintroduzcas React como runtime.
- `src-tauri/src/main.rs` solo declara módulos y delega el arranque a `adapters::tauri`.
- No pongas lógica de negocio, estado de pantalla ni comandos Tauri en esos puntos de arranque.
- Cuando exista navegación, mantenla en `src/presentation/routes/` y compónla desde `src/main.ts`.
- No crees rutas, guards ni dependencias de routing vacías antes de que exista navegación real.

## Módulos de funcionalidad
- Organiza cada funcionalidad verticalmente en `src/features/<feature>/`; no repartas su lógica por carpetas globales.
- Cada módulo expone su API desde `index.ts`; importa internals dentro del módulo y exporta solo lo que otros módulos necesitan.
- Separa responsabilidades con `<feature>.logic.ts` (casos de uso, estado y coordinación), `<feature>.visual.ts` (DOM y Tailwind, recibe datos y callbacks) y `<feature>.shared.ts` (tipos, constantes y helpers privados del módulo).
- Lo compartido solo dentro de una funcionalidad permanece en ella. Lo reutilizado entre funcionalidades va en `src/shared/`, separado en `ui/`, `application/` o `domain/` según su responsabilidad.
- Comparte componentes visuales de aplicación desde `src/shared/ui/`; no confundas esos componentes con helpers privados de una funcionalidad.
- Otro módulo solo consume la API de `index.ts`, nunca rutas internas como `features/login/login.logic`.

## Backend Tauri
- Mantén los casos de uso en `src-tauri/src/application/use_cases/`, sus contratos en `application/ports/`, modelos puros en `domain/` y los comandos/servicios externos en `adapters/`.
- Los comandos Tauri validan y traducen DTOs; delegan el trabajo a casos de uso. No acceden directamente a infraestructura fuera de adaptadores.
- Propaga errores con contexto y evita `unwrap`, fallos silenciosos o valores de éxito inventados.

## Validación de cambios
- Añade pruebas enfocadas al comportamiento nuevo o corregido.
- Para cambios frontend ejecuta `bun run build`; para backend ejecuta `cargo test --manifest-path src-tauri/Cargo.toml` y `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`.
- Actualiza estas reglas cuando cambie la estructura o las herramientas del proyecto.
