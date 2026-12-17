use laravel::model::create;
use laravel::prelude::*;
use laravel::task;
use laravel::validation::invalid;

use crate::http::handlers::song_keys::request_key;
use crate::models::{ClickTrack, ORIGINAL_TEMPO, Setlist, SetlistSong, Song};
use crate::transpose;

#[laravel::input]
#[validate(authenticated)]
pub struct SongOrder {
    #[validate(max_items(40))]
    songs: Vec<SetlistEntry>,
}

/// A song in the key and tempo chosen for the service, or a click track on its own.
#[laravel::input]
pub struct SetlistEntry {
    id: Option<u64>,
    #[validate(min_value(-6), max_value(6))]
    semitones: i32,
    #[validate(min_value(750), max_value(1250))]
    tempo: i32,
    click: Option<ClickTrack>,
}

/// Replaces the setlist's running order with this list, in this order, keys and tempos. A version
/// a song isn't prepared in yet starts preparing right away, so it's ready by the service.
pub async fn update(setlist: Setlist, Valid(form): Valid<SongOrder>) -> laravel::Result<Redirect> {
    for (index, entry) in form.songs.iter().enumerate() {
        if let Some((field, problem)) = entry.click.as_ref().and_then(ClickTrack::problem) {
            invalid!(format!("songs.{index}.click.{field}") => problem);
        }
    }
    let ids: Vec<u64> = form.songs.iter().filter_map(|entry| entry.id).collect();
    let known = Song::query()
        .filter(Song::team_id.eq(setlist.team_id) & Song::id.is_in(ids))
        .get()
        .await?;

    SetlistSong::query()
        .filter(SetlistSong::setlist_id.eq(setlist.id))
        .delete()
        .await?;
    let entries = form
        .songs
        .iter()
        .filter(|entry| entry.click.is_some() || entry.id.is_some_and(|id| known.iter().any(|song| song.id == id)));
    for (position, entry) in entries.enumerate() {
        if let Some(click) = &entry.click {
            create!(SetlistSong {
                setlist_id: setlist.id,
                position: position as u32,
                tempo: ORIGINAL_TEMPO,
                click: click.to_json(),
            })
            .await?;
            continue;
        }
        let Some(song_id) = entry.id else { continue };
        create!(SetlistSong {
            setlist_id: setlist.id,
            song_id,
            position: position as u32,
            semitones: entry.semitones,
            tempo: entry.tempo,
        })
        .await?;
        if (entry.semitones != 0 || entry.tempo != ORIGINAL_TEMPO)
            && let Some(key) = request_key(song_id, entry.semitones, entry.tempo).await?
        {
            task::background(transpose::prepare(key))?;
        }
    }

    Ok(Redirect::back().with("success", "Setlist saved."))
}
