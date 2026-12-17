use laravel::inertia::{self, Page, props};
use serde_json::{Value, json};

use crate::http::handlers::setlists::{Item, items_of};
use crate::models::{Setlist, SongKey, Track, lan_address};

/// Service mode: the whole setlist in one player, with the parts the band is missing switched on,
/// each song in the key chosen for this service, and the click tracks that stand on their own.
pub async fn show(setlist: Setlist) -> laravel::Result<Page> {
    let items = items_of(&setlist).await?;
    let ids: Vec<u64> = items
        .iter()
        .filter_map(|item| match item {
            Item::Song(song, _) => Some(song.id),
            Item::Click(..) => None,
        })
        .collect();
    let mut tracks = Track::for_songs(&ids).await?;
    let mut entries: Vec<Value> = Vec::with_capacity(items.len());
    for item in &items {
        let (song, entry) = match item {
            Item::Song(song, entry) => (song, entry),
            Item::Click(entry, click) => {
                entries.push(json!({ "kind": "click", "entryId": entry.id, "click": click }));
                continue;
            }
        };
        let stems = tracks.remove(&song.id).unwrap_or_default();
        let keys = SongKey::for_song(song.id).await?;
        entries.push(json!({
            "kind": "song",
            "entryId": entry.id,
            "song": song.summary(&stems),
            "semitones": entry.semitones,
            "tempo": entry.tempo,
            "keys": keys.iter().map(SongKey::summary).collect::<Vec<_>>(),
            "versions": SongKey::versions(&keys, &stems).await?,
            "tracks": stems,
            "notes": song.notes,
            "chart": song.chart_summary(),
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
            items => entries,
            lanAddress => lan_address(),
        },
    ))
}
