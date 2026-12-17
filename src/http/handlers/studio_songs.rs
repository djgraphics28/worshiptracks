use laravel::model::create;
use laravel::prelude::*;

use crate::http::handlers::song_clicks::add_click;
use crate::http::handlers::songs::blank_to_none;
use crate::models::{Membership, SONG_COLORS, Song};

#[laravel::input]
#[validate(authenticated)]
pub struct NewSong {
    #[validate(required, max_length(150))]
    title: String,
    #[validate(max_length(150))]
    artist: Option<String>,
    #[validate(max_length(8))]
    key: Option<String>,
    #[validate(required, min_value(30), max_value(300))]
    bpm: u32,
    #[validate(required, max_length(8))]
    time_signature: String,
    #[validate(required, min_value(1), max_value(20))]
    minutes: u32,
}

/// Starts a song from scratch in the studio, with a click at its tempo to record every part to.
/// Any team member may: the song is theirs, named like "Sarah's song".
pub async fn store(membership: Membership, Valid(form): Valid<NewSong>) -> laravel::Result<Redirect> {
    let Membership { user, team, .. } = membership;
    let count = Song::query().filter(Song::team_id.eq(team.id)).count().await?;
    let color = SONG_COLORS[count as usize % SONG_COLORS.len()];
    let song = create!(Song {
        team_id: team.id,
        title: form.title.trim().to_owned(),
        artist: blank_to_none(form.artist),
        song_key: blank_to_none(form.key),
        bpm: form.bpm,
        time_signature: form.time_signature.trim().to_owned(),
        color,
        sections: serde_json::json!([]),
        created_by: user.id,
        version_name: Song::owner_label(&user, "song"),
    })
    .await?;
    let id = song.id;
    add_click(song, form.bpm, form.minutes).await?;

    Ok(Redirect::to(format!("/studio/{id}")).with("success", "Your song is ready. Arm a track and press Record."))
}
