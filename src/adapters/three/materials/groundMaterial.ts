import * as THREE from 'three';
import type { BladeUniforms } from '@/adapters/three/materials/bladeMaterial';
import { GROUND_MASK_UNIFORMS, GROUND_MASK_GLSL } from '@/adapters/three/shaders/groundMask';
import { MAX_SHADOW_TAPS } from '@/adapters/three/shaders/grassBlade';

export interface GroundUniforms {
  uTintFloor: THREE.IUniform<number>;
  uFlatFloorNormal: THREE.IUniform<number>;
  uGndVarColor: THREE.IUniform<THREE.Color>;
  uGndVarScale: THREE.IUniform<number>;
  uGndVarStrength: THREE.IUniform<number>;
  uGndGrainScale: THREE.IUniform<number>;
  uGndGrainStrength: THREE.IUniform<number>;
  uGndReliefScale: THREE.IUniform<number>;
  uGndReliefStrength: THREE.IUniform<number>;
  uDirtMask: THREE.IUniform<THREE.DataTexture | null>;
  uPatchMask: THREE.IUniform<THREE.DataTexture | null>;
}

export function makeGroundMaterial(
  u: BladeUniforms & GroundUniforms,
  baseColor?: THREE.Color,
): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.FrontSide });
  if (baseColor) mat.color.copy(baseColor);

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);

    // ── Vertex ───────────────────────────────────────────────────────────────
    shader.vertexShader =
      `#define MAX_SHADOW_TAPS ${MAX_SHADOW_TAPS}
      uniform float uFlatFloorNormal;
      uniform float uShadowRadius;
      varying vec2 vGndXZ;
      #ifdef USE_SHADOWMAP
        varying vec4 vGndShCoord[ MAX_SHADOW_TAPS ];
      #endif\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
      vec3 _upView = normalize( mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ) );
      transformedNormal = normalize( mix( transformedNormal, _upView, uFlatFloorNormal ) );`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vGndXZ = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP )
        vec4 worldPosition = vec4( 1e6, 1e6, 1e6, 1.0 );
      #endif
      #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
        vec3 _gwp = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        for ( int _k = 0; _k < MAX_SHADOW_TAPS; _k++ ) {
          float _a   = 6.2831853 * ( float( _k ) + 0.5 ) / float( MAX_SHADOW_TAPS );
          vec2  _off = vec2( cos( _a ), sin( _a ) ) * uShadowRadius;
          vGndShCoord[ _k ] = directionalShadowMatrix[ 0 ] * vec4( _gwp + vec3( _off.x, 0.0, _off.y ), 1.0 );
        }
      #endif`,
    );

    // ── Fragment ─────────────────────────────────────────────────────────────
    shader.fragmentShader =
      `#define MAX_SHADOW_TAPS ${MAX_SHADOW_TAPS}
      varying vec2  vGndXZ;
      uniform vec3  uGrassBottom;
      uniform float uBrightness;
      uniform float uTintFloor;
      uniform vec3  uPatchLush;
      uniform vec3  uPatchDry;
      uniform float uPatchStrength;
      uniform float uPatchScale;
      uniform float uPatchBias;
      uniform vec3  uGndVarColor;
      uniform float uGndVarScale;
      uniform float uGndVarStrength;
      uniform float uGndGrainScale;
      uniform float uGndGrainStrength;
      uniform float uGndReliefScale;
      uniform float uGndReliefStrength;
      uniform int   uShadowSamples;
      uniform float uShadowStrength;
      #ifdef USE_SHADOWMAP
        varying vec4 vGndShCoord[ MAX_SHADOW_TAPS ];
      #endif\n` +
      GROUND_MASK_UNIFORMS +
      GROUND_MASK_GLSL +
      shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
      #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
        {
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
              vGndShCoord[ _k ]
            );
            _sN++;
          }
          float _gShadow = _sSum / float( max( _sN, 1 ) );
          gl_FragColor.rgb *= ( 1.0 - uShadowStrength * ( 1.0 - _gShadow ) );
        }
      #endif`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
      if ( uGndReliefStrength > 0.001 ) {
        vec2  _rp = vGndXZ * uGndReliefScale;
        float _e  = 0.5;
        float _hL = samplePatchMask(_rp - vec2(_e, 0.0));
        float _hR = samplePatchMask(_rp + vec2(_e, 0.0));
        float _hD = samplePatchMask(_rp - vec2(0.0, _e));
        float _hU = samplePatchMask(_rp + vec2(0.0, _e));
        vec3  _wn = normalize( vec3( -(_hR - _hL), 1.0, -(_hU - _hD) )
                             * vec3( uGndReliefStrength, 1.0, uGndReliefStrength ) );
        normal = normalize( mat3( viewMatrix ) * _wn );
      }`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      `float _dirt = sampleDirtMask( vGndXZ );

      float _pt = pow( clamp( samplePatchMask( vGndXZ * uPatchScale ), 0.0, 1.0 ), uPatchBias );
      vec3 _grassTint = mix( uGrassBottom, mix( uPatchLush, uPatchDry, _pt ), uPatchStrength );

      vec3 _gndCol = mix( diffuse, _grassTint * uBrightness, uTintFloor );
      _gndCol = mix( _gndCol, uDirtColor * uBrightness, _dirt );

      float _var   = samplePatchMask( vGndXZ * uGndVarScale )   - 0.5;
      float _grain = samplePatchMask( vGndXZ * uGndGrainScale ) - 0.5;
      vec3  _varCol = uGndVarColor * uBrightness;
      _gndCol += ( _varCol - _gndCol ) * _var   * uGndVarStrength   * _dirt;
      _gndCol += ( _varCol - _gndCol ) * _grain * uGndGrainStrength * _dirt;
      _gndCol = max( _gndCol, vec3( 0.0 ) );

      vec4 diffuseColor = vec4( _gndCol, opacity );`,
    );
  };

  return mat;
}
