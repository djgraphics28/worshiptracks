use laravel::inertia::{self, Page, props};
use serde_json::{Value, json};

use crate::http::handlers::setlists::{Item, items_of};
use crate::models::Setlist;

/// A printable running order for the band: each song's key, tempo, sections and notes as played
/// in this service, and the click tracks between them.
pub async fn show(setlist: Setlist) -> laravel::Result<Page> {
    let songs: Vec<Value> = items_of(&setlist)
        .await?
        .iter()
        .map(|item| match item {
            Item::Song(song, entry) => {
                let sections: Vec<&str> = song
                    .sections
                    .as_array()
                    .map(|sections| sections.iter().filter_map(|section| section["name"].as_str()).collect())
                    .unwrap_or_default();
                json!({
                    "id": song.id,
                    "title": song.title,
                    "artist": song.artist,
                    "key": song.key_in(entry.semitones),
                    "bpm": song.bpm_at(entry.tempo),
                    "timeSignature": song.time_signature,
                    "sections": sections,
                    "notes": entry.notes.clone().or_else(|| song.notes.clone()),
                })
            }
            Item::Click(entry, click) => json!({
                "id": entry.id,
                "title": click["title"],
                "artist": match click["bars"].as_u64() {
                    Some(bars) => format!("Click track · {bars} bars"),
                    None => "Click track · until the leader stops it".to_owned(),
                },
                "key": click["key"],
                "bpm": click["bpm"],
                "timeSignature": click["timeSignature"],
                "sections": [],
                "notes": click["notes"],
            }),
        })
        .collect();

    Ok(inertia::render(
        "setlists/Print",
        props! {
            setlist => json!({
                "id": setlist.id,
                "title": setlist.title,
                "serviceOn": setlist.service_on,
                "notes": setlist.notes,
                "covered": setlist.covered(),
            }),
            songs,
        },
    ))
}
