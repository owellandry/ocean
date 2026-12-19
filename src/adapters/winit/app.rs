use std::sync::Arc;
use std::time::Instant;

use anyhow::Context;
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::Window;

use super::input::Input;
use crate::adapters::wgpu::{Gpu, Renderer};
use crate::application::Game;
use crate::domain::scene;

/// Un frame atascado no debe lanzar la cámara.
const MAX_FRAME_SECONDS: f32 = 0.05;

struct State {
    gpu: Gpu,
    renderer: Renderer,
    game: Game,
    input: Input,
    last_frame: Instant,
}

impl State {
    fn new(event_loop: &ActiveEventLoop) -> anyhow::Result<Self> {
        let window = Arc::new(
            event_loop
                .create_window(
                    Window::default_attributes()
                        .with_title("Ocean")
                        .with_inner_size(LogicalSize::new(1280.0, 720.0)),
                )
                .context("no se pudo crear la ventana")?,
        );

        let gpu = pollster::block_on(Gpu::new(Arc::clone(&window)))?;
        let scene = scene::build_mesh();
        log::info!(
            "mapa: {} triángulos, {} árboles, {} rocas",
            scene.vertices.len() / 3,
            scene.tree_count,
            scene.rock_count
        );
        let renderer = Renderer::new(gpu.device(), gpu.format(), &scene);
        let size = window.inner_size();
        let mut state = Self {
            gpu,
            renderer,
            game: Game::new(),
            input: Input::default(),
            last_frame: Instant::now(),
        };
        state.gpu.resize(size.width, size.height);
        window.request_redraw();
        Ok(state)
    }
}

pub struct App {
    state: Option<State>,
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.state.is_some() {
            return;
        }
        match State::new(event_loop) {
            Ok(state) => self.state = Some(state),
            Err(error) => {
                log::error!("{error:?}");
                event_loop.exit();
            }
        }
    }

    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        _window_id: winit::window::WindowId,
        event: WindowEvent,
    ) {
        let Some(state) = self.state.as_mut() else {
            return;
        };

        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(size) => state.gpu.resize(size.width, size.height),
            WindowEvent::KeyboardInput { event, .. } => {
                let PhysicalKey::Code(code) = event.physical_key else {
                    return;
                };
                if code == KeyCode::Escape && event.state == ElementState::Pressed {
                    event_loop.exit();
                    return;
                }
                if event.repeat {
                    return;
                }
                state.input.set(code, event.state.is_pressed());
            }
            WindowEvent::MouseInput {
                state: button,
                button: mouse,
                ..
            } => {
                if mouse == MouseButton::Left {
                    state.input.set_orbiting(button.is_pressed());
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                state
                    .input
                    .cursor_moved(position.x as f32, position.y as f32);
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let amount = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y,
                    MouseScrollDelta::PixelDelta(offset) => offset.y as f32 / 80.0,
                };
                state.input.add_scroll(amount);
            }
            WindowEvent::RedrawRequested => {
                let now = Instant::now();
                let dt = (now - state.last_frame)
                    .as_secs_f32()
                    .min(MAX_FRAME_SECONDS);
                state.last_frame = now;
                let controls = state.input.camera_controls();
                state.game.update(dt, &controls);
                state.input.end_frame();
                let aspect = state.gpu.aspect();
                let eye = state.game.camera.eye();
                let view_proj = state.game.camera.view_proj(aspect);
                if let Err(error) = state.gpu.render(&state.renderer, view_proj, eye) {
                    log::error!("{error:?}");
                    event_loop.exit();
                }
            }
            _ => {}
        }
    }
}

pub fn run() -> anyhow::Result<()> {
    let event_loop = EventLoop::new()?;
    let mut app = App { state: None };
    event_loop.run_app(&mut app)?;
    Ok(())
}
