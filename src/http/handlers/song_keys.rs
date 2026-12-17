use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::storage;
use laravel::task;

use crate::models::{ORIGINAL_TEMPO, PREPARING, READY, SONG_DISK, Song, SongKey, TrackRender};
use crate::transpose;

#[laravel::input]
#[validate(authenticated)]
pub struct KeyForm {
    #[validate(required, min_value(-6), max_value(6))]
    semitones: i32,
    #[validate(required, min_value(750), max_value(1250))]
    tempo: i32,
}

/// Starts preparing the song in another key or tempo. Stems are rendered in the background, so
/// the page returns at once and shows the version as "preparing" until it's ready.
pub async fn store(song: Song, Valid(form): Valid<KeyForm>) -> laravel::Result<Redirect> {
    if form.semitones == 0 && form.tempo == ORIGINAL_TEMPO {
        return Ok(Redirect::back());
    }
    if let Some(key) = request_key(song.id, form.semitones, form.tempo).await? {
        task::background(transpose::prepare(key))?;
    }
    Ok(Redirect::back().with("success", "Preparing it now. It takes about a minute."))
}

/// Removes a prepared key and its stems.
pub async fn destroy(song: Song, song_key: SongKey) -> laravel::Result<Redirect> {
    if song_key.song_id != song.id {
        return Err(laravel::abort(404));
    }
    if song_key.is_preparing() {
        return Ok(Redirect::back().with("error", "Wait until the key has finished preparing."));
    }
    storage::disk(SONG_DISK)?.delete_directory(&song_key.folder()).await?;
    let track_ids: Vec<u64> = song.stems().await?.into_iter().map(|track| track.id).collect();
    TrackRender::query()
        .filter(TrackRender::track_id.is_in(track_ids))
        .filter(TrackRender::semitones.eq(song_key.semitones))
        .filter(TrackRender::tempo.eq(song_key.tempo))
        .delete()
        .await?;
    song_key.delete().await?;
    Ok(Redirect::back().with("success", "Removed."))
}

/// Records that the song is wanted in this key and tempo and returns it when it still has to be
/// prepared: a version that's ready or already preparing is left alone.
pub(crate) async fn request_key(song_id: u64, semitones: i32, tempo: i32) -> laravel::Result<Option<SongKey>> {
    let existing = SongKey::query()
        .filter(SongKey::song_id.eq(song_id))
        .filter(SongKey::semitones.eq(semitones))
        .filter(SongKey::tempo.eq(tempo))
        .first()
        .await?;
    match existing {
        Some(key) if key.current_status() == READY || key.is_preparing() => Ok(None),
        Some(mut key) => {
            update!(key {
                status: PREPARING,
                error: None::<String>
            })
            .await?;
            Ok(Some(key))
        }
        None => Ok(Some(
            create!(SongKey {
                song_id,
                semitones,
                tempo,
                status: PREPARING
            })
            .await?,
        )),
    }
}
