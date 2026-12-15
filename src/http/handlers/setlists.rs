use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::civil::Date;
use serde_json::{Value, json};

use crate::http::handlers::songs::blank_to_none;
use crate::models::{INSTRUMENTS, Setlist, SetlistSong, Song, Track, User};

#[laravel::input]
#[validate(authenticated)]
pub struct NewSetlist {
    #[validate(required, max_length(150))]
    title: String,
    #[validate(required)]
    service_on: Date,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SetlistForm {
    #[validate(required, max_length(150))]
    title: String,
    #[validate(required)]
    service_on: Date,
    #[validate(max_length(5000))]
    notes: Option<String>,
    #[validate(max_items(20))]
    covered_instruments: Vec<String>,
}

pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let setlists = Setlist::query()
        .order_by(Setlist::service_on.desc())
        .order_by(Setlist::id.desc())
        .limit(200)
        .get()
        .await?;
    let mut rows = Vec::with_capacity(setlists.len());
    for setlist in &setlists {
        let songs = songs_of(setlist).await?;
        rows.push(json!({
            "id": setlist.id,
            "title": setlist.title,
            "serviceOn": setlist.service_on,
            "covered": setlist.covered(),
            "songs": songs
                .iter()
                .map(|(song, entry)| {
                    json!({
                        "title": song.title,
                        "key": song.key_in(entry.semitones),
                        "bpm": song.bpm_at(entry.tempo),
                        "color": song.color,
                    })
                })
                .collect::<Vec<_>>(),
        }));
    }

    Ok(inertia::render(
        "setlists/Index",
        props! {
            setlists => rows,
            today => laravel::time::today(),
            canManage => user.is_admin(),
        },
    ))
}

pub async fn show(Authenticated(user): Authenticated<User>, setlist: Setlist) -> laravel::Result<Page> {
    let songs = songs_of(&setlist).await?;
    let library = Song::query().order_by(Song::title).get().await?;
    let ids: Vec<u64> = library.iter().map(|song| song.id).collect();
    let mut tracks = Track::for_songs(&ids).await?;
    let library: Vec<Value> = library
        .iter()
        .map(|song| song.summary(&tracks.remove(&song.id).unwrap_or_default()))
        .collect();
    let chosen: Vec<Value> = songs
        .iter()
        .map(|(song, entry)| json!({ "id": song.id, "semitones": entry.semitones, "tempo": entry.tempo }))
        .collect();

    Ok(inertia::render(
        "setlists/Show",
        props! {
            setlist => json!({
                "id": setlist.id,
                "title": setlist.title,
                "serviceOn": setlist.service_on,
                "notes": setlist.notes,
                "covered": setlist.covered(),
            }),
            entries => chosen,
            library,
            instruments => INSTRUMENTS,
            canManage => user.is_admin(),
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(form): Valid<NewSetlist>,
) -> laravel::Result<Redirect> {
    let setlist = create!(Setlist {
        title: form.title.trim().to_owned(),
        service_on: form.service_on,
        covered_instruments: json!([]),
        created_by: user.id,
    })
    .await?;

    Ok(Redirect::to(format!("/setlists/{}", setlist.id))
        .with("success", "Setlist created. Add the songs for this service."))
}

pub async fn update(mut setlist: Setlist, Valid(form): Valid<SetlistForm>) -> laravel::Result<Redirect> {
    let covered: Vec<String> = INSTRUMENTS
        .iter()
        .filter(|key| form.covered_instruments.iter().any(|chosen| chosen == *key))
        .map(|key| (*key).to_owned())
        .collect();
    update!(setlist {
        title: form.title.trim().to_owned(),
        service_on: form.service_on,
        notes: blank_to_none(form.notes),
        covered_instruments: json!(covered),
    })
    .await?;

    Ok(Redirect::back().with("success", "Setlist saved."))
}

pub async fn destroy(setlist: Setlist) -> laravel::Result<Redirect> {
    let title = setlist.title.clone();
    setlist.delete().await?;

    Ok(Redirect::to("/setlists").with("success", format!("“{title}” was deleted.")))
}

/// The setlist's songs in the order they'll be played, each with its entry (key and tempo).
pub(crate) async fn songs_of(setlist: &Setlist) -> laravel::Result<Vec<(Song, SetlistSong)>> {
    let entries: Vec<SetlistSong> = SetlistSong::query()
        .filter(SetlistSong::setlist_id.eq(setlist.id))
        .order_by(SetlistSong::position)
        .order_by(SetlistSong::id)
        .get()
        .await?;
    let ids: Vec<u64> = entries.iter().map(|entry| entry.song_id).collect();
    let songs = Song::query().filter(Song::id.is_in(ids.clone())).get().await?;

    Ok(entries
        .iter()
        .filter_map(|entry| {
            let song = songs.iter().find(|song| song.id == entry.song_id)?;
            Some((song.clone(), entry.clone()))
        })
        .collect())
}
