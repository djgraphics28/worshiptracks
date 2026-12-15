use std::collections::HashSet;
use std::fs::File;
use std::path::PathBuf;

use laravel::console::{Console, command};
use zip::ZipArchive;

use crate::import::{add_stem, create_song, find_sources, known_artists};
use crate::models::{ADMIN, Song, User};

/// Import many songs at once: each subfolder or .zip file becomes a song, its audio files the stems.
///
/// Names like "Way Maker - Sinach (E) 68bpm", "Goodness of God_Bethel_Key=Ab_OGG" or
/// "Echo-Charity Gayle-F major-125" fill in the artist, key and tempo too.
#[command("songs:import")]
pub async fn import_songs(
    /// A folder holding one subfolder or .zip per song, or a single song's .zip.
    path: PathBuf,
    /// Show how each song will be read without importing anything.
    #[arg(long)]
    dry_run: bool,
    console: &mut Console,
) -> laravel::Result<u8> {
    let sources = match find_sources(&path) {
        Ok(sources) => sources,
        Err(error) => {
            console.error(format!("Can't open {}: {error}", path.display()));
            return Ok(1);
        }
    };

    let library = Song::all().await?;
    let existing: HashSet<String> = library.iter().map(|song| song.title.to_lowercase()).collect();
    let artists = known_artists(&library, sources.iter().map(|source| &source.details));

    let leader = User::query().filter(User::role.eq(ADMIN)).first().await?;
    let mut imported = 0;
    let mut preview = Vec::new();

    for (index, source) in sources.iter().enumerate() {
        let details = source.details.resolve(&artists);
        if source.stems.is_empty() {
            console.warn(format!("{}: no audio files, skipped.", source.name));
            continue;
        }
        if existing.contains(&details.title.to_lowercase()) {
            console.warn(format!("{}: already in the library, skipped.", details.title));
            continue;
        }

        if dry_run {
            preview.push([
                source.name.clone(),
                details.title,
                details.artist.unwrap_or_default(),
                details.key.unwrap_or_default(),
                details.bpm.map(|bpm| bpm.to_string()).unwrap_or_default(),
                source
                    .stems
                    .iter()
                    .map(|stem| stem.name.as_str())
                    .collect::<Vec<_>>()
                    .join(", "),
            ]);
            continue;
        }

        let song = create_song(&details, index, leader.as_ref().map(|user| user.id)).await?;

        let mut archive = match &source.archive {
            Some(zip) => Some(ZipArchive::new(File::open(zip)?).map_err(std::io::Error::other)?),
            None => None,
        };
        for (position, stem) in source.stems.iter().enumerate() {
            console.step(format!("{} · {}", details.title, stem.name));
            let bytes = stem.read(archive.as_mut())?;
            add_stem(&song, position, &stem.name, &stem.extension, bytes).await?;
        }

        imported += 1;
        console.success(format!("{} — {} stems", details.title, source.stems.len()));
    }

    if dry_run {
        console.table(["From", "Title", "Artist", "Key", "BPM", "Stems"], preview);
        console.info("Dry run: nothing was imported.");
    } else {
        console.info(format!("Imported {imported} songs. Add sections from Edit song."));
    }
    Ok(0)
}
