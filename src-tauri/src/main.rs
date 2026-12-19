#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod adapters;
mod application;
mod domain;

fn main() {
    adapters::tauri::run();
}
