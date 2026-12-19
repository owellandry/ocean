import * as THREE from 'three';
import { GROUND_MASK_UNIFORMS, GROUND_MASK_GLSL } from '@/adapters/three/shaders/groundMask';
import {
  MAX_ROCKS,
  MAX_SHADOW_TAPS,
  GRASS_BLADE_UNIFORMS,
  GRASS_BLADE_VERTEX,
  GRASS_SHADOW_VERTEX,
} from '@/adapters/three/shaders/grassBlade';

export interface BladeUniforms {
  uTime: THREE.IUniform<number>;
  uWindStrength: THREE.IUniform<number>;
  uWindSpeed: THREE.IUniform<number>;
  uWindFreq: THREE.IUniform<number>;
  uWindTurb: THREE.IUniform<number>;
  uWindLean: THREE.IUniform<number>;
  uWindDir: THREE.IUniform<THREE.Vector2>;
  uGrassBottom: THREE.IUniform<THREE.Color>;
  uGrassTop: THREE.IUniform<THREE.Color>;
  uBrightness: THREE.IUniform<number>;
  uGradStart: THREE.IUniform<number>;
  uGradEnd: THREE.IUniform<number>;
  uGradPower: THREE.IUniform<number>;
  uPatchLush: THREE.IUniform<THREE.Color>;
  uPatchDry: THREE.IUniform<THREE.Color>;
  uPatchStrength: THREE.IUniform<number>;
  uPatchScale: THREE.IUniform<number>;
  uPatchBias: THREE.IUniform<number>;
  uShadowStrength: THREE.IUniform<number>;
  uShadowSamples: THREE.IUniform<number>;
  uShadowSampleY: THREE.IUniform<number>;
  uShadowRadius: THREE.IUniform<number>;
  uCharXZ: THREE.IUniform<THREE.Vector2>;
  uShadowReach: THREE.IUniform<number>;
  uDirtColor: THREE.IUniform<THREE.Color>;
  uDirtScale: THREE.IUniform<number>;
  uDirtCoverage: THREE.IUniform<number>;
  uDirtSoftness: THREE.IUniform<number>;
  uDirtWarp: THREE.IUniform<number>;
  uDirtCut: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uTransColor: THREE.IUniform<THREE.Color>;
  uTransStrength: THREE.IUniform<number>;
  uTransPower: THREE.IUniform<number>;
  uTransTip: THREE.IUniform<number>;
  uTransShadow: THREE.IUniform<number>;
  uWindFixLocal: THREE.IUniform<number>;
  uRockFlatten: THREE.IUniform<number>;
  uRockBend: THREE.IUniform<number>;
  uRockRadiusMul: THREE.IUniform<number>;
  uRockFalloff: THREE.IUniform<number>;
  uRocks: THREE.IUniform<THREE.Vector4[]>;
  uRockCount: THREE.IUniform<number>;
  // Pre-baked noise textures from Rust.
  uDirtMask: THREE.IUniform<THREE.DataTexture | null>;
  uPatchMask: THREE.IUniform<THREE.DataTexture | null>;
}

/** Half-width of the blade at normalized height t. Tapers to a point at the tip. */
function bladeHalfWidth(t: number): number {
  return 0.5 * Math.pow(1 - t, 1.2);
}

/** Blade geometry — unit size (base width = 1, height = 1), flat in XY. */
export function makeBladeGeometry(segments = 3): THREE.BufferGeometry {
  const seg = Math.max(1, Math.round(segments));

  const positions = new Float32Array((seg * 2 + 1) * 3);
  for (let i = 0; i < seg; i++) {
    const t = i / seg;
    const w = bladeHalfWidth(t);
    positions[i * 6 + 0] = -w;
    positions[i * 6 + 1] = t;
    positions[i * 6 + 3] = w;
    positions[i * 6 + 4] = t;
  }
  positions[seg * 6 + 1] = 1;

  const indices: number[] = [];
  for (let i = 0; i < seg - 1; i++) {
    const l = i * 2;
    const r = l + 1;
    const nl = l + 2;
    const nr = l + 3;
    indices.push(l, nl, r, r, nl, nr);
  }
  const lastL = (seg - 1) * 2;
  indices.push(lastL, seg * 2, lastL + 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function makeBladeMaterial(u: BladeUniforms, widthMul = 1): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.uniforms.uWidthMul = { value: widthMul };

    // ── Vertex ───────────────────────────────────────────────────────────────
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      #define MAX_ROCKS ${MAX_ROCKS}
      #define MAX_SHADOW_TAPS ${MAX_SHADOW_TAPS}
      #define ROCKS_ENABLED 0
      ${GROUND_MASK_UNIFORMS}
      ${GROUND_MASK_GLSL}
      ${GRASS_BLADE_UNIFORMS}`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      GRASS_BLADE_VERTEX,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      GRASS_SHADOW_VERTEX,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
      transformedNormal = normalize( mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ) );`,
    );

    // ── Fragment ─────────────────────────────────────────────────────────────
    shader.fragmentShader =
      `#define MAX_SHADOW_TAPS ${MAX_SHADOW_TAPS}
      varying float vBH;
      varying vec3  vWorldPos;
      varying vec3  vBladeN;
      varying float vDirt;
      varying float vPatch;
      varying float vRand;
      uniform vec3  uGrassBottom;
      uniform vec3  uGrassTop;
      uniform float uBrightness;
      uniform float uGradStart;
      uniform float uGradEnd;
      uniform float uGradPower;
      uniform vec3  uPatchLush;
      uniform vec3  uPatchDry;
      uniform float uPatchStrength;
      uniform vec2  uCharXZ;
      uniform float uShadowReach;
      uniform float uPatchBias;
      uniform int   uShadowSamples;
      uniform float uShadowStrength;
      uniform vec3  uSunDir;
      uniform vec3  uSunColor;
      uniform vec3  uTransColor;
      uniform float uTransStrength;
      uniform float uTransPower;
      uniform float uTransTip;
      uniform float uTransShadow;
      #ifdef USE_SHADOWMAP
        varying vec4 vGrassShCoord[ MAX_SHADOW_TAPS ];
      #endif\n` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
      normal = normalize( mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ) );`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      `float _gT = clamp( ( vBH - uGradStart ) / max( uGradEnd - uGradStart, 0.001 ), 0.0, 1.0 );
      _gT = pow( _gT, uGradPower );
      vec3 _bladeCol = mix( uGrassBottom, uGrassTop, _gT );

      if ( uPatchStrength > 0.001 ) {
        float _pt = pow( clamp( vPatch, 0.0, 1.0 ), uPatchBias );
        _bladeCol = mix( _bladeCol, mix( uPatchLush, uPatchDry, _pt ), uPatchStrength );
      }
      _bladeCol *= 1.0 + ( vRand - 0.5 ) * 0.18;

      vec4 diffuseColor = vec4( _bladeCol * uBrightness, opacity );`,
    );

    // ── Shadow + translucency ────────────────────────────────────────────────
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
      {
        float _shadow = 1.0;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          vec2 _dc = vWorldPos.xz - uCharXZ;
          if ( dot( _dc, _dc ) < uShadowReach * uShadowReach ) {
            DirectionalLightShadow _dls = directionalLightShadows[ 0 ];
            float _sSum = 0.0;
            int   _sN   = 0;
            for ( int _k = 0; _k < MAX_SHADOW_TAPS; _k++ ) {
              if ( _k >= uShadowSamples ) break;
              _sSum += getShadow(
                directionalShadowMap[ 0 ],
                _dls.shadowMapSize,
                _dls.shadowIntensity,
                _dls.shadowBias,
                _dls.shadowRadius,
                vGrassShCoord[ _k ]
              );
              _sN++;
            }
            _shadow = _sSum / float( max( _sN, 1 ) );
          }
        #endif

        gl_FragColor.rgb *= ( 1.0 - uShadowStrength * ( 1.0 - _shadow ) );

        vec3  _L    = uSunDir;
        vec3  _V    = normalize( cameraPosition - vWorldPos );
        float _back = pow( max( dot( _V, -_L ), 0.0 ), uTransPower );
        float _thin = mix( 1.0, vBH, uTransTip );
        float _edge = 1.0 - abs( dot( normalize( vBladeN ), _L ) );
        float _sh   = mix( 1.0, _shadow, uTransShadow );

        vec3 _trans = uTransColor * uSunColor * uTransStrength
                    * _back * _thin * _edge * _sh;

        gl_FragColor.rgb += _trans;
      }`,
    );
  };

  mat.customProgramCacheKey = () => 'blade';

  return mat;
}
