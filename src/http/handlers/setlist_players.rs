use laravel::inertia::{self, Page, props};
use serde_json::{Value, json};

use crate::http::handlers::setlists::songs_of;
use crate::models::{Setlist, SongKey, Track};

/// Service mode: the whole setlist in one player, with the parts the band is missing switched on
/// and each song in the key chosen for this service.
pub async fn show(setlist: Setlist) -> laravel::Result<Page> {
    let songs = songs_of(&setlist).await?;
    let ids: Vec<u64> = songs.iter().map(|(song, _)| song.id).collect();
    let mut tracks = Track::for_songs(&ids).await?;
    let mut entries: Vec<Value> = Vec::with_capacity(songs.len());
    for (song, entry) in &songs {
        let stems = tracks.remove(&song.id).unwrap_or_default();
        let keys = SongKey::for_song(song.id).await?;
        entries.push(json!({
            "song": song.summary(&stems),
            "semitones": entry.semitones,
            "tempo": entry.tempo,
            "keys": keys.iter().map(SongKey::summary).collect::<Vec<_>>(),
            "versions": SongKey::versions(&keys, &stems).await?,
            "tracks": stems,
            "notes": song.notes,
        }));
        tracks.insert(song.id, Vec::new());
    }

    Ok(inertia::render(
        "setlists/Play",
        props! {
            setlist => json!({
                "id": setlist.id,
                "title": setlist.title,
                "serviceOn": setlist.service_on,
                "covered": setlist.covered(),
            }),
            songs => entries,
        },
    ))
}
