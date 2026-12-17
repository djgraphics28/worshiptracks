use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde_json::{Value, json};

use crate::models::{LiveListener, LiveSession, Membership, Song};

#[laravel::input]
#[validate(authenticated)]
pub struct CheckIn {
    /// The song the phone has loaded and ready to play.
    song_id: Option<u64>,
}

/// A phone checking in, every few seconds while it follows live, so the leader sees who is
/// listening and who is ready for the song.
pub async fn update(membership: Membership, Valid(form): Valid<CheckIn>) -> laravel::Result<Json<Value>> {
    let team_id = membership.team.id;
    let song_id = match form.song_id {
        Some(id) => Song::query()
            .filter(Song::id.eq(id) & Song::team_id.eq(team_id))
            .first()
            .await?
            .map(|song| song.id),
        None => None,
    };
    let now = Timestamp::now();
    let listener = LiveListener::query()
        .filter(LiveListener::team_id.eq(team_id) & LiveListener::user_id.eq(membership.user.id))
        .first()
        .await?;
    let news = match listener {
        Some(mut listener) => {
            let news = listener.song_id != song_id || listener.seen_at < now - 20.seconds();
            update!(listener { song_id, seen_at: now }).await?;
            news
        }
        None => {
            create!(LiveListener {
                team_id,
                user_id: membership.user.id,
                song_id,
                seen_at: now,
            })
            .await?;
            true
        }
    };
    if news {
        LiveSession::announce(team_id);
    }

    Ok(Json(json!({ "listening": true })))
}
