use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::models::{LiveSession, Membership, MuteGroup, Song, Team, TeamMember, User};

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let user: Option<User> = request.user().await?;
        let auth_user = user.as_ref().map(|user| {
            json!({
                "id": user.id,
                "name": user.name,
                "email": user.email,
                "initials": user.initials(),
                "instrument": user.instrument,
            })
        });
        let membership = match user {
            Some(user) => Membership::of(user).await?,
            None => None,
        };
        let live = match &membership {
            Some(membership) => live_of(membership.team.id).await?,
            None => Value::Null,
        };
        let (team, teams, mute_groups) = match &membership {
            Some(membership) => (
                json!({
                    "id": membership.team.id,
                    "name": membership.team.name,
                    "role": membership.role.name,
                    "isOwner": membership.role.is_owner(),
                    "permissions": membership.role.permission_keys(),
                }),
                teams_of(&membership.user).await?,
                MuteGroup::of_team(membership.team.id)
                    .await?
                    .iter()
                    .map(MuteGroup::summary)
                    .collect(),
            ),
            None => (Value::Null, Vec::new(), Vec::new()),
        };
        let flashed = |key: &str| request.session().ok().and_then(|session| session.get::<String>(key));

        Ok(props! {
            app => json!({ "name": laravel::config().app.name }),
            auth => json!({ "user": auth_user }),
            team => team,
            teams => teams,
            muteGroups => mute_groups,
            live => live,
            flash => json!({
                "success": flashed("success"),
                "error": flashed("error"),
            }),
        })
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}

/// Who leads the team's live session and what's playing, for the banner inviting the band to join.
async fn live_of(team_id: u64) -> laravel::Result<Value> {
    let Some(live) = LiveSession::of_team(team_id).await? else {
        return Ok(Value::Null);
    };
    let playing = match (live.song_id, &live.click) {
        (Some(id), _) => Song::find(id).await?.map(|song| Value::String(song.title)),
        (None, Some(click)) => Some(click["title"].clone()),
        (None, None) => None,
    };
    Ok(json!({
        "conductorId": live.conductor_id,
        "conductorDevice": live.conductor_device,
        "conductor": User::find(live.conductor_id).await?.map(|user| user.name),
        "song": playing,
    }))
}

/// The teams someone belongs to, for the team switcher.
async fn teams_of(user: &User) -> laravel::Result<Vec<Value>> {
    let ids: Vec<u64> = TeamMember::query()
        .filter(TeamMember::user_id.eq(user.id))
        .get()
        .await?
        .iter()
        .map(|member| member.team_id)
        .collect();
    Ok(Team::query()
        .filter(Team::id.is_in(ids))
        .order_by(Team::name)
        .get()
        .await?
        .iter()
        .map(|team| json!({ "id": team.id, "name": team.name }))
        .collect())
}
