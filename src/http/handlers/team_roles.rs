use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;
use serde_json::json;

use crate::models::{MANAGE_TEAM, Membership, PERMISSIONS, TeamMember, TeamRole};

#[laravel::input]
#[validate(authenticated)]
pub struct RoleForm {
    #[validate(required, max_length(40))]
    name: String,
    #[validate(max_items(10))]
    permissions: Vec<String>,
}

/// Adds a role of the team's own, like "Sound Tech".
pub async fn store(membership: Membership, Valid(form): Valid<RoleForm>) -> laravel::Result<Redirect> {
    let team = &membership.team;
    let position = team
        .roles()
        .await?
        .iter()
        .map(|role| role.position + 1)
        .max()
        .unwrap_or(0);
    create!(TeamRole {
        team_id: team.id,
        name: form.name.trim().to_owned(),
        permissions: json!(allowed(&form.permissions)),
        position,
    })
    .await?;

    Ok(Redirect::back().with("success", format!("Added the {} role.", form.name.trim())))
}

/// Renames a role or changes what it allows. The owner's role always allows everything.
pub async fn update(
    membership: Membership,
    team_role: TeamRole,
    Valid(form): Valid<RoleForm>,
) -> laravel::Result<Redirect> {
    let mut role = of_team(&membership, team_role)?;
    if role.is_owner() {
        invalid!(name => "The owner's role always has every permission.");
    }
    let permissions = allowed(&form.permissions);
    if role.id == membership.role.id && !permissions.contains(&MANAGE_TEAM) {
        invalid!(permissions => "You can't take away your own access to the team page.");
    }
    update!(role {
        name: form.name.trim().to_owned(),
        permissions: json!(permissions),
    })
    .await?;

    Ok(Redirect::back().with("success", "Role saved."))
}

/// Deletes a role nobody has. Its unused invite links go with it.
pub async fn destroy(membership: Membership, team_role: TeamRole) -> laravel::Result<Redirect> {
    let role = of_team(&membership, team_role)?;
    if role.is_owner() {
        return Ok(Redirect::back().with("error", "The owner's role can't be deleted."));
    }
    let members = TeamMember::query()
        .filter(TeamMember::team_role_id.eq(role.id))
        .count()
        .await?;
    if members > 0 {
        let people = if members == 1 {
            "the person who has it"
        } else {
            "the people who have it"
        };
        return Ok(Redirect::back().with("error", format!("Give {people} another role first.")));
    }
    let name = role.name.clone();
    role.delete().await?;

    Ok(Redirect::back().with("success", format!("Deleted the {name} role.")))
}

fn of_team(membership: &Membership, role: TeamRole) -> laravel::Result<TeamRole> {
    if role.team_id != membership.team.id {
        return Err(laravel::abort(404));
    }
    Ok(role)
}

/// The known permissions among those chosen, in their usual order.
fn allowed(chosen: &[String]) -> Vec<&'static str> {
    PERMISSIONS
        .iter()
        .map(|(key, ..)| *key)
        .filter(|key| chosen.iter().any(|item| item == key))
        .collect()
}
