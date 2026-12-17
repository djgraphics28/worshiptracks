use laravel::http::Download;

use crate::export::{SongExport, safe_file_name, songs_download};
use crate::http::handlers::setlists::{Item, items_of};
use crate::models::{Setlist, describe_click};

/// Downloads a setlist's songs, each in the key and tempo chosen for the service when that version
/// is prepared, with the running order in a text file. Click tracks are made by the app as they
/// play, so the running order lists their settings.
pub async fn show(setlist: Setlist) -> laravel::Result<Download> {
    let mut lines = vec![format!("{} · {}", setlist.title, setlist.service_on), String::new()];
    let mut exports = Vec::new();
    for (position, item) in items_of(&setlist).await?.into_iter().enumerate() {
        let (song, entry) = match item {
            Item::Song(song, entry) => (*song, entry),
            Item::Click(_, click) => {
                lines.push(format!(
                    "{}. {} — click track: {}",
                    position + 1,
                    click["title"].as_str().unwrap_or("Click"),
                    describe_click(&click)
                ));
                if let Some(notes) = click["notes"].as_str() {
                    lines.push(format!("   {notes}"));
                }
                continue;
            }
        };
        let export = SongExport::load(song, entry.semitones, entry.tempo).await?;
        let details: Vec<String> = [
            export.song.artist.clone(),
            export.key().map(|key| format!("Key {key}")),
            export.bpm().map(|bpm| format!("{bpm} BPM")),
        ]
        .into_iter()
        .flatten()
        .collect();
        lines.push(format!(
            "{}. {} — {}",
            position + 1,
            export.song.title,
            details.join(" · ")
        ));
        if !export.is_version(entry.semitones, entry.tempo) {
            lines.push("   As recorded: the key or tempo chosen for this service hasn't been prepared yet.".to_owned());
        }
        if let Some(notes) = entry.notes.as_deref().filter(|notes| !notes.trim().is_empty()) {
            lines.push(format!("   {}", notes.trim()));
        }
        exports.push(export);
    }
    let covered = setlist.covered();
    if !covered.is_empty() {
        lines.push(String::new());
        lines.push(format!("Tracks cover: {}", covered.join(", ")));
    }
    lines.push(String::new());
    lines.push("To add these songs to another Worship Tracks library, unzip this file and use".to_owned());
    lines.push("Import songs → Choose a folder.".to_owned());

    let name = format!("{} {}.zip", safe_file_name(&setlist.title), setlist.service_on);
    Ok(songs_download(
        name,
        Some(("Setlist.txt".to_owned(), lines.join("\r\n") + "\r\n")),
        exports,
    ))
}
