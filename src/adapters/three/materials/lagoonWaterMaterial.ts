import * as THREE from 'three';

const RIPPLE_COUNT = 8;

const waveFunction = `
  float waveField(vec2 worldPosition, float time) {
    vec2 uv = worldPosition * 0.006;
    float warp = sin(uv.y * 1.35 + time * 0.28) * 0.3;
    float longWave = sin(uv.x * 1.15 + uv.y * 0.42 + warp + time * 0.42);
    float crossWave = sin(uv.y * 0.9 - uv.x * 0.32 - time * 0.34);
    return longWave * 0.7 + crossWave * 0.3;
  }
`;

const vertexShader = `
  uniform float uTime;
  uniform vec2 uPlayerPosition;
  uniform float uPlayerActive;
  attribute float waterEdgeFade;
  attribute float shoreDistance;
  varying vec2 vWorldPosition;
  varying float vWaterWave;
  varying float vShoreDistance;
  ${waveFunction}

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    float wave = waveField(worldPosition.xz, uTime);
    float playerDistance = length(worldPosition.xz - uPlayerPosition);
    float playerWake = sin(playerDistance * 0.11 - uTime * 5.5)
      * exp(-playerDistance * 0.006)
      * uPlayerActive;
    worldPosition.y += (wave * 2.0 + playerWake * 1.8) * waterEdgeFade;
    vWorldPosition = worldPosition.xz;
    vWaterWave = wave;
    vShoreDistance = shoreDistance;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const fragmentShader = `
  uniform float uTime;
  uniform vec3 uShadowColor;
  uniform vec3 uBaseColor;
  uniform vec3 uLightColor;
  uniform vec3 uCrestColor;
  uniform vec3 uFoamColor;
  uniform vec3 uFoamMintColor;
  uniform vec3 uFoamWhiteColor;
  uniform vec2 uPlayerPosition;
  uniform float uPlayerActive;
  uniform vec2 uRippleCenters[${RIPPLE_COUNT}];
  uniform float uRippleTimes[${RIPPLE_COUNT}];
  uniform float uRippleStrengths[${RIPPLE_COUNT}];
  varying vec2 vWorldPosition;
  varying float vWaterWave;
  varying float vShoreDistance;
  ${waveFunction}

  void main() {
    float wave = vWaterWave;
    float shade = floor(smoothstep(-0.7, 0.62, wave) * 4.0) / 4.0;
    vec3 color = mix(uShadowColor, uBaseColor, shade);

    float swellLight = smoothstep(-0.02, 0.78, wave);
    color = mix(color, uLightColor, floor(swellLight * 3.0) / 3.0 * 0.38);

    float softCrest = 1.0 - smoothstep(0.015, 0.09, abs(wave - 0.52));
    float brightCrest = 1.0 - smoothstep(0.01, 0.055, abs(wave - 0.82));
    color = mix(color, uCrestColor, softCrest * 0.2 + brightCrest * 0.42);

    float shorelineFlow = sin(vWorldPosition.x * 0.018 + uTime * 0.62) * 16.0
      + sin(vWorldPosition.y * 0.021 - uTime * 0.48) * 13.0
      + sin((vWorldPosition.x + vWorldPosition.y) * 0.009 + uTime * 0.35) * 10.0;
    float foamDistance = vShoreDistance + shorelineFlow;
    float foamOuter = 1.0 - smoothstep(-16.0, 110.0, foamDistance);
    float foamBand = 1.0 - smoothstep(-4.0, 68.0, foamDistance);
    float foamRim = 1.0 - smoothstep(5.0, 18.0, abs(foamDistance - 13.0));
    float foamVariation = 0.5 + 0.5 * sin(
      vWorldPosition.x * 0.026 - vWorldPosition.y * 0.018 + uTime * 0.55
    );
    vec3 foamColor = mix(uFoamMintColor, uFoamColor, foamVariation * 0.65);
    foamColor = mix(foamColor, uFoamWhiteColor, 1.0 - smoothstep(0.0, 28.0, foamDistance));
    color = mix(color, uFoamColor, foamOuter * 0.48);
    color = mix(color, foamColor, foamBand * 0.68);
    color = mix(color, uFoamMintColor, foamRim * 0.38);
    color = mix(color, uFoamWhiteColor, foamRim * 0.62);

    float splashRings = 0.0;
    for (int i = 0; i < ${RIPPLE_COUNT}; i++) {
      float elapsed = uTime - uRippleTimes[i];
      float rippleLife = step(0.0, elapsed) * (1.0 - smoothstep(2.2, 5.2, elapsed));
      float radius = max(elapsed, 0.0) * 92.0;
      float distanceToSplash = length(vWorldPosition - uRippleCenters[i]);
      float outerRing = 1.0 - smoothstep(7.0, 20.0, abs(distanceToSplash - radius));
      float innerRing = 1.0 - smoothstep(6.0, 16.0, abs(distanceToSplash - max(radius - 28.0, 0.0)));
      splashRings += (outerRing + innerRing * 0.48) * rippleLife * uRippleStrengths[i];
    }

    float playerDistance = length(vWorldPosition - uPlayerPosition);
    float playerRingRadius = mod(uTime * 92.0, 360.0);
    float playerRing = 1.0 - smoothstep(8.0, 23.0, abs(playerDistance - playerRingRadius));
    splashRings += playerRing * uPlayerActive * 0.6;

    color = mix(color, uCrestColor, clamp(splashRings * 0.58, 0.0, 0.88));
    gl_FragColor = vec4(color, 1.0);
  }
`;

export interface LagoonWaterSurfaceMaterial {
  shader: THREE.ShaderMaterial;
  update(time: number): void;
  splash(x: number, z: number, time: number, strength?: number): void;
  setPlayerContact(x: number, z: number, active: boolean): void;
}

export function makeLagoonWaterMaterial(): LagoonWaterSurfaceMaterial {
  const rippleCenters = Array.from({ length: RIPPLE_COUNT }, () => new THREE.Vector2());
  const rippleTimes = new Float32Array(RIPPLE_COUNT).fill(-100);
  const rippleStrengths = new Float32Array(RIPPLE_COUNT);
  const uniforms = {
    uTime: { value: 0 },
    uPlayerPosition: { value: new THREE.Vector2() },
    uPlayerActive: { value: 0 },
    uShadowColor: { value: new THREE.Color('#58b9d8') },
    uBaseColor: { value: new THREE.Color('#63d5e8') },
    uLightColor: { value: new THREE.Color('#a7f1ed') },
    uCrestColor: { value: new THREE.Color('#f0fff2') },
    uFoamColor: { value: new THREE.Color('#69dcca') },
    uFoamMintColor: { value: new THREE.Color('#a1f2d5') },
    uFoamWhiteColor: { value: new THREE.Color('#f5fff0') },
    uRippleCenters: { value: rippleCenters },
    uRippleTimes: { value: rippleTimes },
    uRippleStrengths: { value: rippleStrengths },
  };
  const shader = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
    depthWrite: true,
    toneMapped: false,
  });
  let nextRipple = 0;

  return {
    shader,
    update(time) {
      uniforms.uTime.value = time;
    },
    splash(x, z, time, strength = 1) {
      rippleCenters[nextRipple]!.set(x, z);
      rippleTimes[nextRipple] = time;
      rippleStrengths[nextRipple] = THREE.MathUtils.clamp(strength, 0, 1.5);
      nextRipple = (nextRipple + 1) % RIPPLE_COUNT;
    },
    setPlayerContact(x, z, active) {
      uniforms.uPlayerPosition.value.set(x, z);
      uniforms.uPlayerActive.value = active ? 1 : 0;
    },
  };
}
