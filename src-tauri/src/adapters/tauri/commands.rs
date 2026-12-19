use serde::Serialize;
use tauri::State;

use crate::adapters::{RustTerrainGenerator, SystemClock};
use crate::application::ports::{TerrainData, TerrainParams};
use crate::application::use_cases;

#[derive(Serialize)]
pub struct TimePayload {
    message: String,
    timestamp: i64,
}

#[tauri::command]
pub fn greet(name: &str) -> String {
    use_cases::greet_user::execute(name)
}

#[tauri::command]
pub fn get_time(clock: State<'_, SystemClock>) -> Result<TimePayload, String> {
    let system_time = use_cases::get_current_time::execute(&*clock)?;
    Ok(TimePayload {
        message: "Hora actual del sistema".to_string(),
        timestamp: system_time.unix_timestamp,
    })
}

#[tauri::command]
pub fn generate_terrain(
    generator: State<'_, RustTerrainGenerator>,
    size: f32,
    grass_count: usize,
    grass_min_width: f32,
    grass_max_width: f32,
    grass_min_height: f32,
    grass_max_height: f32,
    seed: u32,
) -> TerrainData {
    let params = TerrainParams {
        size,
        grass_count,
        grass_min_width,
        grass_max_width,
        grass_min_height,
        grass_max_height,
        seed,
    };
    use_cases::generate_terrain::execute(&*generator, params)
}
