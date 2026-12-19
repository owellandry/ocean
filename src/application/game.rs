use crate::domain::{CameraControls, OrbitCamera};

pub struct Game {
    pub camera: OrbitCamera,
}

impl Game {
    pub fn new() -> Self {
        Self {
            camera: OrbitCamera::default(),
        }
    }

    pub fn update(&mut self, dt: f32, controls: &CameraControls) {
        self.camera.update(dt, controls);
    }
}
