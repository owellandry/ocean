use serde::{Deserialize, Serialize};

use crate::domain::{GrassSector, GrassSectorParams};

/// Pre-computed single-channel terrain masks returned as one binary IPC payload.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerrainData {
    /// Pre-computed dirt mask texture data (R8, 256x256).
    pub dirt_mask: Vec<u8>,
    /// Pre-computed patch variation texture data (R8, 256x256).
    pub patch_mask: Vec<u8>,
}

/// Parameters for baking the terrain masks.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerrainParams {
    pub seed: u32,
}

/// Port for terrain generation operations.
pub trait TerrainGenerator: Send + Sync {
    fn generate(&self, params: TerrainParams) -> TerrainData;
    fn generate_grass_sectors(&self, params: GrassSectorParams) -> Vec<GrassSector>;
}
