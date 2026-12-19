use serde::Serialize;
use tauri::State;
use tauri::ipc::Response;

use crate::adapters::{RustTerrainGenerator, SystemClock};
use crate::application::ports::TerrainParams;
use crate::application::use_cases;
use crate::domain::{
    GrassSectorParams, LagoonTerrainParams, conform_grass_sectors, pack_grass_sectors,
};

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

#[tauri::command(async)]
pub fn generate_terrain(generator: State<'_, RustTerrainGenerator>, seed: u32) -> Response {
    let data = use_cases::generate_terrain::execute(&*generator, TerrainParams { seed });
    let mut bytes = Vec::with_capacity(data.dirt_mask.len() + data.patch_mask.len());
    bytes.extend(data.dirt_mask);
    bytes.extend(data.patch_mask);
    Response::new(bytes)
}

#[tauri::command(async)]
pub fn generate_grass_sectors(
    generator: State<'_, RustTerrainGenerator>,
    map_size: f32,
    spacing: f32,
    hex_side: f32,
    rings: u32,
    origin_x: f32,
    origin_z: f32,
    min_width: f32,
    max_width: f32,
    min_height: f32,
    max_height: f32,
    lagoon_center_x: f32,
    lagoon_center_z: f32,
    lagoon_radius_x: f32,
    lagoon_radius_z: f32,
    lagoon_depth: f32,
    min_grass_ground_y: f32,
    seed: u32,
) -> Result<Response, String> {
    let params = GrassSectorParams {
        map_size,
        spacing,
        hex_side,
        rings,
        origin_x,
        origin_z,
        min_width,
        max_width,
        min_height,
        max_height,
        seed,
    };
    validate_grass_sectors(&params)?;
    let lagoon = LagoonTerrainParams {
        center_x: lagoon_center_x,
        center_z: lagoon_center_z,
        radius_x: lagoon_radius_x,
        radius_z: lagoon_radius_z,
        depth: lagoon_depth,
        grass_min_ground_y: min_grass_ground_y,
    };
    if !lagoon.is_valid() {
        return Err("La configuración del terreno de la laguna no es válida.".into());
    }
    let mut sectors = use_cases::generate_grass_sectors::execute(&*generator, params);
    conform_grass_sectors(&mut sectors, lagoon);
    Ok(Response::new(pack_grass_sectors(&sectors)))
}

fn validate_grass_sectors(params: &GrassSectorParams) -> Result<(), String> {
    if !positive(params.map_size) {
        return Err("El tamaño del mapa tiene que ser mayor que cero.".into());
    }
    if !positive(params.spacing) {
        return Err("El paso de la retícula tiene que ser mayor que cero.".into());
    }
    if !positive(params.hex_side) {
        return Err("El lado del hexágono tiene que ser mayor que cero.".into());
    }
    if params.rings > 8 {
        return Err("El radio activo no puede pasar de 8 anillos.".into());
    }
    if !params.min_width.is_finite()
        || !params.max_width.is_finite()
        || params.min_width > params.max_width
    {
        return Err("El ancho del pasto tiene que ser un rango finito.".into());
    }
    if !params.min_height.is_finite()
        || !params.max_height.is_finite()
        || params.min_height > params.max_height
    {
        return Err("El alto del pasto tiene que ser un rango finito.".into());
    }
    if !params.origin_x.is_finite() || !params.origin_z.is_finite() {
        return Err("El origen del pasto tiene que ser finito.".into());
    }
    Ok(())
}

fn positive(value: f32) -> bool {
    value.is_finite() && value > 0.0
}
