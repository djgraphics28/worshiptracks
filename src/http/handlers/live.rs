use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;
use serde_json::{Value, json};

use crate::models::{
    ClickTrack, LiveSession, MANAGE_SETLISTS, Membership, ORIGINAL_TEMPO, READY, Setlist, Song, SongKey, TeamMember,
    lan_address,
};

#[laravel::input]
#[validate(authenticated)]
pub struct Transport {
    setlist_id: Option<u64>,
    /// The setlist item playing, when the leader plays from a setlist.
    entry_id: Option<u64>,
    song_id: Option<u64>,
    /// A setlist's click track, playing instead of a song.
    click: Option<ClickTrack>,
    #[validate(min_value(-6), max_value(6))]
    semitones: i32,
    #[validate(min_value(750), max_value(1250))]
    tempo: i32,
    playing: bool,
    #[validate(min_value(0))]
    position: f64,
    /// When `position` is heard while playing, in milliseconds on the server's clock.
    starts_at: i64,
    loop_start: Option<f64>,
    loop_end: Option<f64>,
    /// The device leading, as it names itself.
    #[validate(max_length(64))]
    device: Option<String>,
    /// Leads from this device even though another device leads now, as pressing Go live does.
    #[serde(default)]
    take_over: bool,
}

/// Live on a phone: the leader's song, played in sync in the member's own in-ear mix.
pub async fn show(membership: Membership) -> laravel::Result<Page> {
    let member = TeamMember::query()
        .filter(TeamMember::team_id.eq(membership.team.id) & TeamMember::user_id.eq(membership.user.id))
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(inertia::render(
        "live/Show",
        props! {
            live => LiveSession::state(membership.team.id).await?,
            mix => member.in_ear_mix(),
            canLead => membership.can(MANAGE_SETLISTS),
            lanAddress => lan_address(),
        },
    ))
}

/// The leader's playback, which the phones follow. The device that went live leads until another
/// takes over: anyone else's playback is refused with a `409`, so their player stops leading.
pub async fn update(membership: Membership, Valid(form): Valid<Transport>) -> laravel::Result<Json<Value>> {
    let team_id = membership.team.id;
    let current = LiveSession::of_team(team_id).await?;
    if let Some(live) = &current
        && !form.take_over
        && (live.conductor_id != membership.user.id || live.conductor_device != form.device)
    {
        return Err(laravel::abort(409));
    }
    if let Some((field, problem)) = form.click.as_ref().and_then(ClickTrack::problem) {
        invalid!(format!("click.{field}") => problem);
    }
    let click = form.click.as_ref().map(ClickTrack::to_json);
    let song_id = if click.is_some() { None } else { form.song_id };
    if let Some(id) = song_id
        && Song::query()
            .filter(Song::id.eq(id) & Song::team_id.eq(team_id))
            .count()
            .await?
            == 0
    {
        return Err(laravel::abort(404));
    }
    if let Some(id) = form.setlist_id
        && Setlist::query()
            .filter(Setlist::id.eq(id) & Setlist::team_id.eq(team_id))
            .count()
            .await?
            == 0
    {
        return Err(laravel::abort(404));
    }
    let (semitones, tempo) = match song_id {
        Some(song_id) if ready(song_id, form.semitones, form.tempo).await? => (form.semitones, form.tempo),
        _ => (0, ORIGINAL_TEMPO),
    };
    let entry_id = form.setlist_id.and(form.entry_id);
    let (loop_start, loop_end) = match form.loop_start.zip(form.loop_end) {
        Some((start, end)) if start >= 0.0 && end > start => (Some(start), Some(end)),
        _ => (None, None),
    };

    match current {
        Some(mut live) => {
            let revision = live.revision + 1;
            update!(live {
                conductor_id: membership.user.id,
                conductor_device: form.device,
                setlist_id: form.setlist_id,
                entry_id,
                song_id,
                click,
                semitones,
                tempo,
                playing: form.playing,
                position: form.position,
                starts_at: form.starts_at,
                loop_start,
                loop_end,
                revision,
            })
            .await?;
        }
        None => {
            create!(LiveSession {
                team_id,
                conductor_id: membership.user.id,
                conductor_device: form.device,
                setlist_id: form.setlist_id,
                entry_id,
                song_id,
                click,
                semitones,
                tempo,
                playing: form.playing,
                position: form.position,
                starts_at: form.starts_at,
                loop_start,
                loop_end,
                revision: 1i64,
            })
            .await?;
        }
    }
    LiveSession::announce(team_id);

    Ok(Json(LiveSession::state(team_id).await?))
}

/// Ends live: the phones stop and wait for the next time.
pub async fn destroy(membership: Membership) -> laravel::Result<Json<Value>> {
    LiveSession::query()
        .filter(LiveSession::team_id.eq(membership.team.id))
        .delete()
        .await?;
    LiveSession::announce(membership.team.id);

    Ok(Json(json!(null)))
}

/// Whether the song is prepared in this version. One that isn't plays as recorded, as it does in
/// the leader's player.
async fn ready(song_id: u64, semitones: i32, tempo: i32) -> laravel::Result<bool> {
    if semitones == 0 && tempo == ORIGINAL_TEMPO {
        return Ok(true);
    }
    Ok(SongKey::for_song(song_id)
        .await?
        .iter()
        .any(|key| key.semitones == semitones && key.tempo == tempo && key.current_status() == READY))
}
