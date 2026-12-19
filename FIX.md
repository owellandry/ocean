# Ocean — Hoja de ruta: rendimiento, errores y calidad

Guía de trabajo punto por punto para `github.com/owellandry/ocean`.
Cada punto dice **qué archivo tocar, qué cambiar, por qué, cómo verificarlo y qué riesgo tiene**.

> **Meta:** aumentar la distancia de visión **bajando** la carga de GPU (hoy ~80%), sin perder el nivel visual actual y subiendo la calidad donde sea barato.
>
> Este documento sale de **leer el código**, no de perfilar la GPU. Por eso la Fase 0 es medir: no te fíes de mis estimaciones sin comprobarlas en tu máquina.

---

## 0. Reglas del proyecto que NO se rompen (de `AGENTS.md`)

- Solo **Bun**: `bun install --frozen-lockfile`, `bun run <script>`, `bunx`. Nada de npm/yarn/pnpm.
- Three.js **solo bajo `src/adapters/three/`**. Imports entre carpetas con el alias `@/` (nunca `../`).
- Mundo en una sola `Scene`/`Camera`/`WebGLRenderer`. Terreno de **500 × 500** unidades hasta que se pida cambiarlo.
- Hierba con **instancing** y variación procedural **determinista**.
- Arquitectura hexagonal: nada de lógica de negocio en `main.ts` ni `main.rs`.
- Validar con `bun run build` (frontend) y `cargo test --manifest-path src-tauri/Cargo.toml` + `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` (backend).
- Añade o actualiza pruebas por cada cambio de lógica.

**Flujo sugerido:** una rama (`git checkout -b perf/ocean-gpu`) y **un commit por punto**. Así puedes revertir el que rompa algo.

---

## 1. Diagnóstico en números (estado actual)

| Dato | Valor | De dónde sale |
|---|---|---|
| Anillos activos | 2 → **19 sectores** | `TERRAIN_CONFIG.activeRings` en `src/features/terrain/terrain.shared.ts` |
| Lado del hexágono | 50 u (5 m × 10) | `hexSideMeters × worldUnitsPerMeter` |
| Separación de briznas | ~0.79 u (633 × 633 retícula) | `grassSpacing(500, 400_000)` |
| Briznas por sector | ~10 400 | área hex 6495 u² / 0.79² |
| **Briznas activas** | **~198 000** | 19 × 10 400 |
| Vértices por brizna | 7 (`makeBladeGeometry(3)`) | `bladeMaterial.ts` |
| **Vértices** | **~1.38 M** | antes de frustum culling |
| **Triángulos** | **~1 M** | 5 por brizna |
| Máximo posible de pasto en todo el mapa | 400 000 briznas | `grassTufts: 400_000` |

**Lo que cuesta de verdad** (en orden de importancia estimada):

1. **Sombras PCF calculadas en todo el mapa**, aunque solo el personaje proyecta sombra (`castShadow` es `false` en suelo y pasto). 4 `getShadow` por fragmento de pasto y de suelo, y 4 coordenadas de sombra por vértice de pasto.
2. **Trabajo por vértice repetido 7 veces por brizna** (cosas que dependen solo de la instancia: lectura de máscara de tierra, parches, coordenadas de sombra).
3. **Lecturas de textura que no cambian el resultado** (`uPatchStrength = 0`, `_var`/`_grain` multiplicados por `_dirt ≈ 0`).
4. **Overdraw del suelo** bajo el pasto y **sobre-sombreado de triángulos finos** en el pasto lejano (quads 2×2 + MSAA).

---

## 2. Fase 0 — Medir antes de tocar nada

**Archivo:** `src/adapters/three/three-terrain-renderer.ts`

### 0.1 HUD / log de depuración
- [ ] Añade un modo `?debug` (en el navegador) que imprima cada 60 frames: tiempo medio de frame, `renderer.info.render.calls` y `renderer.info.render.triangles`.

```ts
const debug = new URLSearchParams(location.search).has('debug');
let frames = 0;
let acc = 0;
// al final de animate(), justo después de renderer.render(scene, camera):
if (debug) {
  acc += dt;
  if (++frames === 60) {
    const { calls, triangles } = renderer.info.render;
    console.info(`frame ${(acc / 60 * 1000).toFixed(2)} ms · calls ${calls} · tris ${triangles}`);
    frames = 0;
    acc = 0;
  }
}
```

> `dt` está limitado a 0.05 s, así que para medir ms reales usa `performance.now()` si quieres más precisión.

### 0.2 Experimentos de aislamiento (cada uno cuesta una línea)
Expón temporalmente `(window as any).__ocean = { u, ground, grassMeshes, renderer }` bajo `debug` y prueba en consola:

| Experimento | Qué mide | Si el FPS sube mucho… |
|---|---|---|
| `__ocean.u.uShadowSamples.value = 0` | coste de las taps de sombra | el punto **P1** es tu cuello de botella |
| `__ocean.renderer.setPixelRatio(0.75)` | si estás limitado por fragmentos | el problema es **fragment/overdraw** |
| `__ocean.ground.visible = false` | coste del suelo | revisa **P2** y **P4** |
| `for (const m of __ocean.grassMeshes.values()) m.visible = false` | coste total del pasto | sigue con **P1–P3** y **Fase 2** |
| `__ocean.renderer.shadowMap.enabled = false` | coste del shadow map | revisa **P6** |

### 0.3 Medir GPU real
- Windows (WebView2/Tauri o Chrome): Administrador de tareas → Rendimiento → GPU (motor 3D) y la pestaña Procesos.
- Chrome DevTools → Performance → "GPU", o **Spector.js** para ver passes y draw calls.
- NVIDIA: `nvidia-smi dmon -s u`.

### 0.4 Plantilla de resultados (rellénala en cada punto)

| Punto | FPS medio | FPS 1% low | ms/frame | GPU % | Capturas A/B iguales |
|---|---|---|---|---|---|
| Base | | | | | — |
| P1 | | | | | ☐ |
| P2 | | | | | ☐ |
| … | | | | | |

**Capturas A/B:** fija 3 posiciones de cámara (centro mirando al horizonte, centro mirando al suelo, cerca del borde) y compara antes/después.

---

## 3. Fase 1 — Sin cambio visual (hazla primero)

### P1 · Saltar las sombras lejos del personaje  ★ prioridad máxima

**Archivos**
- `src/adapters/three/three-terrain-renderer.ts` (uniforms y `animate`)
- `src/adapters/three/materials/bladeMaterial.ts` (interfaz `BladeUniforms` + fragment del pasto)
- `src/adapters/three/shaders/grassBlade.ts` (`GRASS_BLADE_UNIFORMS`, `GRASS_SHADOW_VERTEX`)
- `src/adapters/three/materials/groundMaterial.ts` (fragment del suelo)

**Por qué:** solo el personaje proyecta sombra, así que casi todos los `getShadow` devuelven 1.0. Con altura 18 u, salto máximo ~10.8 u y el sol a ~53°, la sombra llega como mucho a ~22 u del personaje. Fuera de ese radio el resultado es idéntico sin calcularlo.

**Cómo**

1. Uniforms nuevos en el bag `u` (renderer) y en `BladeUniforms`:
```ts
uCharXZ: { value: new THREE.Vector2() },
uShadowReach: { value: 30 },
```
```ts
// bladeMaterial.ts → interface BladeUniforms
uCharXZ: THREE.IUniform<THREE.Vector2>;
uShadowReach: THREE.IUniform<number>;
```

2. Actualízalo cada frame en `animate`, tras `character.position.set(...)`:
```ts
u.uCharXZ.value.set(motion.x, motion.z);
```

3. Declara `uniform vec2 uCharXZ; uniform float uShadowReach;` en: `GRASS_BLADE_UNIFORMS` (vertex del pasto), el prefijo del fragment del pasto (`bladeMaterial.ts`) y el prefijo del fragment del suelo (`groundMaterial.ts`).

4. **Fragment del pasto** (bloque `#include <opaque_fragment>`): envuelve el bucle de taps.
```glsl
float _shadow = 1.0;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  vec2 _dc = vWorldPos.xz - uCharXZ;
  if ( dot( _dc, _dc ) < uShadowReach * uShadowReach ) {
    DirectionalLightShadow _dls = directionalLightShadows[ 0 ];
    float _sSum = 0.0;
    int   _sN   = 0;
    for ( int _k = 0; _k < MAX_SHADOW_TAPS; _k++ ) {
      if ( _k >= uShadowSamples ) break;
      _sSum += getShadow( directionalShadowMap[ 0 ], _dls.shadowMapSize, _dls.shadowIntensity,
                          _dls.shadowBias, _dls.shadowRadius, vGrassShCoord[ _k ] );
      _sN++;
    }
    _shadow = _sSum / float( max( _sN, 1 ) );
  }
#endif
```

5. **Fragment del suelo**: mismo patrón con `vGndXZ`:
```glsl
vec2 _dc = vGndXZ - uCharXZ;
if ( dot( _dc, _dc ) < uShadowReach * uShadowReach ) { /* bucle actual */ }
```

6. **Vertex del pasto** (`GRASS_SHADOW_VERTEX`): usa un margen mayor que el del fragment para que todo fragmento que entre tenga coordenadas válidas.
```glsl
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  vec3 _shBase = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  vec2 _dc = _shBase.xz - uCharXZ;
  float _reach = uShadowReach + 5.0;
  if ( dot( _dc, _dc ) < _reach * _reach ) {
    /* ...código actual (tip, center, _rot, bucle de MAX_SHADOW_TAPS)... */
  } else {
    for ( int _k = 0; _k < MAX_SHADOW_TAPS; _k++ ) vGrassShCoord[ _k ] = vec4( 0.0 );
  }
#endif
```
(Mueve la declaración de `_shBase` fuera de lo que ya tenías para no declararla dos veces.)

**Verifica**
- [ ] Camina y salta: la sombra del personaje se ve igual y **no aparece/desaparece de golpe** en ningún punto.
- [ ] El experimento `uShadowSamples = 0` ya no mueve casi el FPS (señal de que el coste desapareció).

**Riesgo:** bajo. **Ojo:** si en el futuro añades árboles o rocas que proyecten sombra, sube `uShadowReach` o quita esta optimización para esos casos.

---

### P2 · No leer texturas que no cambian el resultado

**Archivos:** `bladeMaterial.ts`, `grassBlade.ts`, `groundMaterial.ts`, `groundMask.ts`

**Por qué:**
- `uPatchStrength = 0.0` → el `vPatch` del pasto (una lectura de textura **por vértice**) y el `pow` del fragment no afectan al color. En el suelo pasa lo mismo.
- En el suelo, `_var` y `_grain` se multiplican por `_dirt`, que con `uDirtCoverage = 0.08` es ~0 en casi todo el mapa.

**Cómo**

1. **Vertex del pasto** (`GRASS_BLADE_VERTEX`): añade `uniform float uPatchStrength;` a `GRASS_BLADE_UNIFORMS` y:
```glsl
vPatch = ( uPatchStrength > 0.001 ) ? _gmFbm( baseXZ * uPatchScale ) : 0.0;
```

2. **Fragment del pasto**: sustituye el bloque del parche por:
```glsl
if ( uPatchStrength > 0.001 ) {
  float _pt = pow( clamp( vPatch, 0.0, 1.0 ), uPatchBias );
  _bladeCol = mix( _bladeCol, mix( uPatchLush, uPatchDry, _pt ), uPatchStrength );
}
```

3. **Fragment del suelo**:
```glsl
vec3 _grassTint = uGrassBottom;
if ( uPatchStrength > 0.001 ) {
  float _pt = pow( clamp( samplePatchMask( vGndXZ * uPatchScale ), 0.0, 1.0 ), uPatchBias );
  _grassTint = mix( uGrassBottom, mix( uPatchLush, uPatchDry, _pt ), uPatchStrength );
}
// ...
if ( _dirt > 0.001 ) {
  float _var   = samplePatchMask( vGndXZ * uGndVarScale )   - 0.5;
  float _grain = samplePatchMask( vGndXZ * uGndGrainScale ) - 0.5;
  vec3  _varCol = uGndVarColor * uBrightness;
  _gndCol += ( _varCol - _gndCol ) * _var   * uGndVarStrength   * _dirt;
  _gndCol += ( _varCol - _gndCol ) * _grain * uGndGrainStrength * _dirt;
}
```

4. **Importante (condicionales no uniformes):** una condición como `_dirt > 0.001` no es uniforme. Para evitar problemas con derivadas implícitas en ANGLE/D3D, haz las lecturas **dentro** de esos `if` con `textureLod(..., 0.0)`. En `groundMask.ts`:
```glsl
float samplePatchMask(vec2 worldXZ) {
  vec2 uv = (worldXZ + 250.0) / 500.0;
  return textureLod(uPatchMask, uv, 0.0).r;
}
```
(Las texturas hoy no tienen mipmaps, así que `textureLod(..., 0.0)` es equivalente.)

**Verifica:** comparación A/B idéntica (con `uPatchStrength = 0`). **Riesgo:** bajo.

---

### P3 · `vDirt` por instancia en vez de por vértice

**Archivos:** `three-terrain-renderer.ts` (`createGrassMesh`), `grassBlade.ts`

**Por qué:** la máscara de tierra es estática y cada brizna está fija. Hoy se hace una lectura de textura en el vertex shader **×7 por brizna ×198k** (~1.38 M lecturas por frame).

**Cómo**

1. En `createGrassMesh`, calcula el valor en CPU (mismo muestreo bilineal y `repeat` que la GPU) y súbelo como atributo instanciado. Como la geometría hoy es **compartida** entre sectores, necesitas una por sector (es diminuta: 7 vértices):
```ts
function sampleMaskR(mask: ArrayLike<number>, x: number, z: number): number {
  const N = 256;
  const u = ((x + 250) / 500) * N - 0.5;
  const v = ((z + 250) / 500) * N - 0.5;
  const x0 = Math.floor(u), y0 = Math.floor(v);
  const fx = u - x0, fy = v - y0;
  const at = (ix: number, iy: number) =>
    mask[((((iy % N) + N) % N) * N + (((ix % N) + N) % N)) * 4] / 255; // *4 = RGBA actual
  const a = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const b = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return a * (1 - fy) + b * fy;
}

// dentro de createGrassMesh (recibe dirtMask):
const dirt = new Float32Array(count);
for (let i = 0; i < count; i++) dirt[i] = sampleMaskR(dirtMask, matrices[i * 16 + 12], matrices[i * 16 + 14]);
const geo = bladeGeo.clone();
geo.setAttribute('aDirt', new THREE.InstancedBufferAttribute(dirt, 1));
const mesh = new THREE.InstancedMesh(geo, bladeMat, count);
```
2. **Libera la geometría por sector**: en `syncGrass` (al soltar) y en el teardown, `mesh.geometry.dispose()` (además de `mesh.dispose()`). La geometría base `bladeGeo` ya no se asigna a ningún mesh; sigue siendo la plantilla.
3. En `grassBlade.ts`: añade `attribute float aDirt;` a `GRASS_BLADE_UNIFORMS` y cambia
```glsl
vDirt = groundDirt(baseXZ);   // antes
vDirt = aDirt;                // ahora
```
4. Pasa `dirtMask` a `createGrassMesh` desde `mountGrass`/`syncGrass`.

**Verifica:** el pasto se acorta igual en las zonas de tierra (`uDirtCut = 1.0`). **Riesgo:** bajo-medio (cuida el `dispose` y que la máscara ya esté cargada antes de crear sectores — hoy lo está).

> Si en B5 cambias las máscaras a una sola canal, ajusta el `* 4` de `at()`.

---

### P4 · Dibujar el suelo después del pasto
**Archivo:** `three-terrain-renderer.ts`
```ts
ground.renderOrder = 1;
```
**Por qué:** el pasto escribe profundidad; el early-Z descarta los fragmentos del suelo ocultos bajo las briznas en vez de sombrearlos y taparlos después.
**Verifica:** misma imagen, FPS igual o mejor. **Riesgo:** casi nulo.

---

### P5 · Micro-optimizaciones de ALU (hazlas al final de la fase)
**Archivos:** `bladeMaterial.ts`, `grassBlade.ts`
- [ ] `normalize( uSunDir )` por fragmento: ya llega normalizado desde `three-terrain-renderer.ts` (`.normalize()`); quita el `normalize` del shader.
- [ ] El bucle de rocas (`uRockCount = 0`) corre en cada vértice: envuélvelo en `#if ROCKS_ENABLED` (define) y quita `vRockInfl` si no se usa.
- [ ] `modelMatrix * instanceMatrix` se multiplica varias veces por vértice: guárdalo en una variable local (`mat4 _im = modelMatrix * instanceMatrix;`). El mesh está en el origen, así que `modelMatrix` es identidad.

**Riesgo:** bajo. Ganancia pequeña pero gratis.

---

### P6 · Shadow map solo cuando el personaje se mueve
**Archivo:** `three-terrain-renderer.ts`
```ts
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;      // primer frame
// en animate(), tras mover al personaje:
const moved = motion.x !== prevX || motion.z !== prevZ || motion.y !== prevY;
if (moved) renderer.shadowMap.needsUpdate = true;
// y en applyCameraMode(): renderer.shadowMap.needsUpdate = true;
```
**Por qué:** hoy se re-renderiza un shadow map de 2048² cada frame para una cápsula. Parado, el coste es cero.
**Riesgo:** bajo. Si añades más objetos que proyecten sombra y se mueven, hay que forzar `needsUpdate` también.

---

## 4. Fase 2 — Más distancia de visión gastando menos (LOD por anillo)

> **Corrección a lo que te dije antes:** el pasto **solo existe dentro del mapa de 500 × 500**. Desde el centro, **`activeRings = 3` ya cubre el mapa entero** (~260 u); el anillo 4 cae casi todo fuera. Subir a 4 solo aporta si agrandas el mapa. El máximo absoluto de pasto es 400 000 briznas.

Con LOD, ver todo el mapa cuesta **menos vértices que hoy** (cifras de arquitectura, no medidas):

| Nivel | Anillos | Sectores | Densidad | Vértices/brizna | Ancho ×1.0 | Vértices (cota) |
|---|---|---|---|---|---|---|
| 0 | 0–1 | 7 | 100% | 7 | ×1.0 | ~510 k |
| 1 | 2 | 12 | 55% | 5 | ×1.35 | ~343 k |
| 2 | 3 | 18 | 30% | 3 | ×1.8 | ~168 k |
| **Total** | | **37** | | | | **~1.02 M** (hoy ~1.38 M con 19 sectores) |

La cota del nivel 2 es un máximo: varios sectores del anillo 3 quedan recortados por el borde del mapa.

### L1 · Config y lógica pura (con pruebas)
**Archivos:** `src/features/terrain/terrain.shared.ts`, `src/features/terrain/grass-sectors.logic.ts`, `src/features/terrain/index.ts`, `grass-sectors.logic.test.ts`
- [ ] Sube `activeRings: 2 → 3`.
- [ ] Añade la tabla de niveles y una función de distancia hexagonal:
```ts
// terrain.shared.ts
export const GRASS_LOD = [
  { maxRing: 1, density: 1.0,  segments: 3, widthMul: 1.0 },
  { maxRing: 2, density: 0.55, segments: 2, widthMul: 1.35 },
  { maxRing: 99, density: 0.3, segments: 1, widthMul: 1.8 },
] as const;

// grass-sectors.logic.ts
export function ringDistance(a: GrassCell, b: GrassCell): number {
  const dq = a.q - b.q, dr = a.r - b.r;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}
export function lodTierFor(ring: number): number {
  return GRASS_LOD.findIndex((t) => ring <= t.maxRing);
}
```
- [ ] Exporta ambas desde `index.ts` y añade pruebas (`ringDistance` simétrica, `lodTierFor(0..3)`). Añade `"test": "bun test"` a `package.json`.

> La lógica de TS tiene paridad **bit a bit** con Rust (`f32`). Esto no toca esa generación: el LOD se aplica **después**, en el adaptador de Three.

### L2 · Subconjunto aleatorio estable (para LOD sin regenerar)
**Archivo:** `three-terrain-renderer.ts` (`createGrassMesh`)

Las instancias salen en orden de retícula. Si recortas con `mesh.count`, cortarías una franja. **Baraja una vez por sector** (determinista) y luego elige densidad con `mesh.count`:
```ts
function shuffleBlades(m: Float32Array, seed: number): void {
  const n = m.length / 16;
  const tmp = new Float32Array(16);
  let s = seed >>> 0;
  for (let i = n - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((s / 4294967296) * (i + 1)); // usa los bits altos del LCG
    if (j === i) continue;
    tmp.set(m.subarray(i * 16, i * 16 + 16));
    m.copyWithin(i * 16, j * 16, j * 16 + 16);
    m.set(tmp, j * 16);
  }
}
// ...llámalo ANTES de calcular aDirt (P3) con semilla = hash(q, r)
```

### L3 · Geometría y material por nivel
**Archivos:** `three-terrain-renderer.ts`, `bladeMaterial.ts`, `grassBlade.ts`
- [ ] Crea una geometría por nivel: `makeBladeGeometry(t.segments)` (3 → 7 vértices, 2 → 5, 1 → 3). Cada sector guarda sus 3 geometrías **compartiendo el mismo `aDirt`** (el atributo puede reutilizarse entre geometrías).
- [ ] `makeBladeMaterial(u, widthMul)`: un material por nivel, con `shader.uniforms.uWidthMul = { value: widthMul }` propio de ese material (no en el bag `u`, que se comparte). En `GRASS_BLADE_VERTEX`, justo después de `#include <begin_vertex>`: `transformed.x *= uWidthMul;`.
- [ ] Añade `customProgramCacheKey = () => 'blade'` para que los 3 materiales compartan un único programa compilado.
- [ ] Al soltar un sector: `dispose()` de sus 3 geometrías.

> El `widthMul` compensa la cobertura al quitar briznas. Empieza con `1/√densidad` (1.0, 1.35, 1.8) y compara capturas; ajusta a ojo.

### L4 · Aplicar el nivel según la distancia (sin regenerar)
**Archivo:** `three-terrain-renderer.ts` (`syncGrass`)
- [ ] Guarda por sector `total` (nº de briznas) y sus geometrías.
- [ ] En `syncGrass`, tras actualizar `grassAnchor`, recorre los sectores cargados:
```ts
const tier = lodTierFor(ringDistance({ q, r }, grassAnchor));
if (tier !== entry.tier) {
  entry.tier = tier;
  entry.mesh.geometry = entry.geos[tier];
  entry.mesh.material = bladeMats[tier];
  entry.mesh.count = Math.max(1, Math.ceil(entry.total * GRASS_LOD[tier].density));
}
```
- [ ] Usa **histéresis** (cambia de nivel solo si te alejas/acercas un poco más que el borde) para que no parpadee al caminar sobre la frontera de un anillo.

**Pop visible:** al cambiar de nivel puede notarse un salto de densidad. Mitigación opcional: en el vertex shader, colapsa de forma continua las briznas con `hash(instancia) > keep(distancia)` y ensancha las supervivientes. No ahorra vértices (el VS sigue corriendo), pero oculta el salto; el ahorro lo da el `count`/geometría por nivel.

### L5 · Niebla y límites
**Archivo:** `three-terrain-renderer.ts`
- [ ] Hoy `Fog(fogColor, 170, 560)` empieza justo donde acababa el pasto. Con 3 anillos el pasto llega al borde del mapa (~250 u): ajusta `near/far` (por ejemplo `~130 / ~420`) para que el límite del pasto y el borde del mapa se disuelvan en la niebla.
- [ ] `camera.far = 900` y `controls.maxDistance = 430` ya alcanzan; no los toques.

### L6 · Carga progresiva de sectores (obligatorio al subir anillos)
Ver **B7**. Con 3 anillos entran ~7 sectores nuevos al cruzar un borde (hoy ~5).

**Criterio de aceptación de la fase:** ves todo el mapa, el frame time es **igual o menor** que antes del LOD, y no hay tirones al caminar.

---

## 5. Fase 3 — Errores y robustez

### B1 · Teclas "pegadas" al perder el foco  — *error real*
**Archivo:** `three-terrain-renderer.ts` (junto a `onKeyDown`/`onKeyUp`)
Si sueltas la tecla con la ventana sin foco (alt-tab), `keyup` no llega y el personaje sigue caminando.
```ts
const onBlur = () => { heldKeys.clear(); jumpQueued = false; };
window.addEventListener('blur', onBlur);
// y en el cleanup: window.removeEventListener('blur', onBlur);
```

### B2 · Primera persona sin mirada — *verifícalo*
**Archivo:** `three-terrain-renderer.ts` (`applyCameraMode`, `animate`)
Por lo que leo, en primera persona `controls.enabled = false` y la rotación de la cámara no se actualiza después del primer `lookAt`; el movimiento usa la dirección de la cámara, así que no puedes girar.
- [ ] Prueba en 1P (tecla `O`): ¿puedes girar la vista?
- [ ] Si no: pointer lock al hacer clic en el canvas, `yaw/pitch` con `mousemove` y `camera.rotation.set(pitch, yaw, 0, 'YXZ')` en `animate`.
- [ ] Actualiza el texto del hint en `src/presentation/ocean-screen.ts` ("Arrastra para mirar" solo aparece en 3P).

### B3 · El movimiento sigue con el diálogo de cámara abierto
**Archivos:** `ocean-screen.ts`, `terrain.shared.ts` (`TerrainRendererPort`), `three-terrain-renderer.ts`
El renderer escucha `window` y no sabe del diálogo. Añade `setPaused(paused: boolean)` al puerto, llámalo desde `openDialog`/`closeDialog` y vacía `heldKeys` al pausar. *(Prioridad baja.)*

### B4 · `rows.push(...bladeMatrix(sample))` es lento y genera basura
**Archivo:** `src/features/terrain/grass-sectors.logic.ts` (`bladesInHex`)
Hace spread de 16 números por brizna a un array JS y luego `Float32Array.from(rows)`: ~166k elementos por sector.
- [ ] Reserva un `Float32Array` con capacidad `Math.ceil(área / spacing² × 1.1) × 16`, escribe directo y devuelve `subarray`/`slice` del tamaño usado (crece por duplicación si se llena).
- [ ] **Mantén la paridad con Rust**: las pruebas de `grass-sectors.logic.test.ts` deben seguir pasando sin cambios en los valores.

### B5 · Máscaras de ruido: 1 MB de JSON por IPC y 4 canales inútiles
**Archivos:** `src-tauri/src/adapters/terrain/mod.rs`, `src-tauri/src/application/ports/terrain.rs`, `src-tauri/src/adapters/tauri/commands.rs`, `src/adapters/tauri/terrain-client.ts`, `three-terrain-renderer.ts`
Cada máscara son 256×256×4 bytes con R=G=B y A=255, serializados como arrays JSON de números. El shader solo usa `.r`.
- [ ] `bake_noise_mask`: escribe **1 byte por texel** (65 536 en vez de 262 144).
- [ ] Devuelve los bytes como `tauri::ipc::Response` (igual que `generate_grass_sectors`) en lugar de `Vec<u8>` en JSON.
- [ ] En el cliente: `new Uint8Array(buffer)`; en la textura: `format: THREE.RedFormat` (`createNoiseTexture` y el fallback de `256*256*4` → `256*256`).
- [ ] Actualiza las pruebas Rust que comprueban `MASK_SIZE * MASK_SIZE * 4`.
- [ ] Ajusta `sampleMaskR` (P3), quitando el `* 4`.
- [ ] Limpieza: `TerrainData.grass_instances` e `instance_count` están siempre vacíos/0 y `generate_terrain` recibe parámetros de pasto que no usa. Elimínalos (AGENTS.md: sin valores inventados).

### B6 · Comandos Tauri síncronos
**Archivo:** `src-tauri/src/adapters/tauri/commands.rs`
`generate_terrain` y `generate_grass_sectors` son `pub fn` sin `async`, y los comandos síncronos de Tauri 2 corren en el hilo principal. Hornear máscaras o generar ~200k briznas puede congelar la ventana al arrancar.
- [ ] Cámbialos a `#[tauri::command(async)]` (ejecuta la función síncrona en el runtime asíncrono) y comprueba que compila; si prefieres `async fn` con `State<'_, _>`, el retorno debe ser `Result<_, String>`.

### B7 · Generación de sectores en el hilo principal (tirones)
**Archivos:** `three-terrain-renderer.ts` (`syncGrass`), nuevo `src/adapters/workers/grass.worker.ts`
Al cruzar un borde se generan sectores en JS de golpe y se suben ~666 KB por sector.
- [ ] Cola de carga: `syncGrass` solo **encola**; en `animate` se monta **un sector por frame** (`pendingLoads.shift()`). Si un sector encolado deja de estar deseado, sácalo de la cola.
- [ ] Mejor aún: un **Web Worker** que ejecute `generateGrassSector` (reutiliza `grass-sectors.logic.ts`, mismo código) y devuelva el `Float32Array` como transferible. Funciona en navegador y en Tauri, sin IPC.
- [ ] Alternativa con Rust: `generate_grass_sectors` con `rings: 0` y `originX/Z = hexCenter(q, r)` devuelve exactamente un sector. Verifica que el redondeo del origen coincide (`world_to_axial` + `axial_round`) antes de usarla.

### B8 · Costuras en el ruido repetido — *verifícalo*
**Archivos:** `src-tauri/src/domain/noise.rs`, `groundMaterial.ts`
El ruido de `noise.rs` no es periódico y las texturas usan `RepeatWrapping` con `uGndVarScale = 1.24` y `uGndGrainScale = 6.7`: el borde de cada repetición no encaja. Solo se nota donde hay tierra (`_dirt > 0`).
- [ ] Mira las zonas de tierra de cerca: ¿ves líneas rectas cada ~75 u?
- [ ] Si las ves: haz el ruido **periódico** al hornear (envuelve las coordenadas de la retícula con módulo del periodo), o usa para `_var/_grain` una textura aparte tileable.

### B9 · Desfase de medio texel (opcional)
**Archivo:** `src-tauri/src/adapters/terrain/mod.rs`
Rust hornea el texel `x` en `x × 500/256 − 250` (borde izquierdo), pero el shader muestrea con centros de texel en `(x+0.5)/256`. Desfase ≈ 1 u. Corrige con `(x as f32 + 0.5) * world_to_tex - 250.0`. Cambio visual prácticamente nulo; hazlo junto con B5.

### B10 · Pérdida de contexto WebGL
**Archivo:** `three-terrain-renderer.ts`
```ts
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
```
(Sin esto, una pérdida de contexto deja el canvas congelado.)

### B11 · CSP de Tauri demasiado abierta
**Archivo:** `src-tauri/tauri.conf.json`
`default-src 'self' 'unsafe-inline' 'unsafe-eval'; img-src 'self' data: https:` permite `eval` e imágenes de cualquier HTTPS.
- [ ] Prueba a quitar `'unsafe-eval'` y `https:` en `img-src`; ejecuta `bun run tauri dev` y un build.
- [ ] Si `invoke` deja de funcionar, añade `connect-src ipc: http://ipc.localhost`.

### B12 · Scripts y pruebas
**Archivo:** `package.json`
- [ ] Añade `"test": "bun test"` (hay tests en `src/features/terrain/*.test.ts` y `AGENTS.md` pide pruebas, pero no hay script).
- [ ] Añade pruebas para `ringDistance`, `lodTierFor` y para `shuffleBlades` (determinista, misma permutación con misma semilla, no pierde ni duplica briznas).

---

## 6. Fase 4 — Más calidad a bajo coste

Ordenadas por **mejora visual por unidad de GPU**.

### Q1 · Cielo con degradado que casa con la niebla  ★
**Archivos:** nuevo `src/adapters/three/sky.ts`, `three-terrain-renderer.ts`
Hoy el fondo es un color plano (`#c6ded2`). Un domo con degradado (horizonte = color de niebla, cenit más azul) da mucha profundidad y hace que el límite del mapa se disuelva.
- [ ] Esfera grande (`radius ≈ 800`, `side: BackSide`) con `ShaderMaterial` (`depthWrite: false`, `fog: false`, `frustumCulled: false`, `renderOrder: -1`).
- [ ] Sigue a la cámara: `sky.position.copy(camera.position)` en `animate`.
```glsl
// fragment
varying vec3 vDir;
uniform vec3 uHorizon; uniform vec3 uZenith;
void main() {
  float h = clamp(normalize(vDir).y, 0.0, 1.0);
  gl_FragColor = vec4(mix(uHorizon, uZenith, pow(h, 0.6)), 1.0);
}
```
- [ ] Mantén `uHorizon` igual al color de `scene.fog`. Coste: solo los píxeles del cielo.

### Q2 · Luz hemisférica en vez de ambiente plano
**Archivo:** `three-terrain-renderer.ts`
Sustituye `AmbientLight('#f5f8ff', 0.32)` por `HemisphereLight('#dff1ff', '#7c8f4a', ~0.5)`. Cuesta lo mismo y da sombras con color y volumen. Como el pasto fuerza normal "arriba", cambiará su brillo: recalibra `uBrightness`.

### Q3 · Variación de color por brizna (sin lecturas de textura)
**Archivos:** `grassBlade.ts`, `bladeMaterial.ts`, `createGrassMesh`
Aprovecha el atributo del P3: empaquétalo como `vec2(dirt, rand)` con `rand` determinista por instancia. En el fragment: `_bladeCol *= 1.0 + (vRand - 0.5) * 0.18;` y, si quieres matiz, mezcla hacia `uPatchLush/uPatchDry` con `vRand`. Es el cambio que más "rompe la uniformidad" del campo.

### Q4 · Parches de color a gran escala (con el gating del P2 ya hecho)
**Archivos:** `uPatchStrength` en `three-terrain-renderer.ts`, `grassBlade.ts`
Con el gating ya no cuesta lanzarlo: prueba `uPatchStrength ≈ 0.3–0.4`.
- [ ] **Arregla el mapeo del pasto:** `_gmFbm(p)` hace `p / uDirtScale`, así que el pasto usa un patrón a 0.375× el del suelo (`0.15/0.4`) y los colores **no coinciden**. En el vertex del pasto usa directamente `samplePatchMask( baseXZ * uPatchScale )` (o `aRand` del Q3).

### Q5 · Ráfagas de viento a gran escala
**Archivo:** `grassBlade.ts` (`GRASS_BLADE_VERTEX`)
Solo ALU, sin texturas:
```glsl
float gust = sin( dot( wPos.xz, uWindDir ) * uWindFreq * 0.15 + uTime * uWindSpeed * 0.35 ) * 0.5 + 0.5;
float swing = ( primary + second + turb ) * uWindStrength * hMask * mix( 0.7, 1.4, gust );
```
Se ven olas recorriendo la pradera en vez de un balanceo uniforme.

### Q6 · Brizna cercana más suave
Con el LOD de la Fase 2, crea un nivel extra **solo para el sector bajo el jugador (anillo 0)** con `makeBladeGeometry(5)` (11 vértices): ~10k briznas × 11 = ~114k vértices, curva del viento mucho más suave de cerca.

### Q7 · Tone mapping
**Archivo:** `three-terrain-renderer.ts`
Prueba `THREE.NeutralToneMapping` y `THREE.AgXToneMapping` frente a `ACESFilmicToneMapping` (ACES apaga verdes y amarillos). Es gratis; ajusta `toneMappingExposure` y compara capturas.

### Q8 · Mipmaps en las máscaras (opcional)
Con `generateMipmaps = true` y `LinearMipmapLinearFilter` desaparece el centelleo del suelo lejano y mejora la caché. **Pero:** el muestreo dentro de `if` no uniformes (P2) necesita `textureGrad` con derivadas calculadas **fuera** del `if`, o `textureLod` con un LOD calculado a mano. Hazlo solo después del P2 y compara capturas.

### Fuera del alcance de este documento
Agua con shader stylized (la menciona `AGENTS.md`, aún no existe), terreno con relieve, modelo del personaje (hoy es una cápsula), nubes. Son épicas aparte.

---

## 7. Orden de trabajo recomendado

1. **Fase 0** (medir) → anota la línea base.
2. **P1 → P2 → P4 → P6 → P3 → P5** (sin cambio visual). Mide tras cada uno.
3. **B1, B12** (rápidos) y **B4, B7** (tirones) antes de subir anillos.
4. **Fase 2: L1 → L2 → L3 → L4 → L5.**
5. **B5, B6** (arranque rápido y comandos no bloqueantes), luego **B8–B11**.
6. **Fase 4:** Q1 → Q3 → Q4 → Q5 → Q2/Q7 → Q6.

### Definición de "hecho"
- [ ] Todo el mapa visible desde el centro (anillos 3 + LOD + niebla).
- [ ] GPU **por debajo** de la base actual (~80%) con las mismas capturas A/B.
- [ ] Sin tirones al cruzar bordes de sector (1% low estable).
- [ ] `bun run build`, `bun test`, `cargo test` y `cargo fmt --check` en verde.
- [ ] `AGENTS.md` actualizado si cambió la estructura (nuevos archivos: `sky.ts`, worker, `GRASS_LOD`).

---

## 8. Mapa de archivos

| Archivo | Para qué lo vas a tocar |
|---|---|
| `src/adapters/three/three-terrain-renderer.ts` | uniforms, `animate`, `createGrassMesh`, `syncGrass`, luces, niebla, cielo, sombras |
| `src/adapters/three/materials/bladeMaterial.ts` | material del pasto: fragment, `BladeUniforms`, `widthMul` |
| `src/adapters/three/materials/groundMaterial.ts` | material del suelo: sombras, parches, `_var/_grain` |
| `src/adapters/three/shaders/grassBlade.ts` | vertex del pasto, sombras por instancia, viento |
| `src/adapters/three/shaders/groundMask.ts` | muestreo de máscaras (`textureLod`) |
| `src/features/terrain/terrain.shared.ts` | `TERRAIN_CONFIG`, `GRASS_LOD`, puerto del renderer |
| `src/features/terrain/grass-sectors.logic.ts` | `bladesInHex`, `ringDistance`, `lodTierFor` |
| `src/presentation/ocean-screen.ts` | diálogo de cámara, textos del hint |
| `src/adapters/tauri/terrain-client.ts` | cliente binario de máscaras |
| `src-tauri/src/adapters/terrain/mod.rs` | horneado de máscaras (R8, medio texel) |
| `src-tauri/src/adapters/tauri/commands.rs` | comandos asíncronos |
| `src-tauri/src/domain/noise.rs` | ruido periódico |
| `src-tauri/tauri.conf.json` | CSP |
| `package.json` | script `test` |