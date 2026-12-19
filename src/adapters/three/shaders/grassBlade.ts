export const MAX_ROCKS = 24;
export const MAX_SHADOW_TAPS = 4;

export const GRASS_BLADE_UNIFORMS = /* glsl */ `
  uniform float uTime;
  uniform float uWindStrength;
  uniform float uWindSpeed;
  uniform float uWindFreq;
  uniform float uWindTurb;
  uniform float uWindLean;
  uniform vec2  uWindDir;
  uniform vec2  uCharXZ;
  uniform float uShadowReach;
  uniform float uWidthMul;

  varying float vBH;
  varying vec3  vWorldPos;
  varying vec3  vBladeN;
  varying float vDirt;
  varying float vPatch;
  varying float vRand;
  attribute vec2 aDirtAndRandom;
  uniform float uPatchScale;
  uniform float uPatchStrength;

  uniform float uWindFixLocal;

  uniform float uDirtCut;
  uniform float uShadowSampleY;
  uniform float uShadowRadius;

  #ifdef USE_SHADOWMAP
    varying vec4 vGrassShCoord[ MAX_SHADOW_TAPS ];
  #endif

  #if ROCKS_ENABLED
    varying float vRockInfl;
    uniform vec4  uRocks[ MAX_ROCKS ];
    uniform int   uRockCount;
    uniform float uRockRadiusMul;
    uniform float uRockFalloff;
    uniform float uRockFlatten;
    uniform float uRockBend;
  #endif
`;

export const GRASS_BLADE_VERTEX = /* glsl */ `
  #include <begin_vertex>
  transformed.x *= uWidthMul;

  mat4 _im = modelMatrix * instanceMatrix;
  vec2 baseXZ = (_im * vec4(0.0, 0.0, 0.0, 1.0)).xz;
  vDirt = aDirtAndRandom.x;
  vRand = aDirtAndRandom.y;
  vPatch = uPatchStrength > 0.001 ? samplePatchMask(baseXZ * uPatchScale) : 0.0;

  #if ROCKS_ENABLED
    float rockInfl = 0.0;
    vec2  rockAway = vec2(1.0, 0.0);
    for (int i = 0; i < MAX_ROCKS; i++) {
      if (i >= uRockCount) break;
      vec4  rock = uRocks[i];
      vec2  d    = baseXZ - rock.xz;
      float dist = length(d);
      float rad  = rock.w * uRockRadiusMul;
      float infl = 1.0 - smoothstep(rad, rad + uRockFalloff, dist);
      if (infl > rockInfl) {
        rockInfl = infl;
        rockAway = dist > 1e-4 ? d / dist : vec2(1.0, 0.0);
      }
    }
    vRockInfl = rockInfl;
  #endif

  float shrink = 1.0 - uDirtCut * vDirt;
  #if ROCKS_ENABLED
    shrink *= 1.0 - uRockFlatten * rockInfl;
  #endif
  transformed.y *= shrink;

  vBH = position.y * shrink;
  float hMask = vBH * vBH;

  vec3 wPos = (instanceMatrix * vec4(position, 1.0)).xyz;
  vWorldPos = (_im * vec4(position, 1.0)).xyz;

  float primary = sin(dot(wPos.xz, uWindDir) * uWindFreq + uTime * uWindSpeed);
  float second  = sin(dot(wPos.xz, uWindDir) * uWindFreq * 2.6 + uTime * uWindSpeed * 1.8 + 1.3) * 0.35;
  vec2  perp    = vec2(-uWindDir.y, uWindDir.x);
  float turb    = sin(dot(wPos.xz, perp) * uWindFreq * 1.9 + uTime * uWindSpeed * 0.7 + 2.6) * uWindTurb;
  float gust    = sin(dot(wPos.xz, uWindDir) * uWindFreq * 0.15 + uTime * uWindSpeed * 0.35) * 0.5 + 0.5;
  float swing   = (primary + second + turb) * uWindStrength * hMask * mix(0.7, 1.4, gust);
  float lean    = uWindLean * hMask;

  mat3 instRot = mat3(
    normalize(vec3(instanceMatrix[0])),
    normalize(vec3(instanceMatrix[1])),
    normalize(vec3(instanceMatrix[2]))
  );
  vec3 windWrong = vec3(uWindDir.x, 0.0, uWindDir.y);
  vec3 windRight = transpose(instRot) * windWrong;
  vec3 windLocal = mix(windWrong, windRight, uWindFixLocal);
  transformed += windLocal * (swing + lean);

  #if ROCKS_ENABLED
    if (rockInfl > 0.001) {
      vec3 awayLocal = transpose(instRot) * vec3(rockAway.x, 0.0, rockAway.y);
      transformed += awayLocal * (uRockBend * rockInfl * hMask);
    }
  #endif

  vBladeN = normalize(mat3(modelMatrix) * instRot * normal);
`;

export const GRASS_SHADOW_VERTEX = /* glsl */ `
  #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP )
    vec4 worldPosition = vec4( 1e6, 1e6, 1e6, 1.0 );
  #endif

  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    vec3 _shBase = ( _im * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
    vec2 _charDelta = _shBase.xz - uCharXZ;
    float _vertexReach = uShadowReach + 7.0;
    if ( dot( _charDelta, _charDelta ) < _vertexReach * _vertexReach ) {
      vec3 _shTip  = ( _im * vec4( 0.0, 1.0, 0.0, 1.0 ) ).xyz;
      vec3 _shCenter = mix( _shBase, _shTip, uShadowSampleY );
      float _rot = fract( sin( dot( _shBase.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.2831853;

      for ( int _k = 0; _k < MAX_SHADOW_TAPS; _k++ ) {
        float _a   = _rot + 6.2831853 * ( float( _k ) + 0.5 ) / float( MAX_SHADOW_TAPS );
        vec2  _off = vec2( cos( _a ), sin( _a ) ) * uShadowRadius;
        vGrassShCoord[ _k ] = directionalShadowMatrix[ 0 ] * vec4( _shCenter + vec3( _off.x, 0.0, _off.y ), 1.0 );
      }
    } else {
      for ( int _k = 0; _k < MAX_SHADOW_TAPS; _k++ ) vGrassShCoord[ _k ] = vec4( 0.0 );
    }
  #endif
`;
