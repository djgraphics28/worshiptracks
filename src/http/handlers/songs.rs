use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::storage;
use serde_json::{Value, json};

use crate::models::{INSTRUMENTS, SONG_COLORS, Song, SongKey, Track, User};

#[laravel::query]
pub struct SongSearch {
    q: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SongForm {
    #[validate(required, max_length(150))]
    title: String,
    #[validate(max_length(150))]
    artist: Option<String>,
    #[validate(max_length(8))]
    song_key: Option<String>,
    #[validate(min_value(20), max_value(300))]
    bpm: Option<u32>,
    #[validate(max_length(8))]
    time_signature: Option<String>,
    #[validate(max_length(20))]
    color: Option<String>,
    #[validate(max_length(5000))]
    notes: Option<String>,
}

pub async fn index(user: Authenticated<User>, Query(search): Query<SongSearch>) -> laravel::Result<Page> {
    let mut query = Song::query().order_by(Song::title);
    if let Some(term) = search.q.as_deref().map(str::trim).filter(|term| !term.is_empty()) {
        let like = format!("%{term}%");
        query = query.filter(Song::title.like(like.clone()) | Song::artist.like(like));
    }
    let songs = query.get().await?;
    let ids: Vec<u64> = songs.iter().map(|song| song.id).collect();
    let mut tracks = Track::for_songs(&ids).await?;
    let rows: Vec<Value> = songs
        .iter()
        .map(|song| song.summary(&tracks.remove(&song.id).unwrap_or_default()))
        .collect();

    Ok(inertia::render(
        "songs/Index",
        props! {
            songs => rows,
            search => search.q,
            colors => SONG_COLORS,
            canManage => user.0.is_admin(),
        },
    ))
}

pub async fn show(Authenticated(user): Authenticated<User>, song: Song) -> laravel::Result<Page> {
    let tracks = song.stems().await?;
    let keys = SongKey::for_song(song.id).await?;

    Ok(inertia::render(
        "songs/Show",
        props! {
            song => song.summary(&tracks),
            keys => keys.iter().map(SongKey::summary).collect::<Vec<_>>(),
            versions => SongKey::versions(&keys, &tracks).await?,
            tracks,
            notes => song.notes,
            canManage => user.is_admin(),
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(form): Valid<SongForm>,
) -> laravel::Result<Redirect> {
    let song = create!(Song {
        title: form.title.trim().to_owned(),
        artist: blank_to_none(form.artist),
        song_key: blank_to_none(form.song_key),
        bpm: form.bpm,
        time_signature: form.time_signature.unwrap_or_else(|| "4/4".to_owned()),
        color: color_or_default(form.color),
        sections: json!([]),
        notes: blank_to_none(form.notes),
        created_by: user.id,
    })
    .await?;

    Ok(Redirect::to(format!("/songs/{}/edit", song.id)).with("success", "Song added. Now upload its stems."))
}

pub async fn edit(song: Song) -> laravel::Result<Page> {
    let tracks = song.stems().await?;

    Ok(inertia::render(
        "songs/Edit",
        props! {
            song => song.summary(&tracks),
            notes => song.notes,
            tracks,
            instruments => INSTRUMENTS,
            colors => SONG_COLORS,
        },
    ))
}

pub async fn update(mut song: Song, Valid(form): Valid<SongForm>) -> laravel::Result<Redirect> {
    update!(song {
        title: form.title.trim().to_owned(),
        artist: blank_to_none(form.artist),
        song_key: blank_to_none(form.song_key),
        bpm: form.bpm,
        time_signature: form.time_signature.unwrap_or_else(|| "4/4".to_owned()),
        color: color_or_default(form.color),
        notes: blank_to_none(form.notes),
    })
    .await?;

    Ok(Redirect::back().with("success", "Song saved."))
}

pub async fn destroy(song: Song) -> laravel::Result<Redirect> {
    SongKey::forget_song(song.id).await?;
    storage::disk("public")?
        .delete_directory(&format!("songs/{}", song.id))
        .await?;
    let title = song.title.clone();
    song.delete().await?;

    Ok(Redirect::to("/songs").with("success", format!("“{title}” was deleted.")))
}

pub(crate) fn blank_to_none(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

fn color_or_default(color: Option<String>) -> String {
    color
        .filter(|color| SONG_COLORS.contains(&color.as_str()))
        .unwrap_or_else(|| "violet".to_owned())
}
