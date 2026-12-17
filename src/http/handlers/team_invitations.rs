use laravel::model::create;
use laravel::prelude::*;
use laravel::time::{Timestamp, ToSpan};
use laravel::validation::invalid;

use crate::http::handlers::songs::blank_to_none;
use crate::models::{Membership, TeamInvitation, TeamRole};

#[laravel::input]
#[validate(authenticated)]
pub struct NewInvitation {
    #[validate(required)]
    team_role_id: u64,
    #[validate(max_length(80))]
    note: Option<String>,
}

/// Makes an invite link to send someone: whoever opens it joins with the role chosen, once,
/// within a week.
pub async fn store(membership: Membership, Valid(form): Valid<NewInvitation>) -> laravel::Result<Redirect> {
    let team = &membership.team;
    let role = TeamRole::query()
        .filter(TeamRole::id.eq(form.team_role_id) & TeamRole::team_id.eq(team.id))
        .first()
        .await?;
    let Some(role) = role.filter(|role| !role.is_owner()) else {
        invalid!(team_role_id => "Choose the role they will have.");
    };
    create!(TeamInvitation {
        team_id: team.id,
        team_role_id: role.id,
        token: laravel::str::random(40),
        note: blank_to_none(form.note),
        invited_by: membership.user.id,
        expires_at: Timestamp::now() + (7 * 24).hours(),
    })
    .await?;

    Ok(Redirect::back().with("success", "Invite link ready: copy it and send it to them."))
}

/// Cancels an invite link that hasn't been used.
pub async fn destroy(membership: Membership, team_invitation: TeamInvitation) -> laravel::Result<Redirect> {
    if team_invitation.team_id != membership.team.id {
        return Err(laravel::abort(404));
    }
    team_invitation.delete().await?;

    Ok(Redirect::back().with("success", "Invite link cancelled."))
}
