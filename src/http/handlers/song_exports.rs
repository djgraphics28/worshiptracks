use laravel::http::Download;
use laravel::prelude::*;

use crate::export::{SongExport, song_download};
use crate::models::{ORIGINAL_TEMPO, Song};

#[laravel::query]
pub struct ExportVersion {
    #[validate(min_value(-6), max_value(6))]
    semitones: Option<i32>,
    #[validate(min_value(750), max_value(1250))]
    tempo: Option<i32>,
}

/// Downloads the song's stems as a zip that Import songs reads back, in a prepared key and tempo
/// when one is asked for and ready.
pub async fn show(song: Song, Query(version): Query<ExportVersion>) -> laravel::Result<Download> {
    let export = SongExport::load(
        song,
        version.semitones.unwrap_or(0),
        version.tempo.unwrap_or(ORIGINAL_TEMPO),
    )
    .await?;
    Ok(song_download(export))
}
