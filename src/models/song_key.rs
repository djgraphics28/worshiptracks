use std::collections::HashMap;

use laravel::model::model;
use laravel::storage;
use laravel::time::Timestamp;
use serde_json::{Value, json};

use super::{SONG_DISK, Track};

/// Rendering a key that's been "preparing" longer than this was cut off by a restart.
const STALE_AFTER_SECONDS: i64 = 20 * 60;

pub const PREPARING: &str = "preparing";
pub const READY: &str = "ready";
pub const FAILED: &str = "failed";

/// Tempos are thousandths of the recorded tempo: 900 is 10% slower. Forms accept 750 to 1250,
/// where Rubber Band still sounds natural.
pub const ORIGINAL_TEMPO: i32 = 1000;

/// A song in another key and/or tempo, with each stem pitch-shifted and stretched ahead of time.
#[model]
pub struct SongKey {
    pub id: u64,
    pub song_id: u64,
    pub semitones: i32,
    pub tempo: i32,
    #[default]
    pub status: String,
    pub error: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// One stem of a [`SongKey`]: the shifted copy of a track.
#[model]
pub struct TrackRender {
    pub id: u64,
    pub track_id: u64,
    pub semitones: i32,
    pub tempo: i32,
    pub path: String,
    pub url: String,
    #[default]
    pub size: u64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl SongKey {
    pub async fn for_song(song_id: u64) -> laravel::Result<Vec<SongKey>> {
        SongKey::query()
            .filter(SongKey::song_id.eq(song_id))
            .order_by(SongKey::tempo)
            .order_by(SongKey::semitones)
            .get()
            .await
    }

    /// The status to show: a render that stopped reporting long ago counts as failed.
    pub fn current_status(&self) -> &str {
        let stale = Timestamp::now().as_second() - self.updated_at.as_second() > STALE_AFTER_SECONDS;
        if self.status == PREPARING && stale {
            FAILED
        } else {
            &self.status
        }
    }

    pub fn is_preparing(&self) -> bool {
        self.current_status() == PREPARING
    }

    pub fn summary(&self) -> Value {
        let status = self.current_status();
        let error = match (status, &self.error) {
            (FAILED, None) => Some("Preparing was interrupted. Try again."),
            (_, error) => error.as_deref(),
        };
        json!({
            "id": self.id,
            "semitones": self.semitones,
            "tempo": self.tempo,
            "status": status,
            "error": error,
        })
    }

    /// Every stem's address in each ready version, keyed by "semitones:tempo" then track id. Click
    /// and guide stems are only rendered when the tempo changes; otherwise they keep their address.
    pub async fn versions(keys: &[SongKey], tracks: &[Track]) -> laravel::Result<Value> {
        let ready: Vec<(i32, i32)> = keys
            .iter()
            .filter(|key| key.current_status() == READY)
            .map(|key| (key.semitones, key.tempo))
            .collect();
        if ready.is_empty() {
            return Ok(json!({}));
        }
        let renders = TrackRender::query()
            .filter(TrackRender::track_id.is_in(tracks.iter().map(|track| track.id).collect::<Vec<_>>()))
            .get()
            .await?;
        let rendered: HashMap<(u64, i32, i32), &str> = renders
            .iter()
            .map(|render| ((render.track_id, render.semitones, render.tempo), render.url.as_str()))
            .collect();

        let versions: serde_json::Map<String, Value> = ready
            .into_iter()
            .map(|(semitones, tempo)| {
                let urls: serde_json::Map<String, Value> = tracks
                    .iter()
                    .map(|track| {
                        let url = rendered
                            .get(&(track.id, semitones, tempo))
                            .copied()
                            .unwrap_or(&track.url);
                        (track.id.to_string(), json!(url))
                    })
                    .collect();
                (format!("{semitones}:{tempo}"), Value::Object(urls))
            })
            .collect();
        Ok(Value::Object(versions))
    }

    /// Deletes a song's prepared keys, for when its stems change and the old renders no longer match.
    pub async fn forget_song(song_id: u64) -> laravel::Result<()> {
        let keys = SongKey::for_song(song_id).await?;
        if keys.is_empty() {
            return Ok(());
        }
        for key in &keys {
            storage::disk(SONG_DISK)?.delete_directory(&key.folder()).await?;
        }
        let track_ids: Vec<u64> = Track::query()
            .filter(Track::song_id.eq(song_id))
            .get()
            .await?
            .into_iter()
            .map(|track| track.id)
            .collect();
        TrackRender::query()
            .filter(TrackRender::track_id.is_in(track_ids))
            .delete()
            .await?;
        SongKey::query().filter(SongKey::song_id.eq(song_id)).delete().await?;
        Ok(())
    }

    /// Where this version's stems are stored on the public disk.
    pub fn folder(&self) -> String {
        let folder = format!("songs/{}/keys/{:+}", self.song_id, self.semitones);
        if self.changes_tempo() {
            format!("{folder}_{}", self.tempo)
        } else {
            folder
        }
    }

    pub fn changes_tempo(&self) -> bool {
        self.tempo != ORIGINAL_TEMPO
    }

    /// Rubber Band's tempo multiple, like "0.9" for 10% slower.
    pub fn tempo_ratio(&self) -> String {
        format!("{}", f64::from(self.tempo) / f64::from(ORIGINAL_TEMPO))
    }
}
