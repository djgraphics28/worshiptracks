use laravel::http::Download;
use laravel::time::Timestamp;

use crate::export::{SongExport, songs_download};
use crate::models::{Membership, ORIGINAL_TEMPO, Song};

/// Downloads the whole library: one zip holding each song's zip, as recorded.
pub async fn show(membership: Membership) -> laravel::Result<Download> {
    let mut exports = Vec::new();
    let songs = Song::query()
        .filter(Song::team_id.eq(membership.team.id))
        .order_by(Song::title)
        .get()
        .await?;
    for song in songs {
        exports.push(SongExport::load(song, 0, ORIGINAL_TEMPO).await?);
    }
    let today = Timestamp::now().to_string();
    let name = format!(
        "{} library {}.zip",
        membership.team.name.replace(['/', '\\', ':'], " "),
        &today[..10]
    );
    let readme = (
        "Read me.txt".to_owned(),
        format!(
            "{} library backup, {} songs.\r\n\r\nTo restore it, unzip this file, then in the Song Library choose\r\nImport songs → Choose a folder, and pick the unzipped folder.\r\nMarkers, notes, chord charts and each song's mix come back with the stems.\r\n",
            membership.team.name,
            exports.len()
        ),
    );
    Ok(songs_download(name, Some(readme), exports))
}
