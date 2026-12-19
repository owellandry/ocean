#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use tauri::command;

#[derive(Clone, Serialize)]
struct Payload {
    message: String,
    timestamp: i64,
}

#[command]
fn greet(name: String) -> String {
    format!("Hola, {}! Bienvenido a Ocean (Rust + Tauri + React).", name)
}

#[command]
fn get_time() -> Payload {
    Payload {
        message: "Hora actual del sistema".to_string(),
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64,
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![greet, get_time])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicación Tauri");
}
