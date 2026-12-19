use crate::application::ports::Clock;
use crate::domain::SystemTime;

pub fn execute(clock: &impl Clock) -> Result<SystemTime, String> {
    Ok(SystemTime {
        unix_timestamp: clock.unix_timestamp()?,
    })
}
