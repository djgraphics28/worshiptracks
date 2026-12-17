use laravel::model::{create, model};
use laravel::time::Timestamp;
use serde_json::{Value, json};

/// Instruments muted and unmuted together from the track list, in every song of a team.
#[model]
pub struct MuteGroup {
    pub id: u64,
    pub team_id: u64,
    pub name: String,
    /// Instrument keys, like `["drums", "bass"]`.
    pub instruments: Value,
    #[default]
    pub position: u32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// The groups a new team starts with: the usual band sections.
pub const STARTING_GROUPS: [(&str, &[&str]); 4] = [
    ("Rhythm", &["drums", "percussion", "bass"]),
    ("Guitars", &["electric", "acoustic"]),
    ("Keys", &["keys", "piano", "synth", "pads", "strings"]),
    ("Vocals", &["vocals", "bgv"]),
];

impl MuteGroup {
    pub async fn of_team(team_id: u64) -> laravel::Result<Vec<MuteGroup>> {
        MuteGroup::query()
            .filter(MuteGroup::team_id.eq(team_id))
            .order_by(MuteGroup::position)
            .get()
            .await
    }

    pub async fn start_for(team_id: u64) -> laravel::Result<()> {
        for (position, (name, instruments)) in STARTING_GROUPS.iter().enumerate() {
            create!(MuteGroup {
                team_id,
                name: *name,
                instruments: json!(instruments),
                position: position as u32,
            })
            .await?;
        }
        Ok(())
    }

    pub fn summary(&self) -> Value {
        json!({ "name": self.name, "instruments": self.instruments })
    }
}
