pub trait Clock {
    fn unix_timestamp(&self) -> Result<i64, String>;
}
