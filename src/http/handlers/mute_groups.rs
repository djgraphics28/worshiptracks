use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::invalid;
use serde_json::json;

use crate::models::{INSTRUMENTS, Membership, MuteGroup};

#[laravel::input]
#[validate(authenticated)]
pub struct MuteGroupsForm {
    #[validate(max_items(12))]
    groups: Vec<GroupForm>,
}

#[laravel::input]
pub struct GroupForm {
    #[validate(required, max_length(24))]
    name: String,
    #[validate(max_items(15))]
    instruments: Vec<String>,
}

/// Replaces the team's mute groups with the ones the leader arranged, in their order.
pub async fn update(membership: Membership, Valid(form): Valid<MuteGroupsForm>) -> laravel::Result<Redirect> {
    let team_id = membership.team.id;
    for group in &form.groups {
        if group.name.trim().is_empty() {
            invalid!(groups => "Give every group a name.");
        }
        if group.instruments.is_empty() {
            invalid!(groups => format!("Choose at least one instrument for {}.", group.name.trim()));
        }
        if group.instruments.iter().any(|key| !INSTRUMENTS.contains(&key.as_str())) {
            invalid!(groups => "Choose instruments from the list.");
        }
    }

    MuteGroup::query()
        .filter(MuteGroup::team_id.eq(team_id))
        .delete()
        .await?;
    for (position, group) in form.groups.iter().enumerate() {
        create!(MuteGroup {
            team_id,
            name: group.name.trim().to_owned(),
            instruments: json!(group.instruments),
            position: position as u32,
        })
        .await?;
    }

    Ok(Redirect::back().with("success", "Mute groups saved."))
}
