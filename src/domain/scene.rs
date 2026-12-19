use std::f32::consts::TAU;

use glam::Vec3;

/// Y arriba, suelo en XZ, mano derecha. La isla mide unos 30 unidades.
const CELLS: i32 = 18;
const EXTENT: f32 = 16.0;
const WATER_CELLS: i32 = 8;
const WATER_EXTENT: f32 = 24.0;
const WATER_LEVEL: f32 = 0.34;

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct Vertex {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub color: [f32; 3],
}

pub struct SceneMesh {
    pub vertices: Vec<Vertex>,
    pub tree_count: u32,
    pub rock_count: u32,
}

pub fn sky_linear() -> [f32; 3] {
    rgb(146, 198, 232)
}

pub fn build_mesh() -> SceneMesh {
    let mut vertices = Vec::new();
    append_island(&mut vertices);
    append_water(&mut vertices);
    let (tree_count, rock_count) = append_props(&mut vertices);
    SceneMesh {
        vertices,
        tree_count,
        rock_count,
    }
}

pub fn terrain_height(x: f32, z: f32) -> f32 {
    let mask = island_mask(x, z);
    if mask <= 0.0 {
        return 0.0;
    }
    let hills = peak(x, z, 1.4, -0.6, 7.6, 9.4)
        + peak(x, z, -5.4, 3.4, 4.8, 4.2)
        + peak(x, z, 6.6, 4.8, 3.6, 2.5)
        + peak(x, z, -1.8, -6.4, 4.0, 1.9);
    let noise = value_noise(x * 0.33, z * 0.33) - 0.5;
    ((hills + noise * 0.55) * mask).max(0.0)
}

fn append_island(vertices: &mut Vec<Vertex>) {
    let grid = height_grid(CELLS, EXTENT, false);
    let cells = CELLS as usize;
    for iz in 0..cells {
        for ix in 0..cells {
            let v00 = grid[index(ix, iz, cells)];
            let v10 = grid[index(ix + 1, iz, cells)];
            let v01 = grid[index(ix, iz + 1, cells)];
            let v11 = grid[index(ix + 1, iz + 1, cells)];
            let variation = hash01(ix as i32, iz as i32);
            push_land_face(vertices, v00, v01, v10, variation);
            push_land_face(vertices, v10, v01, v11, variation);
        }
    }
}

fn append_water(vertices: &mut Vec<Vertex>) {
    let grid = height_grid(WATER_CELLS, WATER_EXTENT, true);
    let cells = WATER_CELLS as usize;
    for iz in 0..cells {
        for ix in 0..cells {
            let v00 = grid[index(ix, iz, cells)];
            let v10 = grid[index(ix + 1, iz, cells)];
            let v01 = grid[index(ix, iz + 1, cells)];
            let v11 = grid[index(ix + 1, iz + 1, cells)];
            let mid = (v00 + v10 + v01 + v11) * 0.25;
            let dist = (mid.x * mid.x + mid.z * mid.z).sqrt();
            let depth = ((dist - 6.0) / 18.0).clamp(0.0, 1.0);
            let variation = hash01(ix as i32 + 40, iz as i32 + 11);
            let color = mix3(
                rgb(48, 150, 186),
                rgb(18, 86, 128),
                depth * 0.8 + variation * 0.2,
            );
            push_face(vertices, v00, v01, v10, color);
            push_face(vertices, v10, v01, v11, color);
        }
    }
}

fn append_props(vertices: &mut Vec<Vertex>) -> (u32, u32) {
    let mut trees = 0;
    let mut rocks = 0;
    for (cx, cz) in [(1.4_f32, -0.6_f32), (-5.4, 3.4)] {
        for i in 0..16 {
            let angle = i as f32 / 16.0 * TAU + cx;
            for (dist, kind) in [(3.1_f32, false), (4.5, true), (5.7, true), (2.6, false)] {
                if trees >= 9 && rocks >= 5 {
                    return (trees, rocks);
                }
                let x = cx + angle.cos() * dist;
                let z = cz + angle.sin() * dist;
                let height = terrain_height(x, z);
                let slope = slope_up(x, z);
                let base = Vec3::new(x, height, z);
                if kind && trees < 9 && (1.15..4.8).contains(&height) && slope > 0.72 {
                    add_tree(
                        vertices,
                        base,
                        0.75 + hash01(i, (dist * 10.0) as i32) * 0.45,
                    );
                    trees += 1;
                } else if !kind && rocks < 5 && (2.2..6.4).contains(&height) && slope < 0.78 {
                    let radius = 0.38 + hash01(i + 3, 9) * 0.28;
                    add_cone(
                        vertices,
                        base,
                        radius,
                        radius * 0.85,
                        5,
                        mix3(rgb(120, 112, 104), rgb(88, 82, 76), hash01(i, 4)),
                    );
                    rocks += 1;
                }
            }
        }
    }
    (trees, rocks)
}

fn add_tree(vertices: &mut Vec<Vertex>, base: Vec3, scale: f32) {
    let trunk_h = 0.85 * scale;
    let trunk_r = 0.14 * scale;
    add_prism(
        vertices,
        base + Vec3::Y * 0.02,
        trunk_r,
        trunk_h,
        5,
        rgb(112, 74, 46),
    );
    let leaf = rgb(42, 120, 54);
    let leaf_light = rgb(86, 158, 74);
    add_cone(
        vertices,
        base + Vec3::Y * (trunk_h * 0.72),
        0.95 * scale,
        1.7 * scale,
        6,
        leaf,
    );
    add_cone(
        vertices,
        base + Vec3::Y * (trunk_h * 0.72 + 0.85 * scale),
        0.62 * scale,
        1.15 * scale,
        6,
        leaf_light,
    );
}

fn add_cone(
    vertices: &mut Vec<Vertex>,
    base: Vec3,
    radius: f32,
    height: f32,
    sides: u32,
    color: [f32; 3],
) {
    let apex = base + Vec3::Y * height;
    for i in 0..sides {
        let a0 = i as f32 / sides as f32 * TAU;
        let a1 = (i + 1) as f32 / sides as f32 * TAU;
        let p0 = base + Vec3::new(a0.cos() * radius, 0.0, a0.sin() * radius);
        let p1 = base + Vec3::new(a1.cos() * radius, 0.0, a1.sin() * radius);
        let outward = Vec3::new(
            (p0.x + p1.x) * 0.5 - base.x,
            0.0,
            (p0.z + p1.z) * 0.5 - base.z,
        );
        push_outward(vertices, p0, p1, apex, outward, color);
    }
}

fn add_prism(
    vertices: &mut Vec<Vertex>,
    base: Vec3,
    radius: f32,
    height: f32,
    sides: u32,
    color: [f32; 3],
) {
    for i in 0..sides {
        let a0 = i as f32 / sides as f32 * TAU;
        let a1 = (i + 1) as f32 / sides as f32 * TAU;
        let p0 = base + Vec3::new(a0.cos() * radius, 0.0, a0.sin() * radius);
        let p1 = base + Vec3::new(a1.cos() * radius, 0.0, a1.sin() * radius);
        let t0 = p0 + Vec3::Y * height;
        let t1 = p1 + Vec3::Y * height;
        let outward = Vec3::new(
            (p0.x + p1.x) * 0.5 - base.x,
            0.0,
            (p0.z + p1.z) * 0.5 - base.z,
        );
        let normal = (p1 - p0).cross(t0 - p0);
        let (a, b, ta, tb) = if normal.dot(outward) >= 0.0 {
            (p0, p1, t0, t1)
        } else {
            (p1, p0, t1, t0)
        };
        push_face(vertices, a, b, tb, color);
        push_face(vertices, a, tb, ta, color);
    }
}

fn height_grid(cells: i32, extent: f32, water: bool) -> Vec<Vec3> {
    let stride = cells as usize + 1;
    let mut grid = vec![Vec3::ZERO; stride * stride];
    let cell = (extent * 2.0) / cells as f32;
    for iz in 0..=cells {
        for ix in 0..=cells {
            let mut x = (ix as f32 / cells as f32 - 0.5) * extent * 2.0;
            let mut z = (iz as f32 / cells as f32 - 0.5) * extent * 2.0;
            let edge = ix == 0 || iz == 0 || ix == cells || iz == cells;
            if !edge {
                let j = hash01(ix, iz + if water { 80 } else { 0 });
                let k = hash01(ix + 17, iz + 5);
                x += (j - 0.5) * cell * 0.42;
                z += (k - 0.5) * cell * 0.42;
            }
            let y = if water {
                WATER_LEVEL + (hash01(ix + 3, iz + 9) - 0.5) * 0.08
            } else {
                terrain_height(x, z)
            };
            grid[iz as usize * stride + ix as usize] = Vec3::new(x, y, z);
        }
    }
    grid
}

fn push_land_face(vertices: &mut Vec<Vertex>, a: Vec3, b: Vec3, c: Vec3, variation: f32) {
    let normal = (b - a).cross(c - a);
    let len = normal.length();
    if len < 1e-5 {
        return;
    }
    let normal = normal / len;
    let height = (a.y + b.y + c.y) / 3.0;
    let color = land_color(height, normal.y, variation);
    push_face(vertices, a, b, c, color);
}

fn land_color(height: f32, up: f32, variation: f32) -> [f32; 3] {
    let snow_line = 6.2 + (variation - 0.5) * 0.4;
    if up < 0.62 && height > 0.9 && height < snow_line {
        return mix3(rgb(96, 90, 84), rgb(138, 130, 120), variation);
    }
    if height >= snow_line {
        return mix3(rgb(206, 216, 224), rgb(244, 247, 250), variation);
    }
    if height < 0.75 {
        return mix3(rgb(168, 142, 96), rgb(214, 196, 146), variation);
    }
    if height < 1.45 {
        let t = (height - 0.75) / 0.7;
        return mix3(
            rgb(196, 176, 122),
            mix3(rgb(58, 118, 48), rgb(132, 176, 72), variation),
            t,
        );
    }
    mix3(rgb(48, 108, 44), rgb(126, 178, 70), variation)
}

fn push_outward(
    vertices: &mut Vec<Vertex>,
    a: Vec3,
    b: Vec3,
    c: Vec3,
    outward: Vec3,
    color: [f32; 3],
) {
    let normal = (b - a).cross(c - a);
    if normal.dot(outward) >= 0.0 {
        push_face(vertices, a, b, c, color);
    } else {
        push_face(vertices, b, a, c, color);
    }
}

fn push_face(vertices: &mut Vec<Vertex>, a: Vec3, b: Vec3, c: Vec3, color: [f32; 3]) {
    let normal = (b - a).cross(c - a);
    let len = normal.length();
    if len < 1e-5 {
        return;
    }
    let normal = (normal / len).to_array();
    for position in [a, b, c] {
        vertices.push(Vertex {
            position: position.to_array(),
            normal,
            color,
        });
    }
}

fn peak(x: f32, z: f32, cx: f32, cz: f32, radius: f32, height: f32) -> f32 {
    let dx = x - cx;
    let dz = z - cz;
    let t = 1.0 - (dx * dx + dz * dz) / (radius * radius);
    if t <= 0.0 { 0.0 } else { t * t * height }
}

fn island_mask(x: f32, z: f32) -> f32 {
    let r = ((x / 13.6).powi(2) + (z / 12.2).powi(2)).sqrt();
    if r >= 1.0 {
        return 0.0;
    }
    (1.0 - r).powf(0.7)
}

fn slope_up(x: f32, z: f32) -> f32 {
    let e = 0.55;
    let dx = terrain_height(x + e, z) - terrain_height(x - e, z);
    let dz = terrain_height(x, z + e) - terrain_height(x, z - e);
    Vec3::new(-dx, e * 2.0, -dz).normalize_or_zero().y
}

fn value_noise(x: f32, z: f32) -> f32 {
    let x0 = x.floor() as i32;
    let z0 = z.floor() as i32;
    let tx = x - x0 as f32;
    let tz = z - z0 as f32;
    let sx = tx * tx * (3.0 - 2.0 * tx);
    let sz = tz * tz * (3.0 - 2.0 * tz);
    let h00 = hash01(x0, z0);
    let h10 = hash01(x0 + 1, z0);
    let h01 = hash01(x0, z0 + 1);
    let h11 = hash01(x0 + 1, z0 + 1);
    let a = h00 + (h10 - h00) * sx;
    let b = h01 + (h11 - h01) * sx;
    a + (b - a) * sz
}

fn hash01(x: i32, z: i32) -> f32 {
    let mut n = x
        .wrapping_mul(374761393)
        .wrapping_add(z.wrapping_mul(668265263));
    n = (n ^ (n >> 13)).wrapping_mul(1274126177);
    (n as u32 & 0x00FF_FFFF) as f32 / 16_777_215.0
}

fn rgb(r: u8, g: u8, b: u8) -> [f32; 3] {
    [srgb_channel(r), srgb_channel(g), srgb_channel(b)]
}

fn srgb_channel(value: u8) -> f32 {
    let c = value as f32 / 255.0;
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

fn mix3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

fn index(x: usize, z: usize, cells: usize) -> usize {
    z * (cells + 1) + x
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_peak_is_high_and_the_coast_is_flat() {
        assert!(terrain_height(1.4, -0.6) > 7.0);
        assert_eq!(terrain_height(16.0, 16.0), 0.0);
        assert!(terrain_height(13.2, 0.0) < 0.35);
    }

    #[test]
    fn ground_facets_face_up_and_the_summit_sits_near_the_middle() {
        let mut land = Vec::new();
        append_island(&mut land);
        append_water(&mut land);
        assert!(land.len() > 500);
        let mut summit = land[0].position;
        for tri in land.chunks_exact(3) {
            assert!(tri[0].normal[1] > 0.15, "normal {:?}", tri[0].normal);
            for vertex in tri {
                if vertex.position[1] > summit[1] {
                    summit = vertex.position;
                }
            }
        }
        assert!(summit[1] > 6.5);
        let dx = summit[0] - 1.4;
        let dz = summit[2] + 0.6;
        assert!(dx * dx + dz * dz < 20.0, "summit at {summit:?}");
    }

    #[test]
    fn the_scene_has_a_few_trees_and_rocks() {
        let scene = build_mesh();
        assert!(scene.tree_count >= 4, "trees {}", scene.tree_count);
        assert!(scene.rock_count >= 2, "rocks {}", scene.rock_count);
        assert!(scene.vertices.len() % 3 == 0);
    }
}
