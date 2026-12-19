mod adapters;
mod application;
mod domain;

fn main() -> anyhow::Result<()> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    adapters::winit::run()
}
