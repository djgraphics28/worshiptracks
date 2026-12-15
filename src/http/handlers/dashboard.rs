use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::setlists::songs_of;
use crate::models::{Setlist, Song, Track, User};

pub async fn show(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let next = Setlist::query()
        .filter(Setlist::service_on.ge(laravel::time::today()))
        .order_by(Setlist::service_on)
        .order_by(Setlist::id)
        .first()
        .await?;
    let next = match next {
        Some(setlist) => {
            let songs = songs_of(&setlist).await?;
            let ids: Vec<u64> = songs.iter().map(|(song, _)| song.id).collect();
            let mut tracks = Track::for_songs(&ids).await?;
            Some(json!({
                "id": setlist.id,
                "title": setlist.title,
                "serviceOn": setlist.service_on,
                "covered": setlist.covered(),
                "songs": songs
                    .iter()
                    .map(|(song, entry)| {
                        song.summary_as_played(&tracks.remove(&song.id).unwrap_or_default(), entry.semitones, entry.tempo)
                    })
                    .collect::<Vec<_>>(),
            }))
        }
        None => None,
    };
    let recent = Song::query().order_by(Song::updated_at.desc()).limit(6).get().await?;
    let ids: Vec<u64> = recent.iter().map(|song| song.id).collect();
    let mut tracks = Track::for_songs(&ids).await?;
    let recent: Vec<_> = recent
        .iter()
        .map(|song| song.summary(&tracks.remove(&song.id).unwrap_or_default()))
        .collect();

    Ok(inertia::render(
        "Dashboard",
        props! {
            next,
            recent,
            stats => json!({
                "songs": Song::query().count().await?,
                "stems": Track::query().count().await?,
                "setlists": Setlist::query().count().await?,
                "team": User::query().count().await?,
            }),
            canManage => user.is_admin(),
        },
    ))
}
