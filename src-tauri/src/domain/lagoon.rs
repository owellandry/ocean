use super::GrassSector;

const GRASS_PATCH_THRESHOLD: f32 = 0.58;

#[derive(Debug, Clone, Copy)]
pub struct LagoonTerrainParams {
    pub center_x: f32,
    pub center_z: f32,
    pub radius_x: f32,
    pub radius_z: f32,
    pub depth: f32,
    pub grass_min_ground_y: f32,
}

impl LagoonTerrainParams {
    pub fn is_valid(&self) -> bool {
        self.center_x.is_finite()
            && self.center_z.is_finite()
            && positive(self.radius_x)
            && positive(self.radius_z)
            && positive(self.depth)
            && self.grass_min_ground_y.is_finite()
    }
}

pub fn conform_grass_sectors(sectors: &mut Vec<GrassSector>, params: LagoonTerrainParams) {
    for sector in sectors.iter_mut() {
        sector.matrices.retain_mut(|matrix| {
            let height = terrain_height_at(matrix[12], matrix[14], params);
            if height <= params.grass_min_ground_y
                || grass_patch_score_at(matrix[12], matrix[14]) <= GRASS_PATCH_THRESHOLD
            {
                return false;
            }
            matrix[13] = height;
            true
        });
    }
    sectors.retain(|sector| !sector.matrices.is_empty());
}

fn terrain_height_at(x: f32, z: f32, params: LagoonTerrainParams) -> f32 {
    let dx = (x - params.center_x) / params.radius_x;
    let dz = (z - params.center_z) / params.radius_z;
    let angle = dz.atan2(dx);
    let edge_noise = 0.04 * (angle * 3.0 + 0.6).sin()
        + 0.025 * (angle * 5.0 - 1.1).sin()
        + 0.015 * (angle * 9.0 + 0.8).sin()
        + (value_noise(x * 0.0018, z * 0.0018, 71) - 0.5) * 0.02;
    let radius = dx.hypot(dz) / (1.0 + edge_noise);
    let broad_noise = value_noise(x * 0.0026, z * 0.0026, 17);
    let fine_noise = value_noise(x * 0.0078, z * 0.0078, 43);
    let hill_noise = value_noise(x * 0.00075, z * 0.00075, 211);
    let ridge_noise = value_noise(x * 0.0022, z * 0.0022, 229);
    let floor_variation = ((broad_noise - 0.5) * 18.0 + (fine_noise - 0.5) * 6.0).abs();
    let basin_floor = -params.depth + floor_variation;
    let surrounding_ground = 22.0 + (broad_noise - 0.5) * 24.0 + (fine_noise - 0.5) * 8.0;
    let shore = smoothstep(0.66, 1.1, radius);
    let upland_relief = 160.0 + (hill_noise - 0.5) * 180.0 + (ridge_noise - 0.5) * 70.0;
    let upland_fade = smoothstep(1.0, 1.4, radius);
    basin_floor + (surrounding_ground - basin_floor) * shore + upland_relief * upland_fade
}

fn grass_patch_score_at(x: f32, z: f32) -> f32 {
    let broad_patches = value_noise(x * 0.0024, z * 0.0024, 113);
    let small_patches = value_noise(x * 0.0065, z * 0.0065, 127);
    broad_patches * 0.72 + small_patches * 0.28
}

fn value_noise(x: f32, z: f32, seed: u32) -> f32 {
    let x0 = x.floor() as i32;
    let z0 = z.floor() as i32;
    let tx = smoothstep(0.0, 1.0, x - x0 as f32);
    let tz = smoothstep(0.0, 1.0, z - z0 as f32);
    let top = mix(
        lattice_noise(x0, z0, seed),
        lattice_noise(x0 + 1, z0, seed),
        tx,
    );
    let bottom = mix(
        lattice_noise(x0, z0 + 1, seed),
        lattice_noise(x0 + 1, z0 + 1, seed),
        tx,
    );
    mix(top, bottom, tz)
}

fn lattice_noise(x: i32, z: i32, seed: u32) -> f32 {
    let mut hash = (x as u32)
        .wrapping_mul(374_761_393)
        .wrapping_add((z as u32).wrapping_mul(668_265_263))
        .wrapping_add(seed.wrapping_mul(1_442_695_041));
    hash = (hash ^ (hash >> 13)).wrapping_mul(1_274_126_177);
    hash ^= hash >> 16;
    hash as f32 / u32::MAX as f32
}

fn smoothstep(edge0: f32, edge1: f32, value: f32) -> f32 {
    let t = ((value - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn mix(a: f32, b: f32, amount: f32) -> f32 {
    a + (b - a) * amount
}

fn positive(value: f32) -> bool {
    value.is_finite() && value > 0.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lagoon() -> LagoonTerrainParams {
        LagoonTerrainParams {
            center_x: 0.0,
            center_z: 0.0,
            radius_x: 3_570.0,
            radius_z: 3_150.0,
            depth: 250.0,
            grass_min_ground_y: -60.0,
        }
    }

    #[test]
    fn scaled_lagoon_preserves_deep_basin_and_grassy_spawn() {
        let params = lagoon();
        let center = terrain_height_at(0.0, 0.0, params);
        let spawn = terrain_height_at(0.0, 3_780.0, params);
        assert!(
            center > -250.0 && center < -230.0,
            "center height: {center}"
        );
        assert!(spawn > params.grass_min_ground_y, "spawn height: {spawn}");
    }

    #[test]
    fn conformance_drops_submerged_grass_and_sets_bank_height() {
        let params = lagoon();
        let mut sectors = vec![GrassSector {
            q: 0,
            r: 0,
            matrices: vec![
                matrix_at(0.0, 0.0),
                matrix_at(0.0, 3_780.0),
                matrix_at(2_000.0, 3_500.0),
            ],
        }];

        conform_grass_sectors(&mut sectors, params);

        assert_eq!(sectors.len(), 1);
        assert_eq!(sectors[0].matrices.len(), 1);
        assert_eq!(
            sectors[0].matrices[0][13],
            terrain_height_at(0.0, 3_780.0, params)
        );
        assert!(grass_patch_score_at(2_000.0, 3_500.0) < GRASS_PATCH_THRESHOLD);
    }

    fn matrix_at(x: f32, z: f32) -> [f32; 16] {
        let mut matrix = [0.0; 16];
        matrix[0] = 1.0;
        matrix[5] = 1.0;
        matrix[10] = 1.0;
        matrix[12] = x;
        matrix[14] = z;
        matrix[15] = 1.0;
        matrix
    }
}
