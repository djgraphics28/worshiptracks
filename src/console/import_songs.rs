use std::collections::HashSet;
use std::fs::File;
use std::path::PathBuf;

use laravel::console::{Console, command};
use zip::ZipArchive;

use crate::import::{Location, add_stem, apply_exported, create_song, find_sources, known_artists};
use crate::models::{Song, Team};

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
    /// The id of the team to add the songs to; the first team if left out.
    #[arg(long)]
    team: Option<u64>,
    console: &mut Console,
) -> laravel::Result<u8> {
    let sources = match find_sources(&path) {
        Ok(sources) => sources,
        Err(error) => {
            console.error(format!("Can't open {}: {error}", path.display()));
            return Ok(1);
        }
    };

    let team = match team {
        Some(id) => Team::find(id).await?,
        None => Team::query().order_by(Team::id).first().await?,
    };
    let Some(team) = team else {
        console.error("There is no such team. Sign up in the app first, or check the id.");
        return Ok(1);
    };
    let library = Song::query().filter(Song::team_id.eq(team.id)).get().await?;
    let existing: HashSet<String> = library.iter().map(|song| song.title.to_lowercase()).collect();
    let artists = known_artists(&library, sources.iter().map(|source| &source.details));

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

        let song = create_song(team.id, &details, index, Some(team.owner_id)).await?;

        let mut archive = match &source.archive {
            Some(zip) => Some(ZipArchive::new(File::open(zip)?).map_err(std::io::Error::other)?),
            None => None,
        };
        let mut added = Vec::with_capacity(source.stems.len());
        for (position, stem) in source.stems.iter().enumerate() {
            console.step(format!("{} · {}", details.title, stem.name));
            let bytes = stem.read(archive.as_mut())?;
            let track = add_stem(&song, position, &stem.name, &stem.extension, bytes).await?;
            if let Location::Zip(index) = stem.location {
                added.push((index, track));
            }
        }
        if let Some(archive) = archive.as_mut() {
            apply_exported(song.clone(), archive, &added).await?;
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
