use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::http::handlers::songs::blank_to_none;
use crate::models::{INSTRUMENTS, MANAGE_TEAM, Membership, Team, TeamMember, TeamRole, User};

#[laravel::input]
#[validate(authenticated)]
pub struct MemberForm {
    #[validate(required)]
    team_role_id: u64,
    instrument: Option<String>,
}

/// Changes someone's role in the team, or the instrument they play.
pub async fn update(
    membership: Membership,
    mut user: User,
    Valid(form): Valid<MemberForm>,
) -> laravel::Result<Redirect> {
    let team = &membership.team;
    let mut member = member_of(team, &user).await?;
    let role = TeamRole::query()
        .filter(TeamRole::id.eq(form.team_role_id) & TeamRole::team_id.eq(team.id))
        .first()
        .await?;
    let Some(role) = role else {
        invalid!(team_role_id => "Choose a role from the list.");
    };
    if (user.id == team.owner_id) != role.is_owner() {
        invalid!(team_role_id => "A team has one owner, and the owner's role can't be changed.");
    }
    if user.id == membership.user.id && !role.allows(MANAGE_TEAM) {
        invalid!(team_role_id => "You can't take away your own access to the team page.");
    }
    let instrument = match blank_to_none(form.instrument) {
        Some(key) if !INSTRUMENTS.contains(&key.as_str()) => {
            invalid!(instrument => "Choose an instrument from the list.")
        }
        other => other,
    };

    update!(member { team_role_id: role.id }).await?;
    update!(user { instrument }).await?;

    Ok(Redirect::back().with("success", "Saved."))
}

/// Takes someone out of the team. Their account stays, with any other teams they are in.
pub async fn destroy(membership: Membership, mut user: User) -> laravel::Result<Redirect> {
    let team = &membership.team;
    let member = member_of(team, &user).await?;
    if user.id == team.owner_id {
        return Ok(Redirect::back().with("error", "The team's owner can't be removed."));
    }
    if user.id == membership.user.id {
        return Ok(Redirect::back().with("error", "You can't remove yourself."));
    }
    member.delete().await?;
    if user.current_team_id == Some(team.id) {
        update!(user {
            current_team_id: None::<u64>
        })
        .await?;
    }

    Ok(Redirect::back().with("success", format!("{} was removed from {}.", user.name, team.name)))
}

async fn member_of(team: &Team, user: &User) -> laravel::Result<TeamMember> {
    TeamMember::query()
        .filter(TeamMember::team_id.eq(team.id) & TeamMember::user_id.eq(user.id))
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))
}
