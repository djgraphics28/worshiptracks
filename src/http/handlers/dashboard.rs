use laravel::inertia::{self, Page, props};
use serde_json::json;

use crate::http::handlers::setlists::songs_of;
use crate::models::{MANAGE_SETLISTS, MANAGE_SONGS, Membership, Setlist, Song, TeamMember, Track};

pub async fn show(membership: Membership) -> laravel::Result<Page> {
    let team = membership.team.id;
    let next = Setlist::query()
        .filter(Setlist::team_id.eq(team) & Setlist::service_on.ge(laravel::time::today()))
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
    let recent = Song::query()
        .filter(Song::team_id.eq(team))
        .order_by(Song::updated_at.desc())
        .limit(6)
        .get()
        .await?;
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
                "songs": Song::query().filter(Song::team_id.eq(team)).count().await?,
                "stems": laravel::db::query!(
                    "SELECT COUNT(*) FROM tracks WHERE song_id IN (SELECT id FROM songs WHERE team_id = {team})"
                )
                .scalar::<i64>()
                .await?
                .unwrap_or(0),
                "setlists": Setlist::query().filter(Setlist::team_id.eq(team)).count().await?,
                "team": TeamMember::query().filter(TeamMember::team_id.eq(team)).count().await?,
            }),
            canManage => membership.can(MANAGE_SONGS),
            canPlan => membership.can(MANAGE_SETLISTS),
        },
    ))
}
