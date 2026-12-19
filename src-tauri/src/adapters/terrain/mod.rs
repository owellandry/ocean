//! Terrain generation adapter using Rust for high-performance computation.
//!
//! This module implements the TerrainGenerator port using native Rust code
//! instead of JavaScript/WebGL, significantly reducing GPU overhead by:
//! 1. Pre-computing instance matrices on the CPU
//! 2. Baking noise textures once instead of computing per-fragment
//! 3. Using SIMD-optimized math where available

use crate::application::ports::{TerrainData, TerrainGenerator, TerrainParams};
use crate::domain::{GrassSector, GrassSectorParams, dirt_mask, patch_value};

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

    /// Bake a noise texture to avoid per-fragment FBM computation.
    fn bake_noise_mask(&self, seed: u32, mask_type: MaskType) -> Vec<u8> {
        let mut data = vec![0u8; MASK_SIZE * MASK_SIZE * 4];

        let world_to_tex = 500.0 / MASK_SIZE as f32; // Map 500-unit terrain to 256 texels.

        for y in 0..MASK_SIZE {
            for x in 0..MASK_SIZE {
                let world_x = x as f32 * world_to_tex - 250.0;
                let world_z = y as f32 * world_to_tex - 250.0;

                let value = match mask_type {
                    MaskType::Dirt => dirt_mask(
                        world_x,
                        world_z,
                        self.dirt_scale,
                        self.dirt_coverage,
                        self.dirt_softness,
                        seed,
                    ),
                    MaskType::Patch => patch_value(world_x, world_z, self.patch_scale, seed),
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
        // Grass is streamed by sector. This path only bakes the ground masks.
        let dirt_mask = self.bake_noise_mask(params.seed, MaskType::Dirt);
        let patch_mask = self.bake_noise_mask(params.seed, MaskType::Patch);

        TerrainData {
            grass_instances: Vec::new(),
            instance_count: 0,
            dirt_mask,
            patch_mask,
        }
    }

    fn generate_grass_sectors(&self, params: GrassSectorParams) -> Vec<GrassSector> {
        crate::domain::generate_grass_sectors(&params)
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
    fn generate_leaves_grass_instances_empty() {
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
        assert_eq!(data.instance_count, 0);
        assert!(data.grass_instances.is_empty());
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
