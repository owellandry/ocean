use std::collections::HashSet;

use glam::Vec2;
use winit::keyboard::KeyCode;

use crate::domain::CameraControls;

/// Teclas que siguen pulsadas, más el arrastre y la rueda de este frame.
#[derive(Default)]
pub struct Input {
    held: HashSet<KeyCode>,
    orbiting: bool,
    last_cursor: Option<(f32, f32)>,
    mouse_delta: Vec2,
    scroll: f32,
}

impl Input {
    pub fn set(&mut self, code: KeyCode, pressed: bool) {
        if pressed {
            self.held.insert(code);
        } else {
            self.held.remove(&code);
        }
    }

    pub fn held(&self, code: KeyCode) -> bool {
        self.held.contains(&code)
    }

    pub fn set_orbiting(&mut self, orbiting: bool) {
        self.orbiting = orbiting;
    }

    pub fn cursor_moved(&mut self, x: f32, y: f32) {
        if let Some((last_x, last_y)) = self.last_cursor
            && self.orbiting
        {
            self.mouse_delta.x += x - last_x;
            self.mouse_delta.y += y - last_y;
        }
        self.last_cursor = Some((x, y));
    }

    pub fn add_scroll(&mut self, amount: f32) {
        self.scroll += amount;
    }

    pub fn camera_controls(&self) -> CameraControls {
        let mut yaw = 0.0;
        if self.held(KeyCode::KeyA) || self.held(KeyCode::ArrowLeft) {
            yaw -= 1.0;
        }
        if self.held(KeyCode::KeyD) || self.held(KeyCode::ArrowRight) {
            yaw += 1.0;
        }

        let mut pitch = 0.0;
        if self.held(KeyCode::KeyW) || self.held(KeyCode::ArrowUp) {
            pitch += 1.0;
        }
        if self.held(KeyCode::KeyS) || self.held(KeyCode::ArrowDown) {
            pitch -= 1.0;
        }

        let mut zoom = 0.0;
        if self.held(KeyCode::KeyQ) {
            zoom -= 1.0;
        }
        if self.held(KeyCode::KeyE) {
            zoom += 1.0;
        }

        CameraControls {
            yaw,
            pitch,
            zoom,
            mouse_delta: self.mouse_delta,
            scroll: self.scroll,
        }
    }

    pub fn end_frame(&mut self) {
        self.mouse_delta = Vec2::ZERO;
        self.scroll = 0.0;
    }
}
