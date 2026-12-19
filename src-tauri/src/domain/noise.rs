//! Simple, deterministic noise functions for procedural generation.
//! Uses PCG-style hash for reproducibility across sessions.

/// Deterministic pseudo-random number generator using PCG-style hash.
pub struct Prng {
    state: u32,
}

impl Prng {
    pub fn new(seed: u32) -> Self {
        Self { state: seed }
    }

    /// Returns a value in [0, 1).
    pub fn next(&mut self) -> f32 {
        self.state = self
            .state
            .wrapping_mul(1_664_525)
            .wrapping_add(1_013_904_223);
        self.state as f32 / 4_294_967_296.0
    }

    /// Returns a value in [min, max).
    pub fn range(&mut self, min: f32, max: f32) -> f32 {
        min + self.next() * (max - min)
    }
}

/// 2D hash function for procedural noise.
#[inline]
fn hash2d(x: i32, y: i32, seed: u32) -> f32 {
    let mut h = (x as u32)
        .wrapping_mul(127_411)
        .wrapping_add((y as u32).wrapping_mul(311_717));
    h = h.wrapping_add(seed);
    h ^= h >> 13;
    h = h.wrapping_mul(0x85ebca6b);
    h ^= h >> 16;
    h = h.wrapping_mul(0xc2b2ae35);
    h ^= h >> 16;
    h as f32 / u32::MAX as f32
}

/// Value noise at integer coordinates.
#[cfg(test)]
fn value_noise(xi: i32, yi: i32, seed: u32) -> f32 {
    hash2d(xi, yi, seed)
}

/// Smoothed value noise with bilinear interpolation.
#[cfg(test)]
pub fn noise2d(x: f32, y: f32, seed: u32) -> f32 {
    let xi = x.floor() as i32;
    let yi = y.floor() as i32;
    let xf = x - xi as f32;
    let yf = y - yi as f32;

    // Smoothstep interpolation for C1 continuity.
    let u = xf * xf * (3.0 - 2.0 * xf);
    let v = yf * yf * (3.0 - 2.0 * yf);

    let n00 = value_noise(xi, yi, seed);
    let n10 = value_noise(xi + 1, yi, seed);
    let n01 = value_noise(xi, yi + 1, seed);
    let n11 = value_noise(xi + 1, yi + 1, seed);

    let nx0 = n00 * (1.0 - u) + n10 * u;
    let nx1 = n01 * (1.0 - u) + n11 * u;

    nx0 * (1.0 - v) + nx1 * v
}

/// Fractal Brownian Motion - layered noise for natural variation.
#[cfg(test)]
pub fn fbm2d(x: f32, y: f32, octaves: u32, lacunarity: f32, gain: f32, seed: u32) -> f32 {
    let mut value = 0.0;
    let mut amplitude = 0.5;
    let mut frequency = 1.0;
    let mut max_value = 0.0;
    let mut current_seed = seed;

    for _ in 0..octaves {
        value += amplitude * noise2d(x * frequency, y * frequency, current_seed);
        max_value += amplitude;
        frequency *= lacunarity;
        amplitude *= gain;
        current_seed = current_seed.wrapping_mul(0x93e1);
    }

    value / max_value
}

/// FBM that repeats exactly at a fixed world-space period.
///
/// The terrain mask repeats every 500 world units. Power-of-two octave
/// frequencies keep each lattice period integral and remove seams at the
/// repeated texture boundary.
fn fbm2d_periodic(x: f32, y: f32, period_x: i32, period_y: i32, octaves: u32, seed: u32) -> f32 {
    let mut value = 0.0;
    let mut amplitude = 0.5;
    let mut frequency = 1.0;
    let mut max_value = 0.0;
    let mut current_seed = seed;

    for _ in 0..octaves {
        let octave_period_x = (period_x as f32 * frequency).round() as i32;
        let octave_period_y = (period_y as f32 * frequency).round() as i32;
        value += amplitude
            * periodic_noise2d(
                x * frequency,
                y * frequency,
                octave_period_x.max(1),
                octave_period_y.max(1),
                current_seed,
            );
        max_value += amplitude;
        frequency *= 2.0;
        amplitude *= 0.5;
        current_seed = current_seed.wrapping_mul(0x93e1);
    }

    value / max_value
}

fn periodic_noise2d(x: f32, y: f32, period_x: i32, period_y: i32, seed: u32) -> f32 {
    let xi = x.floor() as i32;
    let yi = y.floor() as i32;
    let xf = x - xi as f32;
    let yf = y - yi as f32;
    let u = xf * xf * (3.0 - 2.0 * xf);
    let v = yf * yf * (3.0 - 2.0 * yf);
    let x0 = xi.rem_euclid(period_x);
    let x1 = (xi + 1).rem_euclid(period_x);
    let y0 = yi.rem_euclid(period_y);
    let y1 = (yi + 1).rem_euclid(period_y);

    let n00 = hash2d(x0, y0, seed);
    let n10 = hash2d(x1, y0, seed);
    let n01 = hash2d(x0, y1, seed);
    let n11 = hash2d(x1, y1, seed);
    let nx0 = n00 * (1.0 - u) + n10 * u;
    let nx1 = n01 * (1.0 - u) + n11 * u;
    nx0 * (1.0 - v) + nx1 * v
}

/// Generate a dirt mask value for a world position.
pub fn dirt_mask(
    world_x: f32,
    world_z: f32,
    scale: f32,
    coverage: f32,
    softness: f32,
    seed: u32,
) -> f32 {
    let p_x = world_x * scale;
    let p_z = world_z * scale;

    // 500-unit period keeps the repeating mask seamless.
    let n = fbm2d_periodic(
        p_x,
        p_z,
        (500.0 * scale).round() as i32,
        (500.0 * scale).round() as i32,
        4,
        seed,
    );

    let threshold = 1.0 - coverage;
    let t = (n - (threshold - softness)) / (2.0 * softness);
    t.clamp(0.0, 1.0)
}

/// Generate a patch variation value for grass coloring.
pub fn patch_value(world_x: f32, world_z: f32, scale: f32, seed: u32) -> f32 {
    let period = (500.0 * scale).round() as i32;
    fbm2d_periodic(
        world_x * scale,
        world_z * scale,
        period,
        period,
        4,
        seed.wrapping_add(0x1234),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noise_is_deterministic() {
        let seed = 12345;
        let a = noise2d(1.5, 2.5, seed);
        let b = noise2d(1.5, 2.5, seed);
        assert!((a - b).abs() < 1e-6);
    }

    #[test]
    fn fbm_is_deterministic() {
        let seed = 12345;
        let a = fbm2d(10.0, 20.0, 4, 2.0, 0.5, seed);
        let b = fbm2d(10.0, 20.0, 4, 2.0, 0.5, seed);
        assert!((a - b).abs() < 1e-6);
    }

    #[test]
    fn prng_produces_different_values() {
        let mut rng = Prng::new(42);
        let a = rng.next();
        let b = rng.next();
        assert!((a - b).abs() > 0.01);
    }

    #[test]
    fn baked_mask_noise_repeats_at_the_world_boundary() {
        let seed = 12345;
        let dirt_a = dirt_mask(-250.0, 17.25, 0.4, 0.08, 0.06, seed);
        let dirt_b = dirt_mask(250.0, 17.25, 0.4, 0.08, 0.06, seed);
        let patch_a = patch_value(-250.0, 17.25, 0.15, seed);
        let patch_b = patch_value(250.0, 17.25, 0.15, seed);
        assert!((dirt_a - dirt_b).abs() < 1e-6);
        assert!((patch_a - patch_b).abs() < 1e-6);
    }
}
