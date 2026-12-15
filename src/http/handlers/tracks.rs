use laravel::http::UploadedFile;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::storage;
use laravel::validation::invalid;

use crate::models::{INSTRUMENTS, Song, SongKey, Track, default_volume, guess_instrument};

#[laravel::input]
#[validate(authenticated)]
pub struct StemUpload {
    #[validate(required, mimes("audio/*", "video/mp4"), max_kilobytes(307200))]
    file: UploadedFile,
    #[validate(max_length(20))]
    instrument: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StemForm {
    #[validate(required, max_length(80))]
    name: String,
    #[validate(required, max_length(20))]
    instrument: String,
    #[validate(required, min_value(0), max_value(100))]
    volume: u32,
    #[validate(required, min_value(-100), max_value(100))]
    pan: i32,
}

/// Uploads one stem. The page sends a song's stems one by one so each shows its own progress.
pub async fn store(song: Song, Valid(upload): Valid<StemUpload>) -> laravel::Result<Redirect> {
    let file = &upload.file;
    let client_name = file.client_name().to_owned();
    let name = client_name
        .rsplit_once('.')
        .map_or(client_name.as_str(), |(name, _)| name)
        .replace(['_', '-'], " ");
    let instrument = match upload.instrument.as_deref().filter(|key| !key.is_empty()) {
        Some(key) if INSTRUMENTS.contains(&key) => key,
        Some(_) => invalid!(instrument => "Choose an instrument from the list."),
        None => guess_instrument(&client_name),
    };

    SongKey::forget_song(song.id).await?;
    let path = file.store(format!("songs/{}", song.id)).disk("public").await?;
    let url = public_path(&storage::disk("public")?.url(&path).await?);
    let position = Track::query().filter(Track::song_id.eq(song.id)).count().await? as u32;

    create!(Track {
        song_id: song.id,
        name: name.trim().chars().take(80).collect::<String>(),
        instrument: instrument.to_owned(),
        path,
        url,
        mime: file.content_type().map(str::to_owned),
        size: file.size(),
        volume: default_volume(instrument),
        pan: 0i32,
        position,
    })
    .await?;

    Ok(Redirect::back().with("success", format!("Uploaded {}.", name.trim())))
}

pub async fn update(song: Song, mut track: Track, Valid(form): Valid<StemForm>) -> laravel::Result<Redirect> {
    ensure_belongs(&song, &track)?;
    if !INSTRUMENTS.contains(&form.instrument.as_str()) {
        invalid!(instrument => "Choose an instrument from the list.");
    }
    update!(track {
        name: form.name.trim().to_owned(),
        instrument: form.instrument,
        volume: form.volume,
        pan: form.pan,
    })
    .await?;

    Ok(Redirect::back().with("success", "Stem saved."))
}

pub async fn destroy(song: Song, track: Track) -> laravel::Result<Redirect> {
    ensure_belongs(&song, &track)?;
    SongKey::forget_song(song.id).await?;
    storage::disk("public")?.delete(&track.path).await?;
    let name = track.name.clone();
    track.delete().await?;

    Ok(Redirect::back().with("success", format!("Removed {name}.")))
}

fn ensure_belongs(song: &Song, track: &Track) -> laravel::Result<()> {
    if track.song_id != song.id {
        return Err(laravel::abort(404));
    }
    Ok(())
}

/// Keeps stem links relative, so the player works on whatever address the team opens it from...
pub(crate) fn public_path(url: &str) -> String {
    url.find("/storage/")
        .map_or_else(|| url.to_owned(), |start| url[start..].to_owned())
}
