use crate::application::ports::TerrainGenerator;
use crate::domain::{GrassSector, GrassSectorParams};

/// Bake grass for the sectors around the given origin.
pub fn execute(generator: &dyn TerrainGenerator, params: GrassSectorParams) -> Vec<GrassSector> {
    generator.generate_grass_sectors(params)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::ports::TerrainData;

    struct MockGenerator;

    impl TerrainGenerator for MockGenerator {
        fn generate(&self, _params: crate::application::ports::TerrainParams) -> TerrainData {
            unimplemented!()
        }

        fn generate_grass_sectors(&self, _params: GrassSectorParams) -> Vec<GrassSector> {
            vec![GrassSector {
                q: 0,
                r: 0,
                matrices: vec![[1.0; 16]],
            }]
        }
    }

    #[test]
    fn returns_sectors_from_the_generator() {
        let sectors = execute(&MockGenerator, sample_params());
        assert_eq!(sectors.len(), 1);
        assert_eq!(sectors[0].q, 0);
        assert_eq!(sectors[0].matrices.len(), 1);
    }

    fn sample_params() -> GrassSectorParams {
        GrassSectorParams {
            map_size: 500.0,
            spacing: 1.0,
            hex_side: 50.0,
            rings: 2,
            origin_x: 0.0,
            origin_z: 0.0,
            min_width: 0.25,
            max_width: 0.5,
            min_height: 1.8,
            max_height: 6.0,
            seed: 1,
        }
    }
}
