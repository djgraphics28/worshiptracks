use laravel::model::model;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use serde_json::Value;

/// The songs for one service, and which parts the tracks cover because a player is away.
#[model]
pub struct Setlist {
    pub id: u64,
    pub title: String,
    pub service_on: Date,
    pub covered_instruments: Value,
    pub notes: Option<String>,
    pub created_by: Option<u64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct SetlistSong {
    pub id: u64,
    pub setlist_id: u64,
    pub song_id: u64,
    #[default]
    pub position: u32,
    pub notes: Option<String>,
    #[default]
    pub semitones: i32,
    pub tempo: i32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Setlist {
    pub fn covered(&self) -> Vec<String> {
        serde_json::from_value(self.covered_instruments.clone()).unwrap_or_default()
    }
}
