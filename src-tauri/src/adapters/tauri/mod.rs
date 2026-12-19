mod commands;

use super::SystemClock;

pub fn run() {
    tauri::Builder::default()
        .manage(SystemClock)
        .invoke_handler(tauri::generate_handler![
            commands::greet,
            commands::get_time
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicación Tauri");
}
