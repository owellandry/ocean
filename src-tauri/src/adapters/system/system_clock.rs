use std::time::{SystemTime, UNIX_EPOCH};

use crate::application::ports::Clock;

pub struct SystemClock;

impl Clock for SystemClock {
    fn unix_timestamp(&self) -> Result<i64, String> {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_secs() as i64)
            .map_err(|error| format!("el reloj del sistema está antes de UNIX epoch: {error}"))
    }
}
