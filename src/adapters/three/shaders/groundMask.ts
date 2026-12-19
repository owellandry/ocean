export const GROUND_MASK_UNIFORMS = /* glsl */ `
  uniform vec3  uDirtColor;
  uniform float uDirtScale;
  uniform float uDirtCoverage;
  uniform float uDirtSoftness;
  uniform float uDirtWarp;
  uniform sampler2D uDirtMask;
  uniform sampler2D uPatchMask;
`;

export const GROUND_MASK_GLSL = /* glsl */ `
  // Sample pre-baked noise textures instead of computing FBM per-fragment.
  // This is the key optimization: GPU samples a 256x256 texture instead of
  // running 4 octaves of noise for every pixel.
  
  float sampleDirtMask(vec2 worldXZ) {
    vec2 uv = (worldXZ + 250.0) / 500.0;
    return texture2D(uDirtMask, uv).r;
  }
  
  float samplePatchMask(vec2 worldXZ) {
    vec2 uv = (worldXZ + 250.0) / 500.0;
    return texture2D(uPatchMask, uv).r;
  }

  // Legacy functions kept for compatibility with existing shader code.
  float groundDirt(vec2 worldXZ) {
    return sampleDirtMask(worldXZ);
  }
  
  float _gmFbm(vec2 p) {
    // Map the FBM coordinate space to world space for texture lookup.
    vec2 worldXZ = p / uDirtScale;
    return samplePatchMask(worldXZ);
  }
`;
