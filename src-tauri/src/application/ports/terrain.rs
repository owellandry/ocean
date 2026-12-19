use serde::{Deserialize, Serialize};

use crate::domain::{GrassSector, GrassSectorParams};

/// Instance matrix data for a grass blade (column-major 4x4 matrix as 16 floats).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrassInstance {
    pub matrix: [f32; 16],
}

/// Pre-computed terrain data that can be baked once and uploaded to GPU.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerrainData {
    /// Instance matrices for all grass blades.
    pub grass_instances: Vec<GrassInstance>,
    /// Number of valid instances (may be less than instances.len() if culled).
    pub instance_count: usize,
    /// Pre-computed dirt mask texture data (RGBA8, 256x256).
    pub dirt_mask: Vec<u8>,
    /// Pre-computed patch variation texture data (RGBA8, 256x256).
    pub patch_mask: Vec<u8>,
}

/// Parameters for terrain generation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerrainParams {
    pub size: f32,
    pub grass_count: usize,
    pub grass_min_width: f32,
    pub grass_max_width: f32,
    pub grass_min_height: f32,
    pub grass_max_height: f32,
    pub seed: u32,
}

/// Port for terrain generation operations.
pub trait TerrainGenerator: Send + Sync {
    fn generate(&self, params: TerrainParams) -> TerrainData;
    fn generate_grass_sectors(&self, params: GrassSectorParams) -> Vec<GrassSector>;
}
