//! Terrain generation adapter using Rust for high-performance computation.
//!
//! This module implements the TerrainGenerator port using native Rust code
//! instead of JavaScript/WebGL, significantly reducing GPU overhead by:
//! 1. Pre-computing instance matrices on the CPU
//! 2. Baking noise textures once instead of computing per-fragment
//! 3. Using SIMD-optimized math where available

use crate::application::ports::{GrassInstance, TerrainData, TerrainGenerator, TerrainParams};
use crate::domain::{patch_value, Prng};

/// Texture size for baked noise masks (power of 2 for GPU efficiency).
const MASK_SIZE: usize = 256;

/// High-performance terrain generator using native Rust.
pub struct RustTerrainGenerator {
    /// Scale factor for dirt noise (higher = smaller patches).
    dirt_scale: f32,
    /// How much of the terrain is covered in dirt (0-1).
    dirt_coverage: f32,
    /// Softness of dirt patch edges.
    dirt_softness: f32,
    /// Scale factor for patch variation.
    patch_scale: f32,
}

impl RustTerrainGenerator {
    pub fn new() -> Self {
        Self {
            dirt_scale: 0.4,
            dirt_coverage: 0.08,
            dirt_softness: 0.06,
            patch_scale: 0.15,
        }
    }

    /// Generate instance matrices for all grass blades.
    fn generate_grass_instances(&self, params: &TerrainParams) -> Vec<GrassInstance> {
        let mut rng = Prng::new(params.seed);
        let mut instances = Vec::with_capacity(params.grass_count);

        let columns = (params.grass_count as f32).sqrt().ceil() as usize;
        let spacing = params.size / columns as f32;
        let half_size = params.size / 2.0;

        for row in 0..columns {
            for col in 0..columns {
                if instances.len() >= params.grass_count {
                    break;
                }

                // Position with slight randomization.
                let x = -half_size + (col as f32 + 0.5 + (rng.next() - 0.5) * 0.6) * spacing;
                let z = -half_size + (row as f32 + 0.5 + (rng.next() - 0.5) * 0.6) * spacing;

                // Random rotation around Y axis.
                let angle = rng.next() * std::f32::consts::TAU;
                let (sin, cos) = angle.sin_cos();

                // Random scale.
                let width = params.grass_min_width + rng.next() * (params.grass_max_width - params.grass_min_width);
                let height = params.grass_min_height + rng.next() * (params.grass_max_height - params.grass_min_height);

                // Build 4x4 transformation matrix (column-major for WebGL/Three.js).
                // Rotation around Y:
                // [cos  0  sin  0]
                // [0    1  0    0]
                // [-sin 0  cos  0]
                // [0    0  0    1]
                // Then scale and translate.
                let matrix = [
                    cos * width,  // m00
                    0.0,          // m10
                    -sin * width, // m20
                    0.0,          // m30
                    0.0,          // m01
                    height,       // m11
                    0.0,          // m21
                    0.0,          // m31
                    sin * width,  // m02
                    0.0,          // m12
                    cos * width,  // m22
                    0.0,          // m32
                    x,            // m03 (translation)
                    0.0,          // m13
                    z,            // m23
                    1.0,          // m33
                ];

                instances.push(GrassInstance { matrix });
            }
        }

        instances
    }

    /// Bake a noise texture to avoid per-fragment FBM computation.
    fn bake_noise_mask(&self, seed: u32, mask_type: MaskType) -> Vec<u8> {
        let mut data = vec![0u8; MASK_SIZE * MASK_SIZE * 4];

        let world_to_tex = 500.0 / MASK_SIZE as f32; // Map 500-unit terrain to 256 texels.

        for y in 0..MASK_SIZE {
            for x in 0..MASK_SIZE {
                let world_x = x as f32 * world_to_tex - 250.0;
                let world_z = y as f32 * world_to_tex - 250.0;

                let value = match mask_type {
                    MaskType::Dirt => {
                        // Compute dirt mask using FBM.
                        let p_x = world_x * self.dirt_scale;
                        let p_z = world_z * self.dirt_scale;
                        let n = crate::domain::fbm2d(p_x, p_z, 4, 2.03, 0.5, seed);
                        let threshold = 1.0 - self.dirt_coverage;
                        let t = (n - (threshold - self.dirt_softness)) / (2.0 * self.dirt_softness);
                        t.clamp(0.0, 1.0)
                    }
                    MaskType::Patch => {
                        patch_value(world_x, world_z, self.patch_scale, seed)
                    }
                };

                // Store as single-channel luminance (replicate to RGB for sampling).
                let idx = (y * MASK_SIZE + x) * 4;
                let byte = (value * 255.0) as u8;
                data[idx] = byte;
                data[idx + 1] = byte;
                data[idx + 2] = byte;
                data[idx + 3] = 255;
            }
        }

        data
    }
}

impl Default for RustTerrainGenerator {
    fn default() -> Self {
        Self::new()
    }
}

impl TerrainGenerator for RustTerrainGenerator {
    fn generate(&self, params: TerrainParams) -> TerrainData {
        let grass_instances = self.generate_grass_instances(&params);
        let instance_count = grass_instances.len();

        // Bake noise textures once to avoid per-frame GPU computation.
        let dirt_mask = self.bake_noise_mask(params.seed, MaskType::Dirt);
        let patch_mask = self.bake_noise_mask(params.seed, MaskType::Patch);

        TerrainData {
            grass_instances,
            instance_count,
            dirt_mask,
            patch_mask,
        }
    }
}

enum MaskType {
    Dirt,
    Patch,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_instances() {
        let generator = RustTerrainGenerator::new();
        let params = TerrainParams {
            size: 100.0,
            grass_count: 100,
            grass_min_width: 0.1,
            grass_max_width: 0.2,
            grass_min_height: 0.5,
            grass_max_height: 1.0,
            seed: 42,
        };
        let data = generator.generate(params);
        assert_eq!(data.instance_count, 100);
        assert_eq!(data.grass_instances.len(), 100);
    }

    #[test]
    fn bakes_masks() {
        let generator = RustTerrainGenerator::new();
        let params = TerrainParams {
            size: 500.0,
            grass_count: 10,
            grass_min_width: 0.1,
            grass_max_width: 0.2,
            grass_min_height: 0.5,
            grass_max_height: 1.0,
            seed: 42,
        };
        let data = generator.generate(params);
        assert_eq!(data.dirt_mask.len(), MASK_SIZE * MASK_SIZE * 4);
        assert_eq!(data.patch_mask.len(), MASK_SIZE * MASK_SIZE * 4);
    }
}
