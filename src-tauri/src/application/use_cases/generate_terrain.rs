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
                grass_instances: vec![],
                instance_count: 0,
                dirt_mask: vec![0u8; 256 * 256 * 4],
                patch_mask: vec![0u8; 256 * 256 * 4],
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
        let params = TerrainParams {
            size: 100.0,
            grass_count: 10,
            grass_min_width: 0.1,
            grass_max_width: 0.2,
            grass_min_height: 0.5,
            grass_max_height: 1.0,
            seed: 42,
        };
        let result = execute(&generator, params);
        assert_eq!(result.instance_count, 0);
        assert!(result.grass_instances.is_empty());
        assert_eq!(result.dirt_mask.len(), 256 * 256 * 4);
        assert_eq!(result.patch_mask.len(), 256 * 256 * 4);
    }
}
