use std::collections::HashMap;

use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde_json::{Value, json};

use crate::models::{INSTRUMENTS, Membership, PERMISSIONS, TeamInvitation, TeamMember, User};

#[laravel::input]
#[validate(authenticated)]
pub struct TeamForm {
    #[validate(required, max_length(80))]
    name: String,
}

/// The current team's page: its people, the roles they can have, and the open invite links.
pub async fn show(membership: Membership) -> laravel::Result<Page> {
    let team = &membership.team;
    let members = TeamMember::query()
        .filter(TeamMember::team_id.eq(team.id))
        .get()
        .await?;
    let users: HashMap<u64, User> = User::query()
        .filter(User::id.is_in(members.iter().map(|member| member.user_id).collect::<Vec<_>>()))
        .get()
        .await?
        .into_iter()
        .map(|user| (user.id, user))
        .collect();
    let mut people: Vec<Value> = members
        .iter()
        .filter_map(|member| {
            let user = users.get(&member.user_id)?;
            Some(json!({
                "id": user.id, "name": user.name, "email": user.email, "initials": user.initials(),
                "instrument": user.instrument, "roleId": member.team_role_id,
                "isMe": user.id == membership.user.id, "isOwner": user.id == team.owner_id,
            }))
        })
        .collect();
    people.sort_by_key(|person| person["name"].as_str().unwrap_or_default().to_lowercase());

    let roles = team.roles().await?;
    let roles: Vec<Value> = roles
        .iter()
        .map(|role| {
            let mut summary = role.summary();
            summary["members"] = json!(members.iter().filter(|member| member.team_role_id == role.id).count());
            summary
        })
        .collect();
    let invitations: Vec<Value> = TeamInvitation::query()
        .filter(
            TeamInvitation::team_id.eq(team.id)
                & TeamInvitation::accepted_at.is_null()
                & TeamInvitation::expires_at.gt(Timestamp::now()),
        )
        .order_by(TeamInvitation::id.desc())
        .get()
        .await?
        .iter()
        .map(|invitation| {
            json!({
                "id": invitation.id, "path": format!("/invitations/{}", invitation.token),
                "note": invitation.note, "roleId": invitation.team_role_id, "expiresAt": invitation.expires_at,
            })
        })
        .collect();
    let permissions: Vec<Value> = PERMISSIONS
        .iter()
        .map(|(key, label, description)| json!({ "key": key, "label": label, "description": description }))
        .collect();

    Ok(inertia::render(
        "team/Show",
        props! {
            members => people,
            roles,
            invitations,
            permissions,
            instruments => INSTRUMENTS,
        },
    ))
}

/// Renames the team.
pub async fn update(membership: Membership, Valid(form): Valid<TeamForm>) -> laravel::Result<Redirect> {
    let mut team = membership.team;
    update!(team {
        name: form.name.trim().to_owned()
    })
    .await?;

    Ok(Redirect::back().with("success", "Team renamed."))
}
