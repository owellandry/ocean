mod commands;

use super::{RustTerrainGenerator, SystemClock};

pub fn run() {
    tauri::Builder::default()
        .manage(SystemClock)
        .manage(RustTerrainGenerator::new())
        .invoke_handler(tauri::generate_handler![
            commands::greet,
            commands::get_time,
            commands::generate_terrain,
            commands::generate_grass_sectors
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicación Tauri");
}
