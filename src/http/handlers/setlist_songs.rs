use laravel::model::create;
use laravel::prelude::*;
use laravel::task;

use crate::http::handlers::song_keys::request_key;
use crate::models::{ORIGINAL_TEMPO, Setlist, SetlistSong, Song};
use crate::transpose;

#[laravel::input]
#[validate(authenticated)]
pub struct SongOrder {
    #[validate(max_items(40))]
    songs: Vec<SetlistEntry>,
}

#[laravel::input]
pub struct SetlistEntry {
    id: u64,
    #[validate(min_value(-6), max_value(6))]
    semitones: i32,
    #[validate(min_value(750), max_value(1250))]
    tempo: i32,
}

/// Replaces the setlist's songs with this list, in this order, keys and tempos. A version the song
/// isn't prepared in yet starts preparing right away, so it's ready by the service.
pub async fn update(setlist: Setlist, Valid(form): Valid<SongOrder>) -> laravel::Result<Redirect> {
    let ids: Vec<u64> = form.songs.iter().map(|entry| entry.id).collect();
    let known = Song::query().filter(Song::id.is_in(ids)).get().await?;

    SetlistSong::query()
        .filter(SetlistSong::setlist_id.eq(setlist.id))
        .delete()
        .await?;
    let entries = form
        .songs
        .iter()
        .filter(|entry| known.iter().any(|song| song.id == entry.id));
    for (position, entry) in entries.enumerate() {
        create!(SetlistSong {
            setlist_id: setlist.id,
            song_id: entry.id,
            position: position as u32,
            semitones: entry.semitones,
            tempo: entry.tempo,
        })
        .await?;
        if (entry.semitones != 0 || entry.tempo != ORIGINAL_TEMPO)
            && let Some(key) = request_key(entry.id, entry.semitones, entry.tempo).await?
        {
            task::background(transpose::prepare(key))?;
        }
    }

    Ok(Redirect::back().with("success", "Setlist saved."))
}
