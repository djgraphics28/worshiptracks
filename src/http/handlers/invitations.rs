use laravel::auth::Auth;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde_json::json;

use crate::models::{Team, TeamInvitation, TeamRole, User};

/// An invite link: which team it's for and the role it gives. A guest signs up, or signs in and
/// comes back here, to join.
pub async fn show(auth: Auth<User>, session: Session, team_invitation: TeamInvitation) -> laravel::Result<Page> {
    let team = Team::find_or_fail(team_invitation.team_id).await?;
    let role = TeamRole::find_or_fail(team_invitation.team_role_id).await?;
    let invited_by = match team_invitation.invited_by {
        Some(id) => User::find(id).await?.map(|user| user.name),
        None => None,
    };
    let user = auth.user().await?;
    let member = match &user {
        Some(user) => team.has_member(user).await?,
        None => false,
    };
    if user.is_none() && team_invitation.is_open() {
        session.put("url.intended", format!("/invitations/{}", team_invitation.token));
    }

    Ok(inertia::render(
        "invitations/Show",
        props! {
            invitation => json!({
                "token": team_invitation.token,
                "team": team.name,
                "role": role.name,
                "invitedBy": invited_by,
                "open": team_invitation.is_open(),
            }),
            signedIn => user.is_some(),
            member,
        },
    ))
}

/// Accepts the invite: the signed-in user joins the team.
pub async fn update(
    Authenticated(mut user): Authenticated<User>,
    team_invitation: TeamInvitation,
) -> laravel::Result<Redirect> {
    let team = accept(team_invitation, &mut user).await?;

    Ok(Redirect::to("/").with("success", format!("Welcome to {}!", team.name)))
}

/// Adds `user` to the invitation's team with its role, and uses the invitation up. Someone already
/// in the team just switches to it.
pub async fn accept(mut invitation: TeamInvitation, user: &mut User) -> laravel::Result<Team> {
    let team = Team::find_or_fail(invitation.team_id).await?;
    if team.has_member(user).await? {
        update!(user {
            current_team_id: Some(team.id)
        })
        .await?;
        return Ok(team);
    }
    if !invitation.is_open() {
        return Err(laravel::abort_with(
            410,
            "This invite link has been used or has expired. Ask for a new one.",
        ));
    }
    let role = TeamRole::find_or_fail(invitation.team_role_id).await?;
    team.add(user, &role).await?;
    update!(invitation {
        accepted_by: Some(user.id),
        accepted_at: Some(Timestamp::now()),
    })
    .await?;
    Ok(team)
}
