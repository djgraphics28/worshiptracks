use laravel::prelude::*;
use laravel::storage::{self, FileResponse};

use crate::models::{SONG_DISK, Song, TeamMember, User};

/// A song's audio file: a stem, a version in another key, or the recording a split started from.
/// Only the song's team can play it, whichever team they have open; to anyone else it isn't there.
pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(path): Params<String>,
) -> laravel::Result<FileResponse> {
    ensure_playable(&user, &path).await?;
    storage::disk(SONG_DISK)?.response(&path)
}

/// Checks that `path` is a file of a song in one of the user's teams: anything else is a `404`.
pub(crate) async fn ensure_playable(user: &User, path: &str) -> laravel::Result<()> {
    let song_id = path
        .strip_prefix("songs/")
        .filter(|rest| rest.split('/').all(|segment| !matches!(segment, "" | "." | "..")))
        .and_then(|rest| rest.split_once('/'))
        .and_then(|(id, _)| id.parse::<u64>().ok())
        .ok_or_else(|| laravel::abort(404))?;
    let song = Song::find(song_id).await?.ok_or_else(|| laravel::abort(404))?;
    let in_team = TeamMember::query()
        .filter(TeamMember::team_id.eq(song.team_id) & TeamMember::user_id.eq(user.id))
        .count()
        .await?
        > 0;
    if in_team { Ok(()) } else { Err(laravel::abort(404)) }
}
