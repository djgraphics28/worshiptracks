use std::fs::File;
use std::path::Path;

use laravel::http::UploadedFile;
use laravel::prelude::*;
use laravel::validation::invalid;
use serde_json::{Value, json};
use zip::ZipArchive;

use crate::http::handlers::songs::blank_to_none;
use crate::import::{SongDetails, add_stem, apply_exported, create_song, read_zip_entry, zip_stems};
use crate::models::{Membership, Song};

/// Stems unpacked from a zip at once, each on its own core; more would hold too much audio in memory.
const UNPACK_AT_ONCE: usize = 4;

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
    #[validate(extensions("zip"), max_kilobytes(3072000))]
    zip: Option<UploadedFile>,
}

/// Adds one imported song. A zip brings its stems along; a folder's stems are uploaded one by one
/// afterwards, so each shows its own progress.
pub async fn store(membership: Membership, Valid(form): Valid<SongImport>) -> laravel::Result<Json<Value>> {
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
    let team = membership.team.id;
    let color = Song::query().filter(Song::team_id.eq(team)).count().await? as usize;
    let song = create_song(team, &details, color, Some(membership.user.id)).await?;

    if let Some(zip) = &form.zip {
        let mut added = Vec::with_capacity(stems.len());
        for (batch, chunk) in stems.chunks(UNPACK_AT_ONCE).enumerate() {
            let unpacked = unpack(zip.path(), chunk.iter().map(|stem| stem.location)).await?;
            for (offset, (stem, bytes)) in chunk.iter().zip(unpacked).enumerate() {
                let position = batch * UNPACK_AT_ONCE + offset;
                added.push((
                    stem.location,
                    add_stem(&song, position, &stem.name, &stem.extension, bytes).await?,
                ));
            }
        }
        let mut archive = ZipArchive::new(File::open(zip.path())?).map_err(std::io::Error::other)?;
        apply_exported(song.clone(), &mut archive, &added).await?;
    }

    Ok(Json(
        json!({ "id": song.id, "title": song.title, "stems": stems.len() }),
    ))
}

/// Reads the zip entries at `locations` side by side, in the order given.
async fn unpack(zip: &Path, locations: impl Iterator<Item = usize>) -> std::io::Result<Vec<Vec<u8>>> {
    let reads: Vec<_> = locations
        .map(|location| {
            let zip = zip.to_owned();
            laravel::task::spawn_blocking(move || {
                let mut archive = ZipArchive::new(File::open(zip)?).map_err(std::io::Error::other)?;
                read_zip_entry(&mut archive, location)
            })
        })
        .collect();
    let mut unpacked = Vec::with_capacity(reads.len());
    for read in reads {
        unpacked.push(read.await.map_err(std::io::Error::other)??);
    }
    Ok(unpacked)
}
