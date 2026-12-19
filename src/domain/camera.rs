use glam::{Mat4, Vec2, Vec3};

const MIN_PITCH: f32 = 0.22;
const MAX_PITCH: f32 = 1.25;
const MIN_DISTANCE: f32 = 14.0;
const MAX_DISTANCE: f32 = 78.0;

pub struct OrbitCamera {
    pub target: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub distance: f32,
}

pub struct CameraControls {
    pub yaw: f32,
    pub pitch: f32,
    pub zoom: f32,
    pub mouse_delta: Vec2,
    pub scroll: f32,
}

impl Default for CameraControls {
    fn default() -> Self {
        Self {
            yaw: 0.0,
            pitch: 0.0,
            zoom: 0.0,
            mouse_delta: Vec2::ZERO,
            scroll: 0.0,
        }
    }
}

impl Default for OrbitCamera {
    fn default() -> Self {
        Self {
            target: Vec3::new(0.8, 2.2, 0.0),
            yaw: 0.85,
            pitch: 0.48,
            distance: 34.0,
        }
    }
}

impl OrbitCamera {
    pub fn eye(&self) -> Vec3 {
        let pitch = self.pitch.clamp(MIN_PITCH, MAX_PITCH);
        let horizontal = self.distance * pitch.cos();
        self.target
            + Vec3::new(
                horizontal * self.yaw.sin(),
                self.distance * pitch.sin(),
                horizontal * self.yaw.cos(),
            )
    }

    pub fn view_proj(&self, aspect: f32) -> Mat4 {
        let view = glam::camera::rh::view::look_at_mat4(self.eye(), self.target, Vec3::Y);
        let projection = glam::camera::rh::proj::directx::perspective(
            50_f32.to_radians(),
            aspect.max(0.1),
            0.15,
            200.0,
        );
        projection * view
    }

    pub fn update(&mut self, dt: f32, controls: &CameraControls) {
        self.yaw += controls.yaw * 0.85 * dt + controls.mouse_delta.x * 0.005;
        self.pitch = (self.pitch + controls.pitch * 0.5 * dt - controls.mouse_delta.y * 0.004)
            .clamp(MIN_PITCH, MAX_PITCH);
        let scrolled = 1.0 - controls.scroll * 0.09;
        self.distance = (self.distance * scrolled + controls.zoom * 14.0 * dt)
            .clamp(MIN_DISTANCE, MAX_DISTANCE);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orbit_stays_above_the_island() {
        let camera = OrbitCamera::default();
        let eye = camera.eye();
        assert!(eye.y > camera.target.y);
        assert!(
            camera
                .view_proj(16.0 / 9.0)
                .to_cols_array()
                .iter()
                .all(|v| v.is_finite())
        );
    }

    #[test]
    fn horizontal_keys_yaw_the_camera() {
        let mut camera = OrbitCamera::default();
        let controls = CameraControls {
            yaw: 1.0,
            ..CameraControls::default()
        };
        let before = camera.yaw;
        camera.update(1.0, &controls);
        assert!(camera.yaw > before);
    }
}
