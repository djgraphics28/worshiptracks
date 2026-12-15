use std::fs::File;

use laravel::http::UploadedFile;
use laravel::prelude::*;
use laravel::validation::invalid;
use serde_json::{Value, json};
use zip::ZipArchive;

use crate::http::handlers::songs::blank_to_none;
use crate::import::{SongDetails, add_stem, create_song, read_zip_entry, zip_stems};
use crate::models::{Song, User};

#[laravel::input]
#[validate(authenticated)]
pub struct SongImport {
    #[validate(required, max_length(120))]
    title: String,
    #[validate(max_length(120))]
    artist: Option<String>,
    #[validate(max_length(12))]
    key: Option<String>,
    #[validate(min_value(20), max_value(300))]
    bpm: Option<u32>,
    #[validate(extensions("zip"), max_kilobytes(1024000))]
    zip: Option<UploadedFile>,
}

/// Adds one imported song. A zip brings its stems along; a folder's stems are uploaded one by one
/// afterwards, so each shows its own progress.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(form): Valid<SongImport>,
) -> laravel::Result<Json<Value>> {
    let stems = match &form.zip {
        Some(zip) => {
            let stems = zip_stems(zip.path()).map_err(|_| laravel::abort(422))?;
            if stems.is_empty() {
                invalid!(zip => "This zip has no audio files in it.");
            }
            stems
        }
        None => Vec::new(),
    };

    let details = SongDetails {
        title: form.title.trim().to_owned(),
        artist: blank_to_none(form.artist),
        key: blank_to_none(form.key),
        bpm: form.bpm,
    };
    let color = Song::query().count().await? as usize;
    let song = create_song(&details, color, Some(user.id)).await?;

    if let Some(zip) = &form.zip {
        let mut archive = ZipArchive::new(File::open(zip.path())?).map_err(std::io::Error::other)?;
        for (position, stem) in stems.iter().enumerate() {
            let bytes = read_zip_entry(&mut archive, stem.location)?;
            add_stem(&song, position, &stem.name, &stem.extension, bytes).await?;
        }
    }

    Ok(Json(
        json!({ "id": song.id, "title": song.title, "stems": stems.len() }),
    ))
}
