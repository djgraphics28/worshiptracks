use laravel::inertia::{self, Page, props};
use serde_json::{Value, json};

use crate::models::{Membership, SONG_COLORS, Song, Track};

/// The studio's front page: the songs you are making, a new song, or your version of one.
pub async fn index(membership: Membership) -> laravel::Result<Page> {
    let user = &membership.user;
    let songs = Song::query()
        .filter(Song::team_id.eq(membership.team.id))
        .order_by(Song::title)
        .get()
        .await?;
    let ids: Vec<u64> = songs.iter().map(|song| song.id).collect();
    let mut tracks = Track::for_songs(&ids).await?;
    let mine: Vec<Value> = songs
        .iter()
        .filter(|song| song.version_name.is_some() && song.created_by == Some(user.id))
        .map(|song| song.summary(&tracks.remove(&song.id).unwrap_or_default()))
        .collect();
    let library: Vec<Value> = songs
        .iter()
        .filter(|song| song.created_by != Some(user.id) || song.version_name.is_none())
        .map(|song| json!({ "id": song.id, "title": song.title, "artist": song.artist, "versionName": song.version_name }))
        .collect();

    Ok(inertia::render(
        "studio/Index",
        props! {
            mine,
            library,
            colors => SONG_COLORS,
        },
    ))
}

/// The recording workspace for one song: its stems as lanes to listen to and record into.
pub async fn show(song: Song) -> laravel::Result<Page> {
    let tracks = song.stems().await?;

    Ok(inertia::render(
        "studio/Show",
        props! {
            song => song.summary(&tracks),
            tracks,
        },
    ))
}
