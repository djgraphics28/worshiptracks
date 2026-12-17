use std::collections::HashMap;

use laravel::model::model;
use laravel::time::Timestamp;
use serde_json::{Value, json};

/// A split waiting this long for Demucs was cut off by a restart. Splits queue one at a time, so
/// this allows for a few songs ahead of it.
const STALE_AFTER_SECONDS: i64 = 45 * 60;

pub const SPLITTING: &str = "splitting";
pub const SPLIT: &str = "split";
pub const SPLIT_FAILED: &str = "failed";

/// A song made from a finished recording, split into stems by Demucs.
#[model]
pub struct SongSplit {
    pub id: u64,
    pub song_id: u64,
    /// The uploaded recording on the public disk, removed once the split succeeds.
    pub source: String,
    #[default]
    pub add_click: bool,
    #[default]
    pub status: String,
    pub error: Option<String>,
    /// Something worth knowing about a split that worked, like why there is no click.
    pub note: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl SongSplit {
    pub async fn for_song(song_id: u64) -> laravel::Result<Option<SongSplit>> {
        SongSplit::query().filter(SongSplit::song_id.eq(song_id)).first().await
    }

    /// The splits of these songs that are still running or failed, by song.
    pub async fn unfinished(song_ids: &[u64]) -> laravel::Result<HashMap<u64, SongSplit>> {
        Ok(SongSplit::query()
            .filter(SongSplit::song_id.is_in(song_ids.to_vec()))
            .filter(SongSplit::status.ne(SPLIT))
            .get()
            .await?
            .into_iter()
            .map(|split| (split.song_id, split))
            .collect())
    }

    pub fn current_status(&self) -> &str {
        let stale = Timestamp::now().as_second() - self.updated_at.as_second() > STALE_AFTER_SECONDS;
        if self.status == SPLITTING && stale {
            SPLIT_FAILED
        } else {
            &self.status
        }
    }

    pub fn is_splitting(&self) -> bool {
        self.current_status() == SPLITTING
    }

    pub fn summary(&self) -> Value {
        let status = self.current_status();
        let error = match (status, &self.error) {
            (SPLIT_FAILED, None) => Some("Splitting was interrupted. Try again."),
            (_, error) => error.as_deref(),
        };
        json!({ "status": status, "error": error, "note": self.note })
    }
}
