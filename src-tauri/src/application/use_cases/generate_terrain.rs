use crate::application::ports::{TerrainData, TerrainGenerator, TerrainParams};

/// Generate terrain data for the given parameters.
pub fn execute(generator: &dyn TerrainGenerator, params: TerrainParams) -> TerrainData {
    generator.generate(params)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct MockGenerator;

    impl TerrainGenerator for MockGenerator {
        fn generate(&self, _params: TerrainParams) -> TerrainData {
            TerrainData {
                dirt_mask: vec![0u8; 256 * 256],
                patch_mask: vec![0u8; 256 * 256],
            }
        }

        fn generate_grass_sectors(
            &self,
            _params: crate::domain::GrassSectorParams,
        ) -> Vec<crate::domain::GrassSector> {
            Vec::new()
        }
    }

    #[test]
    fn returns_generated_terrain() {
        let generator = MockGenerator;
        let params = TerrainParams { seed: 42 };
        let result = execute(&generator, params);
        assert_eq!(result.dirt_mask.len(), 256 * 256);
        assert_eq!(result.patch_mask.len(), 256 * 256);
    }
}
