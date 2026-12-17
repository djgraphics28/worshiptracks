use laravel::http::UploadedFile;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::task;
use laravel::validation::invalid;
use serde_json::{Value, json};

use crate::http::handlers::songs::blank_to_none;
use crate::import::{SongDetails, create_song};
use crate::models::{Membership, SONG_DISK, SPLITTING, Song, SongSplit};
use crate::separate::{self, Demucs, SPLIT_ON_THE_MAC};

#[laravel::input]
#[validate(authenticated)]
pub struct SplitUpload {
    #[validate(required, max_length(120))]
    title: String,
    #[validate(max_length(120))]
    artist: Option<String>,
    #[validate(max_length(12))]
    key: Option<String>,
    #[validate(min_value(20), max_value(300))]
    bpm: Option<u32>,
    #[validate(
        required,
        extensions("mp3", "m4a", "aac", "wav", "flac", "ogg", "aif", "aiff"),
        max_kilobytes(307200)
    )]
    recording: UploadedFile,
    #[serde(default)]
    add_click: bool,
}

/// Adds a song from one finished recording and starts splitting it into stems in the background.
/// A server without Demucs adds nothing, rather than a song whose split can only fail.
pub async fn store(
    membership: Membership,
    demucs: Inject<Demucs>,
    Valid(form): Valid<SplitUpload>,
) -> laravel::Result<Json<Value>> {
    if !demucs.installed {
        invalid!(recording => SPLIT_ON_THE_MAC);
    }

    let details = SongDetails {
        title: form.title.trim().to_owned(),
        artist: blank_to_none(form.artist),
        key: blank_to_none(form.key),
        bpm: form.bpm,
    };
    let team = membership.team.id;
    let color = Song::query().filter(Song::team_id.eq(team)).count().await? as usize;
    let song = create_song(team, &details, color, Some(membership.user.id)).await?;

    let extension = form
        .recording
        .client_name()
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_lowercase())
        .unwrap_or_default();
    let source = form
        .recording
        .store_as(format!("songs/{}", song.id), format!("recording.{extension}"))
        .disk(SONG_DISK)
        .await?;
    let split = create!(SongSplit {
        song_id: song.id,
        source,
        add_click: form.add_click,
        status: SPLITTING
    })
    .await?;
    task::background(separate::split(split))?;

    Ok(Json(json!({ "id": song.id })))
}

/// Tries a failed split again, from the recording that was kept.
pub async fn update(song: Song, demucs: Inject<Demucs>) -> laravel::Result<Redirect> {
    let Some(mut split) = SongSplit::for_song(song.id).await? else {
        return Err(laravel::abort(404));
    };
    if split.current_status() != crate::models::SPLIT_FAILED {
        return Ok(Redirect::back());
    }
    if !demucs.installed {
        return Ok(Redirect::back().with("error", SPLIT_ON_THE_MAC));
    }
    update!(split {
        status: SPLITTING,
        error: None::<String>
    })
    .await?;
    task::background(separate::split(split))?;
    Ok(Redirect::back().with("success", "Splitting it again."))
}
