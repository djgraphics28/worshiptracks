use laravel::http::UploadedFile;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::storage;
use laravel::validation::invalid;

use crate::aac;
use crate::import::slug;
use crate::models::{INSTRUMENTS, SONG_DISK, Song, SongKey, Track, audio_url, default_volume};

#[laravel::input]
#[validate(authenticated)]
pub struct Recording {
    /// The take, as long as the song, so it lines up with the other stems from the start.
    #[validate(required, extensions("wav"), max_kilobytes(1024000))]
    audio: UploadedFile,
    #[validate(required, max_length(80))]
    name: String,
    #[validate(required, max_length(20))]
    instrument: String,
    /// A stem this take replaces, when a part was recorded again.
    track: Option<u64>,
}

/// Keeps a take recorded in the player: as a new stem, or in place of one it was recorded over.
pub async fn store(song: Song, Valid(form): Valid<Recording>) -> laravel::Result<Redirect> {
    let name = form.name.trim().to_owned();
    if !INSTRUMENTS.contains(&form.instrument.as_str()) {
        invalid!(instrument => "Choose an instrument from the list.");
    }
    let replacing = match form.track {
        Some(id) => match Track::query()
            .filter(Track::id.eq(id))
            .filter(Track::song_id.eq(song.id))
            .first()
            .await?
        {
            Some(track) => Some(track),
            None => invalid!(track => "That stem is no longer in this song."),
        },
        None => None,
    };

    let bytes = aac::encode(form.audio.path(), 256_000).await?;
    let disk = storage::disk(SONG_DISK)?;
    let path = format!(
        "songs/{}/recorded-{}-{}.m4a",
        song.id,
        slug(&name),
        laravel::time::Timestamp::now().as_millisecond()
    );
    let size = bytes.len() as u64;
    disk.put(&path, bytes).await?;
    let url = audio_url(&path);
    SongKey::forget_song(song.id).await?;

    match replacing {
        Some(mut track) => {
            let old = track.path.clone();
            update!(track {
                path,
                url,
                size,
                mime: Some("audio/mp4".to_owned()),
            })
            .await?;
            disk.delete(&old).await?;
            Ok(Redirect::back().with("success", format!("Saved the new take of {}.", track.name)))
        }
        None => {
            let position = Track::query().filter(Track::song_id.eq(song.id)).count().await? as u32;
            create!(Track {
                song_id: song.id,
                name: name.chars().take(80).collect::<String>(),
                instrument: form.instrument.clone(),
                path,
                url,
                mime: "audio/mp4",
                size,
                volume: default_volume(&form.instrument),
                pan: 0i32,
                position,
            })
            .await?;
            Ok(Redirect::back().with("success", format!("Added {name}.")))
        }
    }
}
