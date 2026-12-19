//! Fixed hexagonal grass sectors on the XZ plane.
//!
//! Pointy-top axial coordinates, Y up. The side length is the circumradius.
//! Each blade is seeded from its world lattice cell, so a sector can be built
//! on its own and a blade keeps the same matrix when the active neighborhood moves.

use super::Prng;

/// Axial hex coordinate. `q` grows toward +X, `r` toward +Z.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Axial {
    pub q: i32,
    pub r: i32,
}

/// Inputs for one active neighborhood. Distances are world units.
#[derive(Debug, Clone, Copy)]
pub struct GrassSectorParams {
    pub map_size: f32,
    pub spacing: f32,
    pub hex_side: f32,
    pub rings: u32,
    pub origin_x: f32,
    pub origin_z: f32,
    pub min_width: f32,
    pub max_width: f32,
    pub min_height: f32,
    pub max_height: f32,
    pub seed: u32,
}

/// Blades owned by one hex. Matrices are column-major 4×4, Three.js layout.
#[derive(Debug, Clone, PartialEq)]
pub struct GrassSector {
    pub q: i32,
    pub r: i32,
    pub matrices: Vec<[f32; 16]>,
}

/// `x = side * √3 * (q + r / 2)`, `z = side * 1.5 * r`.
pub fn hex_to_world(cell: Axial, side: f32) -> (f32, f32) {
    let q = cell.q as f32;
    let r = cell.r as f32;
    let x = side * 3f32.sqrt() * (q + r * 0.5);
    let z = side * 1.5 * r;
    (x, z)
}

/// Inverse of [`hex_to_world`]. Fractional axial coordinates, before rounding.
pub fn world_to_axial(x: f32, z: f32, side: f32) -> (f32, f32) {
    let q = (3f32.sqrt() / 3.0 * x - z / 3.0) / side;
    let r = (2.0 / 3.0 * z) / side;
    (q, r)
}

/// Cube-round. Ties follow the Red Blob Games rule: the component with the
/// largest change is recomputed from the other two.
pub fn axial_round(q: f32, r: f32) -> Axial {
    let s = -q - r;
    let mut rq = q.round();
    let mut rr = r.round();
    let rs = s.round();
    let q_diff = (rq - q).abs();
    let r_diff = (rr - r).abs();
    let s_diff = (rs - s).abs();

    if q_diff > r_diff && q_diff > s_diff {
        rq = -rr - rs;
    } else if r_diff > s_diff {
        rr = -rq - rs;
    }

    Axial {
        q: rq as i32,
        r: rr as i32,
    }
}

#[cfg(test)]
pub fn cube_distance(a: Axial, b: Axial) -> i32 {
    let dq = (a.q - b.q).abs();
    let dr = (a.r - b.r).abs();
    let ds = ((a.q + a.r) - (b.q + b.r)).abs();
    dq.max(dr).max(ds)
}

/// Full u32 mix. Same steps as the noise hash, without the float quantization,
/// so the lattice LCG is seeded from the cell coordinates themselves.
pub fn cell_seed(col: i32, row: i32, world_seed: u32) -> u32 {
    let mut hash = (col as u32)
        .wrapping_mul(127_411)
        .wrapping_add((row as u32).wrapping_mul(311_717));
    hash = hash.wrapping_add(world_seed);
    hash ^= hash >> 13;
    hash = hash.wrapping_mul(0x85eb_ca6b);
    hash ^= hash >> 16;
    hash = hash.wrapping_mul(0xc2b2_ae35);
    hash ^= hash >> 16;
    hash
}

pub fn neighborhood(center: Axial, rings: u32) -> Vec<Axial> {
    let rings = rings as i32;
    let mut cells = Vec::new();
    for dq in -rings..=rings {
        for dr in -rings..=rings {
            let ds = -dq - dr;
            if ds.abs() <= rings {
                cells.push(Axial {
                    q: center.q + dq,
                    r: center.r + dr,
                });
            }
        }
    }
    cells
}

pub fn hex_intersects_square(cell: Axial, side: f32, half: f32) -> bool {
    let (center_x, center_z) = hex_to_world(cell, side);
    if inside_square(center_x, center_z, half) {
        return true;
    }

    for index in 0..6 {
        let angle = std::f32::consts::FRAC_PI_3 * index as f32 - std::f32::consts::FRAC_PI_6;
        let x = center_x + side * angle.cos();
        let z = center_z + side * angle.sin();
        if inside_square(x, z, half) {
            return true;
        }
    }

    for (x, z) in [(-half, -half), (-half, half), (half, -half), (half, half)] {
        let (q, r) = world_to_axial(x, z, side);
        if axial_round(q, r) == cell {
            return true;
        }
    }

    false
}

/// Sectors around `origin` that intersect the map square. Empty sectors are omitted.
pub fn generate_grass_sectors(params: &GrassSectorParams) -> Vec<GrassSector> {
    let (q, r) = world_to_axial(params.origin_x, params.origin_z, params.hex_side);
    let center = axial_round(q, r);
    let half = params.map_size * 0.5;
    let mut sectors = Vec::new();

    for cell in neighborhood(center, params.rings) {
        if !hex_intersects_square(cell, params.hex_side, half) {
            continue;
        }
        let matrices = blades_in_hex(cell, params, half);
        if matrices.is_empty() {
            continue;
        }
        sectors.push(GrassSector {
            q: cell.q,
            r: cell.r,
            matrices,
        });
    }

    sectors
}

/// Little-endian payload: `u32` count, then per sector `i32 q`, `i32 r`,
/// `u32` blade count, and `count * 16` column-major `f32`s.
pub fn pack_grass_sectors(sectors: &[GrassSector]) -> Vec<u8> {
    let mut bytes = Vec::new();
    push_u32(&mut bytes, sectors.len() as u32);
    for sector in sectors {
        push_i32(&mut bytes, sector.q);
        push_i32(&mut bytes, sector.r);
        push_u32(&mut bytes, sector.matrices.len() as u32);
        for matrix in &sector.matrices {
            for value in matrix {
                bytes.extend_from_slice(&value.to_le_bytes());
            }
        }
    }
    bytes
}

#[derive(Clone, Copy)]
struct CellSample {
    #[cfg(test)]
    jitter_x: f32,
    #[cfg(test)]
    jitter_z: f32,
    angle: f32,
    width: f32,
    height: f32,
    x: f32,
    z: f32,
}

fn sample_cell(col: i32, row: i32, params: &GrassSectorParams) -> CellSample {
    let mut rng = Prng::new(cell_seed(col, row, params.seed));
    let jitter_x = rng.range(-0.3, 0.3);
    let jitter_z = rng.range(-0.3, 0.3);
    let angle = rng.range(0.0, std::f32::consts::TAU);
    let width = rng.range(params.min_width, params.max_width);
    let height = rng.range(params.min_height, params.max_height);
    let half = params.map_size * 0.5;
    let x = -half + (col as f32 + 0.5 + jitter_x) * params.spacing;
    let z = -half + (row as f32 + 0.5 + jitter_z) * params.spacing;
    CellSample {
        #[cfg(test)]
        jitter_x,
        #[cfg(test)]
        jitter_z,
        angle,
        width,
        height,
        x,
        z,
    }
}

fn blade_matrix(sample: CellSample) -> [f32; 16] {
    let (sin, cos) = sample.angle.sin_cos();
    let width = sample.width;
    [
        cos * width,
        0.0,
        -sin * width,
        0.0,
        0.0,
        sample.height,
        0.0,
        0.0,
        sin * width,
        0.0,
        cos * width,
        0.0,
        sample.x,
        0.0,
        sample.z,
        1.0,
    ]
}

fn blades_in_hex(cell: Axial, params: &GrassSectorParams, half: f32) -> Vec<[f32; 16]> {
    let (center_x, center_z) = hex_to_world(cell, params.hex_side);
    let reach_x = params.hex_side * 3f32.sqrt() * 0.5;
    let reach_z = params.hex_side;
    let (col_min, col_max) = lattice_range(center_x, reach_x, half, params.spacing);
    let (row_min, row_max) = lattice_range(center_z, reach_z, half, params.spacing);
    let mut matrices = Vec::new();

    for row in row_min..=row_max {
        for col in col_min..=col_max {
            let sample = sample_cell(col, row, params);
            if !inside_square(sample.x, sample.z, half) {
                continue;
            }
            let (q, r) = world_to_axial(sample.x, sample.z, params.hex_side);
            if axial_round(q, r) != cell {
                continue;
            }
            matrices.push(blade_matrix(sample));
        }
    }

    matrices
}

/// Lattice columns whose jittered position can still land inside an interval
/// of half-width `reach` around `center`.
fn lattice_range(center: f32, reach: f32, half: f32, spacing: f32) -> (i32, i32) {
    let jitter = 0.3 * spacing;
    let to_index = |world: f32| (world + half) / spacing - 0.5;
    // One extra column absorbs an ulp at the floor boundary so a blade that
    // belongs to this hex is still visited. Ownership rejects the extras.
    let min_index = to_index(center - reach - jitter).floor() as i32 - 1;
    let max_index = to_index(center + reach + jitter).ceil() as i32 + 1;
    (min_index, max_index)
}

fn inside_square(x: f32, z: f32, half: f32) -> bool {
    x.abs() <= half && z.abs() <= half
}

fn push_u32(bytes: &mut Vec<u8>, value: u32) {
    bytes.extend_from_slice(&value.to_le_bytes());
}

fn push_i32(bytes: &mut Vec<u8>, value: i32) {
    bytes.extend_from_slice(&value.to_le_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn meadow(origin_x: f32, origin_z: f32) -> GrassSectorParams {
        GrassSectorParams {
            map_size: 500.0,
            spacing: 500.0 / 633.0,
            hex_side: 50.0,
            rings: 2,
            origin_x,
            origin_z,
            min_width: 0.25,
            max_width: 0.5,
            min_height: 1.8,
            max_height: 6.0,
            seed: 0x0cea71,
        }
    }

    #[test]
    fn origin_and_neighbor_round_trip() {
        let side = 50.0;
        let origin = axial_round(0.0, 0.0);
        assert_eq!(origin, Axial { q: 0, r: 0 });

        let (x, z) = hex_to_world(Axial { q: 1, r: -1 }, side);
        let (q, r) = world_to_axial(x, z, side);
        assert_eq!(axial_round(q, r), Axial { q: 1, r: -1 });
    }

    #[test]
    fn two_rings_are_nineteen_cells() {
        let cells = neighborhood(Axial { q: 0, r: 0 }, 2);
        assert_eq!(cells.len(), 19);
        assert!(cells.contains(&Axial { q: 2, r: 0 }));
        assert!(cells.contains(&Axial { q: 1, r: -2 }));
        assert!(!cells.contains(&Axial { q: 3, r: 0 }));
        assert!(
            cells
                .iter()
                .all(|cell| cube_distance(*cell, Axial { q: 0, r: 0 }) <= 2)
        );
    }

    #[test]
    fn spawn_keeps_nineteen_full_sectors_at_the_lattice_density() {
        let sectors = generate_grass_sectors(&meadow(0.0, 0.0));
        assert_eq!(sectors.len(), 19);
        assert!(sectors.iter().all(|sector| !sector.matrices.is_empty()));

        let center = sectors
            .iter()
            .find(|sector| sector.q == 0 && sector.r == 0)
            .expect("center sector");
        let side = 50.0_f32;
        let area = (3.0 * 3f32.sqrt() / 2.0) * side * side;
        let density = (633.0_f32 / 500.0).powi(2);
        let expected = area * density;
        let count = center.matrices.len() as f32;
        assert!(
            (count - expected).abs() / expected < 0.02,
            "count {count} expected {expected}"
        );
        // Locked with the TypeScript fallback. Same lattice, same ownership.
        assert_eq!(center.matrices.len(), 10_387);
        let total: usize = sectors.iter().map(|sector| sector.matrices.len()).sum();
        assert_eq!(total, 197_845);

        let half = 250.0;
        for matrix in &center.matrices {
            let x = matrix[12];
            let z = matrix[14];
            assert!(inside_square(x, z, half));
            let (q, r) = world_to_axial(x, z, side);
            assert_eq!(axial_round(q, r), Axial { q: 0, r: 0 });
        }
    }

    #[test]
    fn corner_drops_sectors_outside_the_map() {
        let sectors = generate_grass_sectors(&meadow(250.0, 250.0));
        assert!(sectors.len() < 19, "got {}", sectors.len());
        assert!(!sectors.is_empty());
        for sector in &sectors {
            for matrix in &sector.matrices {
                assert!(inside_square(matrix[12], matrix[14], 250.0));
            }
        }
    }

    #[test]
    fn neighboring_sectors_do_not_share_a_blade() {
        let params = meadow(0.0, 0.0);
        let half = 250.0;
        let left = blades_in_hex(Axial { q: 0, r: 0 }, &params, half);
        let right = blades_in_hex(Axial { q: 1, r: 0 }, &params, half);

        let mut owned = HashSet::new();
        for matrix in left.iter().chain(right.iter()) {
            let key = (
                (matrix[12] * 1_000.0).round() as i32,
                (matrix[14] * 1_000.0).round() as i32,
            );
            assert!(owned.insert(key), "shared position {key:?}");
        }

        let mut crossing = None;
        for row in 250..400 {
            for col in 330..420 {
                let sample = sample_cell(col, row, &params);
                let nominal = {
                    let x = -half + (col as f32 + 0.5) * params.spacing;
                    let z = -half + (row as f32 + 0.5) * params.spacing;
                    let (q, r) = world_to_axial(x, z, params.hex_side);
                    axial_round(q, r)
                };
                let (q, r) = world_to_axial(sample.x, sample.z, params.hex_side);
                let owner = axial_round(q, r);
                let pair = [Axial { q: 0, r: 0 }, Axial { q: 1, r: 0 }];
                if owner != nominal && pair.contains(&owner) && pair.contains(&nominal) {
                    crossing = Some((sample, owner));
                    break;
                }
            }
            if crossing.is_some() {
                break;
            }
        }

        let (sample, owner) =
            crossing.expect("a lattice cell should jitter across the shared edge");
        let key = (
            (sample.x * 1_000.0).round() as i32,
            (sample.z * 1_000.0).round() as i32,
        );
        let in_left = left.iter().any(|matrix| {
            (
                (matrix[12] * 1_000.0).round() as i32,
                (matrix[14] * 1_000.0).round() as i32,
            ) == key
        });
        let in_right = right.iter().any(|matrix| {
            (
                (matrix[12] * 1_000.0).round() as i32,
                (matrix[14] * 1_000.0).round() as i32,
            ) == key
        });
        assert_eq!(in_left, owner == Axial { q: 0, r: 0 });
        assert_eq!(in_right, owner == Axial { q: 1, r: 0 });
        assert_ne!(in_left, in_right);
    }

    #[test]
    fn the_same_cell_is_stable() {
        let params = meadow(0.0, 0.0);
        let first = generate_grass_sectors(&params);
        let second = generate_grass_sectors(&params);
        assert_eq!(first, second);
    }

    #[test]
    fn golden_cell_0_0() {
        let params = meadow(0.0, 0.0);
        let sample = sample_cell(0, 0, &params);
        assert_eq!(cell_seed(0, 0, params.seed), 0x0fc0_ea8b);
        assert_eq!(params.spacing.to_bits(), 0x3f4a_3631);
        assert_eq!(sample.jitter_x.to_bits(), 0x3e3b_cfc8);
        assert_eq!(sample.jitter_z.to_bits(), 0x3e39_abe2);
        assert_eq!(sample.angle.to_bits(), 0x402b_083b);
        assert_eq!(sample.width.to_bits(), 0x3eb4_ca4c);
        assert_eq!(sample.height.to_bits(), 0x409c_f54c);
        assert_eq!(sample.x.to_bits(), 0xc379_75ce);
        assert_eq!(sample.z.to_bits(), 0xc379_763b);

        let matrix = blade_matrix(sample);
        assert_eq!(matrix[12].to_bits(), sample.x.to_bits());
        assert_eq!(matrix[14].to_bits(), sample.z.to_bits());
        assert_eq!(matrix[5].to_bits(), sample.height.to_bits());
    }

    #[test]
    fn packed_header_is_little_endian() {
        let sectors = [GrassSector {
            q: 1,
            r: -2,
            matrices: vec![[0.5; 16]],
        }];
        let bytes = pack_grass_sectors(&sectors);
        assert_eq!(u32::from_le_bytes(bytes[0..4].try_into().unwrap()), 1);
        assert_eq!(i32::from_le_bytes(bytes[4..8].try_into().unwrap()), 1);
        assert_eq!(i32::from_le_bytes(bytes[8..12].try_into().unwrap()), -2);
        assert_eq!(u32::from_le_bytes(bytes[12..16].try_into().unwrap()), 1);
        assert_eq!(f32::from_le_bytes(bytes[16..20].try_into().unwrap()), 0.5);
        assert_eq!(bytes.len(), 16 + 64);
    }

    #[test]
    fn a_far_hex_misses_the_map() {
        assert!(!hex_intersects_square(Axial { q: 20, r: 20 }, 50.0, 250.0));
        assert!(hex_intersects_square(Axial { q: 0, r: 0 }, 50.0, 250.0));
    }
}
